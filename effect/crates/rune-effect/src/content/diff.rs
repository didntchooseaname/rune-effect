//! `diff`: rune-kit's diff view, from `before` and `after` texts or a unified `patch`.

use std::collections::HashMap;
use std::ops::Range;
use std::sync::Arc;

use rune::{El, KeyEvent, TextHighlight, Tx};
use rune_effect_js::Data;
use rune_kit::FindHighlightColors;
use rune_kit::diff::{DiffLook, DiffMode, DiffState, DiffView, FileDiff, LineRange, LineRef, Side, parse};
use rune_kit::syntax::Highlighter;

use super::props::{byte_of, flag, str};
use super::search::matches;
use super::{Build, Content, Entry, emit, needs_state};
use crate::protocol::{Event, Prop};
use crate::style::Env;
use crate::style::values::{color, field, field_num};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

/// A marked range of one line, in bytes of its text.
#[derive(Clone, Debug, PartialEq)]
struct LineMark {
    range: Range<usize>,
    current: bool,
    color: Option<Arc<str>>,
    fg: Option<Arc<str>>,
    radius: Option<f32>,
}

type Marks = HashMap<(usize, Side, u32), Vec<LineMark>>;

pub(crate) struct DiffEntry {
    state: DiffState,
    /// The props the files were made from.
    source: [Option<Data>; 5],
    /// `highlightText` and `highlights`, found on the files' lines.
    marks: Marks,
    marked: [Option<Data>; 2],
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let entry = content.entries.entry(id).or_insert_with(|| {
        Entry::Diff(Box::new(DiffEntry { state: DiffState::default(), source: Default::default(), marks: Marks::new(), marked: Default::default() }))
    });
    let Entry::Diff(d) = entry else { return };
    let source = [Prop::Before, Prop::After, Prop::Patch, Prop::Path, Prop::Language].map(|p| n.prop(p).cloned());
    let files_changed = source != d.source;
    if files_changed {
        let files = match str(n, Prop::Patch) {
            Some(patch) => parse(patch),
            None => {
                let text = |p| str(n, p).unwrap_or("");
                vec![FileDiff::from_texts(str(n, Prop::Path).unwrap_or("file"), text(Prop::Before), text(Prop::After))]
            }
        };
        d.state.set_files(files);
        // A language names the lexer for every file, whatever their paths say.
        if let Some(lang) = str(n, Prop::Language) {
            let name = lang.to_owned();
            d.state.set_highlighter(Highlighter::new(move |_, code| Highlighter::builtin().highlight(Some(&name), code).to_vec()).key(lang.to_owned()));
        }
        d.source = source;
    }
    let mode = if flag(n, Prop::Split) { DiffMode::Split } else { DiffMode::Unified };
    if d.state.mode() != mode {
        d.state.set_mode(mode);
    }
    let wrap = flag(n, Prop::SoftWrap);
    if d.state.wrap() != wrap {
        d.state.set_wrap(wrap);
    }
    let marked = [Prop::HighlightText, Prop::Highlights].map(|p| n.prop(p).cloned());
    if files_changed || marked != d.marked {
        d.marks = find_marks(&d.state, &marked[0], &marked[1]);
        d.marked = marked;
    }
}

fn arc(v: Option<&Data>) -> Option<Arc<str>> {
    match v {
        Some(Data::Str(s)) => Some(s.clone()),
        _ => None,
    }
}

fn mark(range: Range<usize>, current: bool, look: &Data) -> LineMark {
    LineMark { range, current, color: arc(field(look, "color")), fg: arc(field(look, "fg")), radius: field_num(look, "radius") }
}

/// Every match of `highlightText` on the hunks' lines (the `current`th as the current one), then
/// the `highlights` ranges, keyed by file and line on each side the line shows on.
fn find_marks(state: &DiffState, text: &Option<Data>, ranges: &Option<Data>) -> Marks {
    let mut out = Marks::new();
    if let Some(v) = text {
        let query = v.as_str().or_else(|| field(v, "text").and_then(Data::as_str)).unwrap_or("");
        let current = field_num(v, "current").filter(|n| *n >= 0.0).map(|n| n as usize);
        let case = field(v, "case").and_then(Data::as_str);
        let mut seen = 0usize;
        for (file, f) in state.files().iter().enumerate() {
            for line in f.hunks.iter().flat_map(|h| &h.lines) {
                if query.is_empty() || seen >= MAX_MARKS {
                    break;
                }
                for range in matches(&line.text, query, case) {
                    let m = mark(range, current == Some(seen), v);
                    for (side, at) in [(Side::Old, line.old), (Side::New, line.new)] {
                        if let Some(at) = at {
                            out.entry((file, side, at)).or_default().push(m.clone());
                        }
                    }
                    seen += 1;
                }
            }
        }
    }
    if let Some(Data::List(l)) = ranges {
        for v in l.iter().take(MAX_MARKS) {
            let side = if field(v, "side").and_then(Data::as_str) == Some("old") { Side::Old } else { Side::New };
            let file = field_num(v, "file").map_or(0, |f| f.max(0.0) as usize);
            let (Some(line), Some(start), Some(end)) = (field_num(v, "line"), field_num(v, "start"), field_num(v, "end")) else { continue };
            let at = LineRef::new(side, line.max(0.0) as u32);
            let Some(text) = state.line_text(file, at) else { continue };
            let range = byte_of(text, start.max(0.0) as usize)..byte_of(text, end.max(0.0) as usize);
            if range.start < range.end {
                let current = field(v, "current").and_then(Data::as_bool) == Some(true);
                out.entry((file, side, at.line)).or_default().push(mark(range, current, v));
            }
        }
    }
    out
}

