//! `tree`: rune-kit's virtualized tree. Items come from the `items` prop; which branches are
//! open follows `expandedKeys` and the user, who is heard through `toggle`.

use rune::{El, Tx};
use rune_effect_js::Data;
use rune_kit::{Tree, TreeItem, TreeModel, file_icon};

use super::props::{data_text, str, strings};
use super::{Build, Content, Entry, emit, needs_state};
use crate::protocol::{Event, Prop};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

pub(crate) struct Item {
    label: String,
    badge: Option<String>,
    file: bool,
}

pub(crate) struct TreeEntry {
    model: TreeModel<Item>,
    keys: Vec<String>,
    /// The props last applied.
    items: Option<Data>,
    expanded: Option<Data>,
    selected: Option<Data>,
}

fn insert(model: &mut TreeModel<Item>, keys: &mut Vec<String>, parent: Option<&str>, items: &Data) {
    let Data::List(items) = items else { return };
    for item in items {
        let Some(key) = item.get("key").and_then(data_text) else { continue };
        let label = item.get("label").and_then(data_text).unwrap_or_else(|| key.clone());
        let data = Item {
            label,
            badge: item.get("badge").and_then(data_text),
            file: item.get("icon").and_then(Data::as_str) == Some("file"),
        };
        match item.get("children") {
            Some(children @ Data::List(_)) => {
                model.insert_branch(parent, key.clone(), data);
                keys.push(key.clone());
                insert(model, keys, Some(&key), children);
            }
            _ => {
                model.insert(parent, key.clone(), data);
                keys.push(key);
            }
        }
    }
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let entry = content.entries.entry(id).or_insert_with(|| {
        Entry::Tree(Box::new(TreeEntry {
            model: TreeModel::new().key(crate::key_of(n, id)),
            keys: Vec::new(),
            items: None,
            expanded: None,
            selected: None,
        }))
    });
    let Entry::Tree(t) = entry else { return };
    let items = n.prop(Prop::Items).cloned();
    if items != t.items {
        // Rebuilding drops what is open and selected: keep both across new items.
        let open: Vec<String> = t.keys.iter().filter(|k| t.model.is_expanded(k)).cloned().collect();
        let selected: Vec<String> = t.model.selected().map(str::to_owned).collect();
        t.model.clear();
        t.keys.clear();
        if let Some(items) = &items {
            insert(&mut t.model, &mut t.keys, None, items);
        }
        for k in &open {
            t.model.set_expanded(k, true);
        }
        for k in &selected {
            t.model.select(k);
        }
        t.items = items;
    }
    let expanded = n.prop(Prop::ExpandedKeys).cloned();
    if expanded != t.expanded {
        let want = strings(expanded.as_ref());
        for k in &t.keys {
            t.model.set_expanded(k, want.contains(k));
        }
        t.expanded = expanded;
    }
    let selected = n.prop(Prop::SelectedKey).cloned();
    if selected != t.selected {
        match selected.as_ref().and_then(data_text) {
            Some(k) => t.model.select(&k),
            None => t.model.clear_selection(),
        }
        t.selected = selected;
    }
}

fn model(ui: &EffectUi, id: NodeId) -> &TreeModel<Item> {
    match ui.content.entries.get(&id) {
        Some(Entry::Tree(t)) => &t.model,
        _ => &ui.content.fallback.tree,
    }
}

fn model_mut(ui: &mut EffectUi, id: NodeId) -> &mut TreeModel<Item> {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Tree(t)) => &mut t.model,
        _ => &mut ui.content.fallback.tree,
    }
}

fn key_payload(key: &str) -> Data {
    Data::map([("key", Data::str(key))])
}

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let Some(s) = b.state else { return needs_state(b) };
    let id = b.id;
    let mut tree = Tree::new(move |s: &S| model(s.effect_ui(), id), move |s: &mut S| model_mut(s.effect_ui_mut(), id), |item: &Item| {
        item.label.as_str()
    })
    .row(|item: &Item, _: &rune_kit::TreeRow<'_>| {
        let mut t = TreeItem::new(item.label.clone());
        if item.file {
            t = t.icon(file_icon(&item.label));
        }
        if let Some(badge) = &item.badge {
            t = t.badge(badge.clone());
        }
        t
    })
    .on_select(move |s: &mut S, key: &str, tx: &mut Tx| {
        emit(s, id, Event::Select, key_payload(key), tx);
    })
    .on_open(move |s: &mut S, key: &str, tx: &mut Tx| {
        emit(s, id, Event::Submit, Data::map([("value", Data::str(key))]), tx);
    })
    .on_toggle(move |s: &mut S, key: &str, open: bool, tx: &mut Tx| {
        emit(s, id, Event::Toggle, Data::map([("key", Data::str(key)), ("open", Data::Bool(open))]), tx);
    });
    if let Some(label) = str(b.n, Prop::Label) {
        tree = tree.name(label);
    }
    tree.build(s, b.kit())
}
