use std::collections::HashMap;

use rune::{Align, Side, Waker};
use rune_effect_js::Data;

use crate::tree::NodeId;

/// Where anchored overlays ended up after flipping, for their `place` events: one per change.
#[derive(Default)]
pub(crate) struct Placements {
    seen: HashMap<NodeId, (&'static str, &'static str)>,
    queued: Vec<NodeId>,
    waker: Option<Waker>,
}

impl Placements {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        self.waker = Some(waker);
    }

    pub(crate) fn observe(&mut self, id: NodeId, side: Side, align: Align) {
        let now = (side_name(side), align_name(align));
        if self.seen.insert(id, now) == Some(now) {
            return;
        }
        if !self.queued.contains(&id) {
            self.queued.push(id);
        }
        if let Some(w) = &self.waker {
            w();
        }
    }

    pub(crate) fn take(&mut self) -> Vec<(NodeId, Data)> {
        let seen = &self.seen;
        self.queued
            .drain(..)
            .filter_map(|id| {
                let (side, align) = *seen.get(&id)?;
                Some((id, Data::map([("side", Data::str(side)), ("align", Data::str(align))])))
            })
            .collect()
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.seen.remove(&id);
        self.queued.retain(|q| *q != id);
    }
}

fn side_name(side: Side) -> &'static str {
    match side {
        Side::Top => "top",
        Side::Bottom => "bottom",
        Side::Left => "left",
        Side::Right => "right",
    }
}

fn align_name(align: Align) -> &'static str {
    match align {
        Align::Start => "start",
        Align::Center => "center",
        Align::End => "end",
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "placement_tests.rs"]
mod tests;
