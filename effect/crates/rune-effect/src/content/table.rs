//! `table`: rune-kit's virtualized table. The app owns rows and their order; the host keeps
//! the table's selection, sort arrow and column widths.

use std::borrow::Cow;

use rune::{Align, El, Tx};
use rune_effect_js::Data;
use rune_kit::{Cell, SortDir, Table, TableColumn, TableState};

use super::props::{data_text, flag, str};
use super::{Build, Content, Entry, emit, needs_state};
use crate::protocol::{Event, Prop};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

struct Column {
    id: String,
    mono: bool,
    muted: bool,
}

pub(crate) struct Row {
    key: String,
    cells: Vec<String>,
}

pub(crate) struct TableEntry {
    state: TableState,
    columns: Vec<Column>,
    specs: Vec<TableColumn>,
    rows: Vec<Row>,
    /// The `sort` and `selectedKey` props last applied.
    sort: Option<Data>,
    selected: Option<Data>,
}

fn column(spec: &Data) -> (Column, TableColumn) {
    let text = |k: &str| spec.get(k).and_then(data_text);
    let id = text("id").unwrap_or_default();
    let mut c = TableColumn::new(id.clone(), text("title").unwrap_or_else(|| id.clone()));
    if let Some(w) = spec.get("width").and_then(Data::as_f32) {
        c = c.width(w);
    }
    if let Some(w) = spec.get("minWidth").and_then(Data::as_f32) {
        c = c.min(w);
    }
    if let Some(w) = spec.get("maxWidth").and_then(Data::as_f32) {
        c = c.max(w);
    }
    if let Some(f) = spec.get("flex").and_then(Data::as_f32) {
        c = c.flex(f);
    }
    c = match spec.get("align").and_then(Data::as_str) {
        Some("center") => c.align(Align::Center),
        Some("end") => c.align(Align::End),
        _ => c,
    };
    if spec.get("sortable").and_then(Data::as_bool) == Some(true) {
        c = c.sortable();
    }
    let flag = |k: &str| spec.get(k).and_then(Data::as_bool) == Some(true);
    (Column { id, mono: flag("mono"), muted: flag("muted") }, c)
}

fn rows(d: Option<&Data>) -> Vec<Row> {
    let Some(Data::List(l)) = d else { return Vec::new() };
    l.iter()
        .enumerate()
        .map(|(i, r)| Row {
            key: r.get("key").and_then(data_text).unwrap_or_else(|| i.to_string()),
            cells: match r.get("cells") {
                Some(Data::List(c)) => c.iter().map(|v| data_text(v).unwrap_or_default()).collect(),
                _ => Vec::new(),
            },
        })
        .collect()
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let entry = content.entries.entry(id).or_insert_with(|| {
        Entry::Table(Box::new(TableEntry {
            state: TableState::new().key(crate::key_of(n, id)),
            columns: Vec::new(),
            specs: Vec::new(),
            rows: Vec::new(),
            sort: None,
            selected: None,
        }))
    });
    let Entry::Table(t) = entry else { return };
    let (columns, specs) = match n.prop(Prop::Columns) {
        Some(Data::List(l)) => l.iter().map(column).unzip(),
        _ => (Vec::new(), Vec::new()),
    };
    t.columns = columns;
    t.specs = specs;
    t.rows = rows(n.prop(Prop::Rows));
    let sort = n.prop(Prop::Sort).cloned();
    if sort != t.sort {
        match &sort {
            Some(Data::List(l)) => {
                let dir = if l.get(1).and_then(Data::as_str) == Some("descending") { SortDir::Descending } else { SortDir::Ascending };
                t.state.set_sort(l.first().and_then(data_text).unwrap_or_default(), dir);
            }
            _ => t.state.clear_sort(),
        }
        t.sort = sort;
    }
    let selected = n.prop(Prop::SelectedKey).cloned();
    if selected != t.selected {
        match selected.as_ref().and_then(data_text) {
            Some(key) => t.state.select(key),
            None => t.state.clear_selection(),
        }
        t.selected = selected;
    }
}

fn entry(ui: &EffectUi, id: NodeId) -> Option<&TableEntry> {
    match ui.content.entries.get(&id) {
        Some(Entry::Table(t)) => Some(t),
        _ => None,
    }
}

fn state(ui: &EffectUi, id: NodeId) -> &TableState {
    entry(ui, id).map_or(&ui.content.fallback.table, |t| &t.state)
}

fn state_mut(ui: &mut EffectUi, id: NodeId) -> &mut TableState {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Table(t)) => &mut t.state,
        _ => &mut ui.content.fallback.table,
    }
}

fn cell(ui: &EffectUi, id: NodeId, row: usize, column: &str) -> Cell {
    let Some(t) = entry(ui, id) else { return Cell::text("") };
    let Some(at) = t.columns.iter().position(|c| c.id == column) else { return Cell::text("") };
    let text = t.rows.get(row).and_then(|r| r.cells.get(at)).cloned().unwrap_or_default();
    let mut c = Cell::text(text);
    if t.columns[at].mono {
        c = c.mono();
    }
    if t.columns[at].muted {
        c = c.muted();
    }
    c
}

fn key_payload(key: &str) -> Data {
    Data::map([("key", Data::str(key))])
}

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let Some(s) = b.state else { return needs_state(b) };
    let id = b.id;
    let mut table = Table::new(
        move |s: &S| state(s.effect_ui(), id),
        move |s: &mut S| state_mut(s.effect_ui_mut(), id),
        move |s: &S| entry(s.effect_ui(), id).map_or(0, |t| t.rows.len()),
        move |s: &S, i| Cow::Borrowed(entry(s.effect_ui(), id).and_then(|t| t.rows.get(i)).map_or("", |r| r.key.as_str())),
    )
    .cell(move |s: &S, row, column: &str| cell(s.effect_ui(), id, row, column))
    .zebra(flag(b.n, Prop::Striped))
    .on_sort(move |s: &mut S, column: &str, dir: SortDir, tx: &mut Tx| {
        let dir = if dir == SortDir::Descending { "descending" } else { "ascending" };
        emit(s, id, Event::Sort, Data::map([("column", Data::str(column)), ("direction", Data::str(dir))]), tx);
    })
    .on_select(move |s: &mut S, key: &str, tx: &mut Tx| {
        emit(s, id, Event::Select, key_payload(key), tx);
    })
    .on_open(move |s: &mut S, key: &str, tx: &mut Tx| {
        emit(s, id, Event::Submit, Data::map([("value", Data::str(key))]), tx);
    });
    if let Some(label) = str(b.n, Prop::Label) {
        table = table.name(label);
    }
    for c in entry(b.ui, id).map(|t| t.specs.clone()).unwrap_or_default() {
        table = table.column(c);
    }
    table.build(s, b.kit())
}
