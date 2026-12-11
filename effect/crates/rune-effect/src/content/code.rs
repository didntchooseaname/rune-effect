//! `code` (highlighted, selectable code) and `codeEditor` (rune-kit's `CodeEditor`, controlled:
//! `value` and `selection` in, `input`, `select` and `submit` out).

use rune::{El, TextHighlight, Tx};
use rune_effect_js::Data;
use rune_kit::{CodeEditor, CodeView, FoldRange};

use super::props::{byte_of, flag, flag_or, num, points, str, text as text_prop};
use super::search::matches;
use super::{Build, editor, emit, prevented};
use crate::HostState;
use crate::protocol::{Event, Prop};
use crate::style::values::{color, field, field_num};
use crate::tree::{Node, NodeId};

/// The most `folds` a code view takes.
const MAX_FOLDS: usize = 4096;

/// `folds`: lines that fold under their first, `{ start, end, collapsed }` counted as the numbers
/// are (from `first`), `end` the last line hidden.
fn folds(n: &Node, first: usize) -> Vec<FoldRange> {
    let Some(Data::List(l)) = n.prop(Prop::Folds) else { return Vec::new() };
    let line = |v: &Data, k: &str| field_num(v, k).map(|l| (l.max(0.0) as usize).saturating_sub(first));
    l.iter()
        .take(MAX_FOLDS)
        .filter_map(|v| {
            let (start, end) = (line(v, "start")?, line(v, "end")?);
            let collapsed = field(v, "collapsed").and_then(Data::as_bool) == Some(true);
            if end > start { Some(FoldRange::new(start, end, collapsed)) } else { None }
        })
        .collect()
}

/// A press on a fold's arrow: `toggle` with its first line and whether it asks to open.
fn on_fold<S: HostState>(id: NodeId, folds: &[FoldRange], first: usize) -> impl Fn(&mut S, usize, &mut Tx) + 'static {
    let folds = folds.to_vec();
    move |s: &mut S, line: usize, tx: &mut Tx| {
        let open = folds.iter().any(|f| f.start_line == line && f.collapsed);
        emit(s, id, Event::Toggle, Data::map([("line", Data::Num((line + first) as f64)), ("open", Data::Bool(open))]), tx);
    }
}

/// `code`: rune-kit's read-only `CodeView`, without its card.
pub(crate) fn view<S: HostState>(b: &Build<S>) -> El {
    let n = b.n;
    let source = text_prop(n, Prop::Source).unwrap_or_default();
    let numbers = flag(n, Prop::LineNumbers);
    let first = num(n, Prop::FirstLine).filter(|l| *l >= 1.0).map_or(1, |l| l as usize);
    let mut code = CodeView::new(&source)
        .language_opt(str(n, Prop::Language).map(str::to_owned))
        .line_numbers(numbers)
        .first_line(first)
        .width(points(n, Prop::W))
        .plain()
        .padding(0.0, 0.0);
    let wrap = match n.prop(Prop::SoftWrap) {
        Some(Data::Str(s)) if &**s == "anywhere" => {
            code = code.wrap_anywhere(true);
            true
        }
        Some(Data::Bool(true)) => {
            code = code.wrap(true);
            true
        }
        _ => false,
    };
    // Wrapped numbers measure the code's width under its label: one per element.
    match str(n, Prop::Label) {
        Some(l) => code = code.label(l.to_owned()),
        None if wrap && numbers => code = code.label(b.key.clone()),
        None => {}
    }
    // The line shown as `activeLine`, counted as the numbers are.
    if let Some(line) = num(n, Prop::ActiveLine).map(|l| l as usize).filter(|l| *l >= first) {
        code = code.active_line(Some(line - first));
    }
    if let Some(h) = points(n, Prop::H) {
        code = code.height(h);
    }
    if let Some(h) = points(n, Prop::MaxH) {
        code = code.max_height(h);
    }
    let marks = highlights(b, &source);
    if !marks.is_empty() {
        code = code.text_highlights(marks);
    }
    let folded = folds(n, first);
    if !folded.is_empty() {
        code = code.folds(&folded).on_fold_toggle(on_fold::<S>(b.id, &folded, first));
    }
    code.build(b.kit())
}