/// The most marks a diff keeps.
const MAX_MARKS: usize = 4096;

fn marks_at(ui: &EffectUi, id: NodeId, file: usize, at: LineRef, find: &FindHighlightColors, env: &Env) -> Vec<TextHighlight> {
    let Some(Entry::Diff(d)) = ui.content.entries.get(&id) else { return Vec::new() };
    let Some(marks) = d.marks.get(&(file, at.side, at.line)) else { return Vec::new() };
    marks
        .iter()
        .map(|m| {
            let mut h = find.highlight(m.range.clone(), m.current);
            if let Some(c) = m.color.as_deref().and_then(|c| env.color(c)) {
                h.bg = c;
            }
            if let Some(c) = m.fg.as_deref().and_then(|c| env.color(c)) {
                h.fg = Some(c);
            }
            if let Some(r) = m.radius {
                h.radius = r.max(0.0);
            }
            h
        })
        .collect()
}

type SetColor = fn(DiffLook, rune::Color) -> DiffLook;

/// `diffColors`: the diff's palette over the kit's.
fn look<S>(b: &Build<S>) -> Option<DiffLook> {
    let v = b.n.prop(Prop::DiffColors)?;
    let c = |k: &str| field(v, k).and_then(|x| color(b.env, x));
    let sub = |k: &str, a: &str| field(v, k).and_then(|x| field(x, a)).and_then(|x| color(b.env, x));
    let mut look = DiffLook::from_kit(b.kit());
    let singles: [(&str, SetColor); 15] = [
        ("bg", DiffLook::bg),
        ("text", DiffLook::text),
        ("muted", DiffLook::muted),
        ("faint", DiffLook::faint),
        ("border", DiffLook::border),
        ("header", DiffLook::header),
        ("hover", DiffLook::hover),
        ("addedBar", DiffLook::added_bar),
        ("addedNumber", DiffLook::added_number),
        ("addedCount", DiffLook::added_count),
        ("removedBar", DiffLook::removed_bar),
        ("removedNumber", DiffLook::removed_number),
        ("removedCount", DiffLook::removed_count),
        ("gap", DiffLook::gap),
        ("separator", DiffLook::separator),
    ];
    for (k, set) in singles {
        if let Some(x) = c(k) {
            look = set(look, x);
        }
    }
    if let Some(x) = c("empty") {
        look = look.empty(x);
    }
    if let Some(x) = c("selection") {
        look = look.selection(x);
    }
    // The tints of a kind of line go together: all three, or the kit's.
    if let (Some(l), Some(g), Some(w)) = (sub("added", "line"), sub("added", "gutter"), sub("added", "word")) {
        look = look.added(l, g, w);
    }
    if let (Some(l), Some(g), Some(w)) = (sub("removed", "line"), sub("removed", "gutter"), sub("removed", "word")) {
        look = look.removed(l, g, w);
    }
    if let (Some(l), Some(g)) = (sub("selected", "line"), sub("selected", "gutter")) {
        look = look.selected(l, g);
    }
    if let (Some(bg), Some(icon)) = (sub("accent", "bg"), sub("accent", "icon")) {
        look = look.accent(bg, icon);
    }
    Some(look)
}

fn state(ui: &EffectUi, id: NodeId) -> &DiffState {
    match ui.content.entries.get(&id) {
        Some(Entry::Diff(d)) => &d.state,
        _ => &ui.content.fallback.diff,
    }
}

fn state_mut(ui: &mut EffectUi, id: NodeId) -> &mut DiffState {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Diff(d)) => &mut d.state,
        _ => &mut ui.content.fallback.diff,
    }
}

fn line(at: LineRef) -> Data {
    let side = if at.side == Side::Old { "old" } else { "new" };
    Data::map([("side", Data::str(side)), ("line", Data::Num(at.line.into()))])
}

fn range_payload(range: Option<LineRange>) -> Data {
    match range {
        Some(r) => Data::map([("file", Data::Num(r.file as f64)), ("start", line(r.start)), ("end", line(r.end))]),
        None => Data::map([]),
    }
}

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let Some(s) = b.state else { return needs_state(b) };
    let id = b.id;
    let mut view = DiffView::new(move |s: &S| state(s.effect_ui(), id), move |s: &mut S| state_mut(s.effect_ui_mut(), id))
        .key(b.key.clone())
        .on_select(move |s: &mut S, range: Option<LineRange>, tx: &mut Tx| {
            emit(s, id, Event::Select, range_payload(range), tx);
        });
    if let Some(look) = look(b) {
        view = view.look(look);
    }
    if b.wants(Event::Toggle) {
        view = view.on_file_toggle(move |s: &mut S, file: usize, open: bool, tx: &mut Tx| {
            emit(s, id, Event::Toggle, Data::map([("file", Data::Num(file as f64)), ("open", Data::Bool(open))]), tx);
        });
    }
    if matches!(b.ui.content.entries.get(&id), Some(Entry::Diff(d)) if !d.marks.is_empty()) {
        let (find, env) = (b.kit().find_highlight_colors(), b.env.clone());
        view = view.text_highlights(move |s: &S, file: usize, at: LineRef| marks_at(s.effect_ui(), id, file, at, &find, &env));
    }
    view.build(s, b.kit())
        // j and k step hunks, ] and [ files, Escape clears the selection.
        .on_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| state_mut(s.effect_ui_mut(), id).key(ev, tx))
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "diff_tests.rs"]
mod tests;
