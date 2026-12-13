use std::collections::{BTreeSet, HashMap, HashSet};

use rune_effect_js::Data;
use crate::protocol::{EventMask, Prop, Tag};

pub type NodeId = u32;

pub const ROOT: NodeId = 0;

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Element(Tag),
    Text(String),
}

#[derive(Debug)]
pub struct Node {
    pub kind: Kind,
    pub parent: Option<NodeId>,
    pub children: Vec<NodeId>,
    pub props: Vec<(Prop, Data)>,
    pub unknown: Vec<(String, Data)>,
    pub events: EventMask,
    pub version: u64,
}

impl Node {
    fn new(kind: Kind) -> Self {
        Self { kind, parent: None, children: Vec::new(), props: Vec::new(), unknown: Vec::new(), events: 0, version: 0 }
    }

    pub fn prop(&self, p: Prop) -> Option<&Data> {
        self.props.binary_search_by_key(&p, |(k, _)| *k).ok().map(|i| &self.props[i].1)
    }

    pub fn tag(&self) -> Option<Tag> {
        match self.kind {
            Kind::Element(t) => Some(t),
            _ => None,
        }
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct Changes {
    pub values: Vec<NodeId>,
    pub focus: Vec<NodeId>,
    pub freed: Vec<NodeId>,
    /// Fields whose `TextEdit` settings (masking, reveal) changed.
    pub edits: Vec<NodeId>,
    /// Fields whose `selection` changed.
    pub selections: Vec<NodeId>,
    /// Content elements created or whose props changed (`content::sync`).
    pub content: Vec<NodeId>,
}

#[derive(Debug)]
pub struct Tree {
    nodes: HashMap<NodeId, Node>,
    clock: u64,
    detached: HashSet<NodeId>,
    layered: BTreeSet<NodeId>,
    /// Lists with a `virtual` prop, and the clock when it last changed.
    virtuals: HashMap<NodeId, u64>,
    windows: BTreeSet<NodeId>,
    dirty: bool,
    /// The clock at the last commit that changed anything.
    committed: u64,
    changes: Changes,
    pub warnings: Vec<String>,
}

impl Default for Tree {
    fn default() -> Self {
        let mut nodes = HashMap::new();
        nodes.insert(ROOT, Node::new(Kind::Element(Tag::View)));
        Self {
            nodes,
            clock: 1,
            detached: HashSet::new(),
            layered: BTreeSet::new(),
            virtuals: HashMap::new(),
            windows: BTreeSet::new(),
            dirty: true,
            committed: 1,
            changes: Changes::default(),
            warnings: Vec::new(),
        }
    }
}

impl Tree {
    pub fn get(&self, id: NodeId) -> Option<&Node> {
        self.nodes.get(&id)
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.len() <= 1
    }

    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }

    /// Moves on every change to the mirror: equal before and after an entry means the entry
    /// changed nothing a view reads.
    pub fn clock(&self) -> u64 {
        self.clock
    }

    pub fn take_changes(&mut self) -> Changes {
        std::mem::take(&mut self.changes)
    }

    fn warn(&mut self, message: String) {
        if self.warnings.len() < 64 {
            self.warnings.push(message);
        }
    }

    pub fn touch(&mut self, mut id: NodeId) {
        self.clock += 1;
        let v = self.clock;
        loop {
            let Some(n) = self.nodes.get_mut(&id) else { return };
            n.version = v;
            match n.parent {
                Some(p) => id = p,
                None => return,
            }
        }
    }

    pub fn create(&mut self, id: NodeId, tag: Tag) {
        self.insert_node(id, Node::new(Kind::Element(tag)));
        if tag == Tag::Window {
            self.windows.insert(id);
        }
        if crate::content::is_content(tag) {
            self.changes.content.push(id);
        }
    }

    pub fn create_text(&mut self, id: NodeId, text: String) {
        self.insert_node(id, Node::new(Kind::Text(text)));
    }

    fn insert_node(&mut self, id: NodeId, node: Node) {
        if id == ROOT || self.nodes.insert(id, node).is_some() {
            self.warn(format!("node {id} created twice"));
        }
        self.detached.insert(id);
    }

    pub fn set_text(&mut self, id: NodeId, text: String) {
        match self.nodes.get_mut(&id) {
            Some(Node { kind: Kind::Text(t), .. }) => *t = text,
            _ => return self.warn(format!("setText on {id}, which is not a text node")),
        }
        self.touch(id);
    }

    pub fn set_prop(&mut self, id: NodeId, prop: Prop, value: Data) {
        let Some(n) = self.nodes.get_mut(&id) else { return self.warn(format!("setProp on unknown node {id}")) };
        if n.tag().is_some_and(crate::content::is_content) {
            self.changes.content.push(id);
        }
        let i = n.props.binary_search_by_key(&prop, |(k, _)| *k);
        let changed = match (i, &value) {
            (Ok(i), Data::Nil) => {
                n.props.remove(i);
                true
            }
            (Ok(i), v) if n.props[i].1 == *v => false,
            (Ok(i), v) => {
                n.props[i].1 = v.clone();
                true
            }
            (Err(_), Data::Nil) => false,
            (Err(i), v) => {
                n.props.insert(i, (prop, v.clone()));
                true
            }
        };
        if prop == Prop::Layer {
            if value == Data::Bool(true) {
                self.layered.insert(id);
            } else {
                self.layered.remove(&id);
            }
        }
        if prop == Prop::Virtual && changed {
            if value == Data::Nil {
                self.virtuals.remove(&id);
            } else {
                self.virtuals.insert(id, self.clock + 1);
            }
        }
        match prop {
            // Controlled props are re-sent after every patch.
            Prop::Value => self.changes.values.push(id),
            Prop::Focused if value == Data::Bool(true) => self.changes.focus.push(id),
            Prop::Secure | Prop::Revealed if changed => self.changes.edits.push(id),
            Prop::Selection if changed => self.changes.selections.push(id),
            _ => {}
        }
        if changed {
            self.touch(id);
        }
    }

    pub fn set_unknown_prop(&mut self, id: NodeId, name: String, value: Data) {
        let Some(n) = self.nodes.get_mut(&id) else { return };
        if let Some(slot) = n.unknown.iter_mut().find(|(k, _)| *k == name) {
            slot.1 = value;
        } else {
            n.unknown.push((name.clone(), value));
            self.warn(format!("unknown prop `{name}` on node {id}"));
        }
    }

    pub fn set_events(&mut self, id: NodeId, mask: EventMask) {
        let Some(n) = self.nodes.get_mut(&id) else { return };
        if n.events != mask {
            n.events = mask;
            self.touch(id);
        }
    }

    pub fn insert(&mut self, parent: NodeId, id: NodeId, before: Option<NodeId>) {
        if !self.nodes.contains_key(&parent) || !self.nodes.contains_key(&id) || parent == id {
            return self.warn(format!("insert {id} under {parent}: unknown node"));
        }
        self.detach(id);
        let siblings = &mut self.nodes.get_mut(&parent).unwrap().children;
        let at = before.and_then(|b| siblings.iter().position(|&c| c == b)).unwrap_or(siblings.len());
        siblings.insert(at, id);
        self.nodes.get_mut(&id).unwrap().parent = Some(parent);
        self.detached.remove(&id);
        self.touch(parent);
    }

    pub fn remove(&mut self, id: NodeId) {
        if id == ROOT {
            return;
        }
        self.detach(id);
        self.detached.insert(id);
    }

    fn detach(&mut self, id: NodeId) {
        let Some(parent) = self.nodes.get_mut(&id).and_then(|n| n.parent.take()) else { return };
        if let Some(p) = self.nodes.get_mut(&parent) {
            p.children.retain(|&c| c != id);
        }
        self.touch(parent);
    }

    pub fn commit(&mut self) {
        let detached: Vec<NodeId> = self.detached.drain().collect();
        let freed = self.changes.freed.len();
        for id in detached {
            let placed = self.nodes.get(&id).is_some_and(|n| n.parent.is_some());
            if !placed {
                self.free(id);
            }
        }
        // A commit that only moved live values leaves the view as it was.
        if self.clock != self.committed || self.changes.freed.len() != freed {
            self.committed = self.clock;
            self.dirty = true;
        }
    }

    fn free(&mut self, id: NodeId) {
        let mut stack = vec![id];
        while let Some(id) = stack.pop() {
            if let Some(n) = self.nodes.remove(&id) {
                stack.extend(n.children);
                self.changes.freed.push(id);
                self.layered.remove(&id);
                self.virtuals.remove(&id);
                self.windows.remove(&id);
            }
        }
    }

    pub fn layered(&self) -> impl Iterator<Item = NodeId> + '_ {
        self.layered.iter().copied()
    }