/// `highlightText` (every match, the `current`th as the current one) and `highlights` (ranges in
/// UTF-16 indices), in the kit's find colours unless they say.
fn highlights<S>(b: &Build<S>, source: &str) -> Vec<TextHighlight> {
    let find = b.kit().find_highlight_colors();
    let paint = |mut h: TextHighlight, v: &Data| {
        if let Some(c) = field(v, "color").and_then(|c| color(b.env, c)) {
            h.bg = c;
        }
        if let Some(c) = field(v, "fg").and_then(|c| color(b.env, c)) {
            h.fg = Some(c);
        }
        if let Some(r) = field_num(v, "radius") {
            h.radius = r.max(0.0);
        }
        h
    };
    let mut out = Vec::new();
    if let Some(v) = b.n.prop(Prop::HighlightText) {
        let query = v.as_str().or_else(|| field(v, "text").and_then(Data::as_str)).unwrap_or("");
        let current = field_num(v, "current").filter(|n| *n >= 0.0).map(|n| n as usize);
        let case = field(v, "case").and_then(Data::as_str);
        for (i, range) in matches(source, query, case).into_iter().take(MAX_MARKS).enumerate() {
            out.push(paint(find.highlight(range, current == Some(i)), v));
        }
    }
    if let Some(Data::List(l)) = b.n.prop(Prop::Highlights) {
        for v in l.iter().take(MAX_MARKS) {
            let (Some(start), Some(end)) = (field_num(v, "start"), field_num(v, "end")) else { continue };
            let range = byte_of(source, start.max(0.0) as usize)..byte_of(source, end.max(0.0) as usize);
            if range.start < range.end {
                let current = field(v, "current").and_then(Data::as_bool) == Some(true);
                out.push(paint(find.highlight(range, current), v));
            }
        }
    }
    out
}

/// The most marks a code view paints.
const MAX_MARKS: usize = 4096;

pub(crate) fn editor<S: HostState>(b: &Build<S>) -> El {
    let (ui, id, n) = (b.ui, b.id, b.n);
    let edit = ui.edits.get(&id).unwrap_or(&ui.scratch);
    let mut ed = CodeEditor::new(edit)
        .language_opt(str(n, Prop::Language).map(str::to_owned))
        .line_numbers(flag_or(n, Prop::LineNumbers, true))
        .wrap(flag(n, Prop::SoftWrap))
        .read_only(flag(n, Prop::ReadOnly))
        .spellcheck(flag(n, Prop::Spellcheck))
        .disabled(flag(n, Prop::Disabled))
        // The wrap width cache is keyed by label: one per element.
        .label(str(n, Prop::Label).map_or_else(|| b.key.clone(), str::to_owned))
        .width(points(n, Prop::W))
        .on_edit(rune::edit_access(move |s: &mut S| s.effect_ui_mut().edit_mut(id)))
        .on_change(move |s: &mut S, tx: &mut Tx| s.effect_ui_mut().input_changed(id, tx))
        .on_input_selection(move |s: &mut S, tx: &mut Tx| editor::selected(s, id, tx))
        .on_submit(move |s: &mut S, tx: &mut Tx| {
            let value = s.effect_ui().edit_text(id);
            emit(s, id, Event::Submit, rune_effect_js::Data::map([("value", rune_effect_js::Data::str(&value))]), tx);
        })
        .on_key(move |s: &mut S, ev: &rune::KeyEvent, tx: &mut Tx| {
            let payload = crate::keys::key_payload(ev, tx.key_repeat(), true);
            prevented(emit(s, id, Event::KeyDown, payload, tx))
        });
    if let Some(p) = str(n, Prop::Placeholder) {
        ed = ed.placeholder(p.to_owned());
    }
    if let Some(t) = num(n, Prop::TabSize) {
        ed = ed.tab_width(t.max(1.0) as usize);
    }
    if let Some(h) = points(n, Prop::H) {
        ed = ed.height(h);
    }
    let folded = folds(n, 1);
    if !folded.is_empty() {
        ed = ed.folds(&folded).on_fold_toggle(on_fold::<S>(id, &folded, 1));
    }
    ed.build(b.kit())
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "code_tests.rs"]
mod tests;
