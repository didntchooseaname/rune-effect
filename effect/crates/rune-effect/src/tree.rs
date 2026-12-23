use std::cell::Cell;
use std::collections::BTreeSet;

use rune_effect_js::Data;
use rustc_hash::{FxHashMap, FxHashSet};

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
    version: u64,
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
    nodes: FxHashMap<NodeId, Node>,
    clock: u64,
    /// The version the changes since a view last read any are given. They share it, so a change
    /// climbs only to the first ancestor that has it: those above it do too.
    version: u64,
    read: Cell<bool>,
    detached: FxHashSet<NodeId>,
    layered: BTreeSet<NodeId>,
    /// Lists with a `virtual` prop, and the clock when it last changed.
    virtuals: FxHashMap<NodeId, u64>,
    windows: BTreeSet<NodeId>,
    /// Text fields and editors.
    inputs: BTreeSet<NodeId>,
    dirty: bool,
    /// The clock at the last commit that changed anything.
    committed: u64,
    changes: Changes,
    pub warnings: Vec<String>,
}

impl Default for Tree {
    fn default() -> Self {
        let mut nodes = FxHashMap::default();
        nodes.insert(ROOT, Node::new(Kind::Element(Tag::View)));
        Self {
            nodes,
            clock: 1,
            version: 1,
            read: Cell::new(true),
            detached: FxHashSet::default(),
            layered: BTreeSet::new(),
            virtuals: FxHashMap::default(),
            windows: BTreeSet::new(),
            inputs: BTreeSet::new(),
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

    pub fn touch(&mut self, id: NodeId) {
        self.clock += 1;
        if self.read.take() {
            self.version = self.clock;
        }
        let mut next = Some(id);
        while let Some(n) = next.and_then(|id| self.nodes.get_mut(&id)).filter(|n| n.version != self.version) {
            n.version = self.version;
            next = n.parent;
        }
    }

    /// `n`'s version, for a view that keeps what it builds until the version changes.
    pub fn version_of(&self, n: &Node) -> u64 {
        self.read.set(true);
        n.version
    }

    pub fn create(&mut self, id: NodeId, tag: Tag) {
        self.insert_node(id, Node::new(Kind::Element(tag)));
        if tag == Tag::Window {
            self.windows.insert(id);
        }
        if crate::content::is_content(tag) {
            self.changes.content.push(id);
        }
        if matches!(tag, Tag::Input | Tag::Textarea) || crate::content::is_editor(tag) {
            self.inputs.insert(id);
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
        let on = value == Data::Bool(true);
        let unset = value == Data::Nil;
        let changed = match n.props.binary_search_by_key(&prop, |(k, _)| *k) {
            Ok(i) if unset => {
                n.props.remove(i);
                true
            }
            Ok(i) => {
                let changed = n.props[i].1 != value;
                n.props[i].1 = value;
                changed
            }
            Err(_) if unset => false,
            Err(i) => {
                n.props.insert(i, (prop, value));
                true
            }
        };
        match prop {
            Prop::Layer if on => {
                self.layered.insert(id);
            }
            Prop::Layer => {
                self.layered.remove(&id);
            }
            Prop::Virtual if changed && unset => {
                self.virtuals.remove(&id);
            }
            Prop::Virtual if changed => {
                self.virtuals.insert(id, self.clock + 1);
            }
            // Controlled props are re-sent after every patch.
            Prop::Value => self.changes.values.push(id),
            Prop::Focused if on => self.changes.focus.push(id),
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
            // Views take children off from either end, or one.
            if p.children.last() == Some(&id) {
                p.children.pop();
            } else if let Some(at) = p.children.iter().position(|&c| c == id) {
                p.children.remove(at);
            }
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
                self.inputs.remove(&id);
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
        self.inputs.iter().any(|&id| {
            self.nodes.get(&id).is_some_and(|n| match n.prop(Prop::Id) {
                Some(Data::Str(s)) => &**s == key,
                Some(Data::Num(v)) => v.to_string() == key,
                _ => key.strip_prefix("ru").and_then(|n| n.parse().ok()) == Some(id),
            })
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
        let v = |t: &Tree, id| t.version_of(t.get(id).unwrap());
        let (root, row) = (v(&t, ROOT), v(&t, 2));
        t.set_prop(3, Prop::Color, Data::str("text"));
        assert!(v(&t, 3) > root && v(&t, 1) > root && v(&t, ROOT) > root);
        assert_eq!(v(&t, 2), row, "a sibling keeps its version");
        let before = v(&t, ROOT);
        t.set_prop(3, Prop::Color, Data::str("text"));
        assert_eq!(v(&t, ROOT), before, "setting the same value changes nothing");
    }

    #[test]
    fn changes_share_a_version_until_a_view_reads_one() {
        let mut t = Tree::default();
        for id in 1..=3 {
            t.create(id, Tag::Col);
            t.insert(id - 1, id, None);
        }
        let read = |t: &Tree, id| t.version_of(t.get(id).unwrap());
        let mut before = [ROOT, 1, 2, 3].map(|id| read(&t, id));
        for round in 0..3 {
            // Changed twice between two reads, and once lower than the other time.
            t.set_prop(2, Prop::Gap, Data::Num(round.into()));
            t.set_prop(3, Prop::Gap, Data::Num(round.into()));
            let after = [ROOT, 1, 2, 3].map(|id| read(&t, id));
            assert!(after.iter().zip(before).all(|(a, b)| *a > b), "{before:?} then {after:?}");
            before = after;
        }
    }

    #[test]
    fn a_node_changed_before_its_place_changes_what_it_is_put_in() {
        let mut t = Tree::default();
        for id in 1..=3 {
            t.create(id, Tag::Col);
        }
        t.insert(ROOT, 1, None);
        t.insert(ROOT, 2, None);
        t.insert(1, 3, None);
        let read = |t: &Tree, id| t.version_of(t.get(id).unwrap());
        let [root, one, two] = [ROOT, 1, 2].map(|id| read(&t, id));
        t.set_prop(3, Prop::Gap, Data::Num(1.0));
        t.insert(2, 3, None);
        t.set_prop(3, Prop::Gap, Data::Num(2.0));
        assert!(read(&t, ROOT) > root && read(&t, 1) > one && read(&t, 2) > two);
    }

    #[test]
    fn only_fields_and_editors_are_inputs_by_their_key() {
        let mut t = Tree::default();
        t.create(1, Tag::Input);
        t.create(2, Tag::Textarea);
        t.create(3, Tag::Row);
        for id in 1..=3 {
            t.insert(ROOT, id, None);
        }
        t.set_prop(1, Prop::Id, Data::str("name"));
        t.set_prop(3, Prop::Id, Data::str("row"));
        assert!(t.is_input("name") && t.is_input("ru2"));
        assert!(!t.is_input("ru1") && !t.is_input("row") && !t.is_input("ru3"), "keyed by `id`, or no field");
        t.remove(1);
        t.commit();
        assert!(!t.is_input("name"));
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
