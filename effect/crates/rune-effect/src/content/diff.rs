//! `diff`: rune-kit's diff view, from `before` and `after` texts or a unified `patch`.

use rune::{El, KeyEvent, Tx};
use rune_effect_js::Data;
use rune_kit::diff::{DiffMode, DiffState, DiffView, FileDiff, LineRange, LineRef, Side, parse};
use rune_kit::syntax::{Highlighter, builtin};

use super::props::{flag, str};
use super::{Build, Content, Entry, emit, needs_state};
use crate::protocol::{Event, Prop};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

pub(crate) struct DiffEntry {
    state: DiffState,
    /// The props the files were made from.
    source: [Option<Data>; 5],
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let entry = content.entries.entry(id).or_insert_with(|| Entry::Diff(Box::new(DiffEntry { state: DiffState::default(), source: Default::default() })));
    let Entry::Diff(d) = entry else { return };
    let source = [Prop::Before, Prop::After, Prop::Patch, Prop::Path, Prop::Language].map(|p| n.prop(p).cloned());
    if source != d.source {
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
            d.state.set_highlighter(Highlighter::new(move |_, code| builtin(Some(&name), code)).key(lang.to_owned()));
        }
        d.source = source;
    }
    let mode = if flag(n, Prop::Split) { DiffMode::Split } else { DiffMode::Unified };
    if d.state.mode() != mode {
        d.state.set_mode(mode);
    }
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
    DiffView::new(move |s: &S| state(s.effect_ui(), id), move |s: &mut S| state_mut(s.effect_ui_mut(), id))
        .key(b.key.clone())
        .on_select(move |s: &mut S, range: Option<LineRange>, tx: &mut Tx| {
            emit(s, id, Event::Select, range_payload(range), tx);
        })
        .build(s, b.kit())
        // j and k step hunks, ] and [ files, Escape clears the selection.
        .on_key(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| state_mut(s.effect_ui_mut(), id).key(ev, tx))
}