    /// The node whose `id` prop is `key`.
    pub fn find_key(&self, key: &str) -> Option<NodeId> {
        self.nodes.iter().find(|(_, n)| n.prop(Prop::Id).and_then(Data::as_str) == Some(key)).map(|(id, _)| *id)
    }

    pub fn virtual_lists(&self) -> impl Iterator<Item = NodeId> + '_ {
        self.virtuals.keys().copied()
    }

    /// Changes whenever node `id`'s `prop` does (only `virtual` is tracked).
    pub fn revision(&self, id: NodeId, prop: Prop) -> u64 {
        if prop == Prop::Virtual { self.virtuals.get(&id).copied().unwrap_or(0) } else { 0 }
    }

    pub fn is_layered(&self, id: NodeId) -> bool {
        self.layered.contains(&id)
    }

    /// `window` elements, which draw in windows of their own.
    pub fn windows(&self) -> impl Iterator<Item = NodeId> + '_ {
        self.windows.iter().copied()
    }

    pub fn is_window(&self, id: NodeId) -> bool {
        self.windows.contains(&id)
    }

    /// The `window` element `id` draws in (itself included), or `None` for the main window.
    pub fn window_of(&self, mut id: NodeId) -> Option<NodeId> {
        loop {
            if self.windows.contains(&id) {
                return Some(id);
            }
            id = self.nodes.get(&id)?.parent?;
        }
    }

    /// Whether `id` hangs from the root (not removed).
    pub fn is_attached(&self, mut id: NodeId) -> bool {
        loop {
            if id == ROOT {
                return true;
            }
            match self.nodes.get(&id).and_then(|n| n.parent) {
                Some(p) => id = p,
                None => return false,
            }
        }
    }

    /// Whether `id` hangs from the root with no `hidden` element on the way, itself included.
    pub fn is_shown(&self, mut id: NodeId) -> bool {
        loop {
            let Some(n) = self.nodes.get(&id) else { return false };
            if n.prop(Prop::Hidden) == Some(&Data::Bool(true)) {
                return false;
            }
            if id == ROOT {
                return true;
            }
            match n.parent {
                Some(p) => id = p,
                None => return false,
            }
        }
    }

    /// Whether the element keyed `key` (its `id` prop, or `ru<node id>` without one) is an input
    /// or an editor.
    pub fn is_input(&self, key: &str) -> bool {
        let unkeyed = key.strip_prefix("ru").and_then(|n| n.parse::<NodeId>().ok()).and_then(|id| self.nodes.get(&id));
        let input = |n: &Node| n.tag().is_some_and(|t| matches!(t, Tag::Input | Tag::Textarea) || crate::content::is_editor(t));
        if let Some(n) = unkeyed.filter(|n| n.prop(Prop::Id).is_none()) {
            return input(n);
        }
        self.nodes.values().any(|n| {
            input(n)
                && match n.prop(Prop::Id) {
                    Some(Data::Str(s)) => &**s == key,
                    Some(Data::Num(v)) => v.to_string() == key,
                    _ => false,
                }
        })
    }

    pub fn text_of(&self, id: NodeId) -> String {
        let mut out = String::new();
        self.push_text(id, &mut out);
        out
    }

    fn push_text(&self, id: NodeId, out: &mut String) {
        let Some(n) = self.nodes.get(&id) else { return };
        match &n.kind {
            Kind::Text(t) => out.push_str(t),
            _ => n.children.iter().for_each(|&c| self.push_text(c, out)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_bump_versions_up_the_ancestor_chain_only() {
        let mut t = Tree::default();
        t.create(1, Tag::Col);
        t.create(2, Tag::Row);
        t.create(3, Tag::Text);
        t.insert(ROOT, 1, None);
        t.insert(1, 2, None);
        t.insert(1, 3, None);
        t.commit();
        let v = |t: &Tree, id| t.get(id).unwrap().version;
        let (root, row) = (v(&t, ROOT), v(&t, 2));
        t.set_prop(3, Prop::Color, Data::str("text"));
        assert!(v(&t, 3) > root && v(&t, 1) > root && v(&t, ROOT) > root);
        assert_eq!(v(&t, 2), row, "a sibling keeps its version");
        let before = v(&t, ROOT);
        t.set_prop(3, Prop::Color, Data::str("text"));
        assert_eq!(v(&t, ROOT), before, "setting the same value changes nothing");
    }

    #[test]
    fn insert_before_moves_and_remove_frees_at_commit_unless_reinserted() {
        let mut t = Tree::default();
        for id in 1..=3 {
            t.create(id, Tag::View);
            t.insert(ROOT, id, None);
        }
        t.insert(ROOT, 3, Some(1));
        assert_eq!(t.get(ROOT).unwrap().children, vec![3, 1, 2]);
        t.remove(1);
        t.remove(2);
        t.insert(ROOT, 2, None);
        t.commit();
        assert!(t.get(1).is_none(), "removed and not re-inserted: freed");
        assert!(t.get(2).is_some(), "moved: kept");
        assert_eq!(t.take_changes().freed, vec![1]);
    }

    #[test]
    fn a_hidden_ancestor_hides_a_layered_descendant() {
        let mut t = Tree::default();
        t.create(1, Tag::View);
        t.create(2, Tag::View);
        t.insert(ROOT, 1, None);
        t.insert(1, 2, None);
        t.set_prop(2, Prop::Layer, Data::Bool(true));
        assert!(t.is_shown(2));
        t.set_prop(1, Prop::Hidden, Data::Bool(true));
        assert!(!t.is_shown(2) && !t.is_shown(1));
        t.set_prop(1, Prop::Hidden, Data::Bool(false));
        assert!(t.is_shown(2));
    }

    #[test]
    fn text_of_joins_text_and_span_children() {
        let mut t = Tree::default();
        t.create(1, Tag::Text);
        t.create_text(2, "Hello, ".into());
        t.create(3, Tag::Span);
        t.create_text(4, "world".into());
        t.insert(1, 2, None);
        t.insert(1, 3, None);
        t.insert(3, 4, None);
        assert_eq!(t.text_of(1), "Hello, world");
    }
}
