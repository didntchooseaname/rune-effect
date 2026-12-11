//! `ansiLog`: a terminal's output with its ANSI colours and styles (rune-kit's `LogView`),
//! selectable and virtualized. A `source` that grows by appending parses only what it gained.

use std::sync::Arc;

use rune::El;
use rune_effect_js::Data;
use rune_kit::{AnsiLog, LogView};

use super::props::{flag, num, points, str};
use super::{Build, Content, Entry, needs_state};
use crate::protocol::Prop;
use crate::style::values::field;
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

pub(crate) struct AnsiEntry {
    log: AnsiLog,
    source: Arc<str>,
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let source: Arc<str> = match n.prop(Prop::Source) {
        Some(Data::Str(s)) => s.clone(),
        _ => Arc::from(""),
    };
    let entry = content.entries.entry(id).or_insert_with(|| Entry::Ansi(Box::new(AnsiEntry { log: AnsiLog::new(), source: Arc::from("") })));
    let Entry::Ansi(a) = entry else { return };
    if a.source == source {
        return;
    }
    match source.strip_prefix(&*a.source) {
        Some(more) => a.log.push(more),
        None => {
            a.log = AnsiLog::new();
            a.log.push(&source);
        }
    }
    a.source = source;
}

fn log(ui: &EffectUi, id: NodeId) -> &AnsiLog {
    match ui.content.entries.get(&id) {
        Some(Entry::Ansi(a)) => &a.log,
        _ => &ui.content.fallback.ansi,
    }
}

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let Some(s) = b.state else { return needs_state(b) };
    let (id, n) = (b.id, b.n);
    let mut view = LogView::new(move |s: &S| log(s.effect_ui(), id))
        .plain()
        .line_numbers(flag(n, Prop::LineNumbers))
        .wrap(flag(n, Prop::SoftWrap))
        .wrap_anywhere(str(n, Prop::SoftWrap) == Some("anywhere"))
        .stick_bottom(true)
        .label(str(n, Prop::Label).unwrap_or("Log").to_owned());
    if let Some(first) = num(n, Prop::FirstLine) {
        view = view.first_line(first.max(1.0) as u64);
    }
    if let Some(v) = n.prop(Prop::HighlightText) {
        let query = v.as_str().or_else(|| field(v, "text").and_then(Data::as_str)).unwrap_or("");
        if !query.is_empty() {
            let sensitive = field(v, "case").and_then(Data::as_str) == Some("sensitive");
            view = view.search_query(query).search_case_sensitive(sensitive);
        }
    }
    if let Some(h) = points(n, Prop::H) {
        view = view.height(h);
    }
    view.build(s, b.kit())
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "ansi_tests.rs"]
mod tests;
