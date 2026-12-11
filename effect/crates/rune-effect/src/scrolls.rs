use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use rune::{ScrollPos, Waker};
use rune_effect_js::Data;

use crate::protocol::Event;
use crate::tree::NodeId;

/// Offset, max and viewport: what must change before a viewport reports again.
type Snapshot = [f32; 6];

fn snapshot(pos: &ScrollPos) -> Snapshot {
    [pos.offset[0], pos.offset[1], pos.max[0], pos.max[1], pos.viewport[0], pos.viewport[1]]
}

/// Scroll positions Rune reports mid-frame, where no state is reachable: coalesced per
/// viewport and delivered as `scroll` events on the next poll.
#[derive(Default)]
pub(crate) struct Scrolls {
    pending: Vec<(NodeId, Snapshot)>,
    last: HashMap<NodeId, Snapshot>,
    /// `atbottom` and `farfrombottom` reports, the newest per viewport and event.
    edges: Vec<(NodeId, Event, bool)>,
    /// `scrollsnap` reports: the id of the child each viewport settled on, the newest per viewport.
    snaps: Vec<(NodeId, Option<String>)>,
    waker: Option<Waker>,
}

pub(crate) type SharedScrolls = Rc<RefCell<Scrolls>>;

impl Scrolls {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        self.waker = Some(waker);
    }

    pub(crate) fn queue(&mut self, id: NodeId, pos: &ScrollPos) {
        let snap = snapshot(pos);
        if self.last.get(&id) == Some(&snap) {
            self.pending.retain(|(n, _)| *n != id);
            return;
        }
        match self.pending.iter_mut().find(|(n, _)| *n == id) {
            Some(slot) if slot.1 == snap => return,
            Some(slot) => slot.1 = snap,
            None => self.pending.push((id, snap)),
        }
        if let Some(w) = &self.waker {
            w();
        }
    }

    /// The newest position of every viewport that moved since the last delivery, in the order
    /// they first moved.
    pub(crate) fn take(&mut self) -> Vec<(NodeId, Data)> {
        let pending = std::mem::take(&mut self.pending);
        pending
            .into_iter()
            .map(|(id, snap)| {
                self.last.insert(id, snap);
                (id, payload(snap))
            })
            .collect()
    }

    /// Where viewport `id` last reported it stood.
    pub(crate) fn offset(&self, id: NodeId) -> Option<[f32; 2]> {
        let pending = self.pending.iter().find(|(n, _)| *n == id).map(|(_, s)| s);
        pending.or_else(|| self.last.get(&id)).map(|s| [s[0], s[1]])
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.last.remove(&id);
        self.pending.retain(|(n, _)| *n != id);
        self.edges.retain(|(n, _, _)| *n != id);
        self.snaps.retain(|(n, _)| *n != id);
    }

    /// Viewport `id` settled on the child keyed `key`, or off every snap point.
    pub(crate) fn snap(&mut self, id: NodeId, key: Option<&str>) {
        // A child without an `id` has a generated key the app never saw.
        let key = key.filter(|k| !generated(k)).map(str::to_owned);
        match self.snaps.iter_mut().find(|(n, _)| *n == id) {
            Some(slot) => slot.1 = key,
            None => self.snaps.push((id, key)),
        }
        if let Some(w) = &self.waker {
            w();
        }
    }

    /// Viewport `id` reached or left its bottom (`atbottom`), or stood far from it or came back
    /// (`farfrombottom`).
    pub(crate) fn edge(&mut self, id: NodeId, event: Event, on: bool) {
        match self.edges.iter_mut().find(|(n, e, _)| *n == id && *e == event) {
            Some(slot) => slot.2 = on,
            None => self.edges.push((id, event, on)),
        }
        if let Some(w) = &self.waker {
            w();
        }
    }

    pub(crate) fn take_edges(&mut self) -> Vec<(NodeId, Event, Data)> {
        let edges = std::mem::take(&mut self.edges);
        let snaps = std::mem::take(&mut self.snaps);
        edges
            .into_iter()
            .map(|(id, event, on)| {
                let key = if event == Event::AtBottom { "atBottom" } else { "far" };
                (id, event, Data::map([(key, Data::Bool(on))]))
            })
            .chain(snaps.into_iter().map(|(id, key)| (id, Event::ScrollSnap, Data::map([("id", key.map_or(Data::Nil, |k| Data::str(&k)))]))))
            .collect()
    }
}

/// A key `render::key_of` made up: `ru` and a node id.
fn generated(key: &str) -> bool {
    key.strip_prefix("ru").is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

fn payload([x, y, max_x, max_y, w, h]: Snapshot) -> Data {
    let num = |n: f32| Data::Num(n.into());
    Data::map([
        ("x", num(x)),
        ("y", num(y)),
        ("viewportWidth", num(w)),
        ("viewportHeight", num(h)),
        ("contentWidth", num(w + max_x)),
        ("contentHeight", num(h + max_y)),
    ])
}
