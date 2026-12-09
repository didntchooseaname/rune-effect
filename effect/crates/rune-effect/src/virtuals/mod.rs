//! Virtual lists drawn by Rune's `virtual_rows`. Scrolling stays in Rust: the app is told when
//! the rows it should hold move (`ask`) or what shows changes, and the mirror holds only those
//! rows, each the subtree of an element with an `index`.

mod anchor;
mod el;
mod motion;
mod scroll;
mod window;

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use rune::machine::Seq;
use rune::{ScrollPos, Waker};
use rune_effect_js::Data;

use crate::tree::NodeId;

pub(crate) use anchor::{read as read_anchors, with_anchor};
pub(crate) use el::{list, viewport};
pub(crate) use scroll::{Align, ToItem, scroll_to_item};
pub(crate) use window::Axis;

/// Where a viewport stands along one axis.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Pos {
    offset: f32,
    viewport: f32,
    length: f32,
}

/// What a list reports to the app: the items that show, its edges and whether it scrolls.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Report {
    first: usize,
    end: usize,
    at_start: bool,
    at_end: bool,
    scrolling: bool,
}

/// One axis of a list: its items, the ones the app was asked to hold and the ones that show.
#[derive(Debug, Default)]
struct Track {
    count: usize,
    overscan: usize,
    asked: Range<usize>,
    /// `asked` moved since the app last heard.
    ask: bool,
    visible: Range<usize>,
    /// Rune reported `visible` (or a scroll did), so there is something to report.
    seen: bool,
    pos: Option<Pos>,
    reported: Option<Report>,
    motion: motion::Motion,
    moved: bool,
    /// Known sizes, from which the visible items follow the offset (a grid's columns).
    axis: Option<Axis>,
}

impl Track {
    fn new(count: usize, overscan: usize, held: Range<usize>) -> Self {
        Self { count, overscan, asked: held, ..Self::default() }
    }

    fn reask(&mut self) -> bool {
        match window::ask(&self.visible, self.count, self.overscan, &self.asked) {
            Some(r) => {
                self.ask = r != self.asked || self.ask;
                self.asked = r;
                true
            }
            None => false,
        }
    }

    fn scrolled(&mut self, pos: Pos) {
        if self.pos.is_some_and(|p| p.offset != pos.offset) {
            self.moved = true;
        }
        self.pos = Some(pos);
        if let Some(axis) = &self.axis {
            self.visible = axis.visible(pos.offset, pos.viewport);
            self.seen = true;
        }
    }

    fn report(&self) -> Report {
        let (at_start, at_end) = match self.pos {
            Some(p) => (p.offset <= 0.0, p.offset + p.viewport >= p.length - 1.0),
            None => (self.visible.start == 0, self.visible.end >= self.count),
        };
        Report { first: self.visible.start, end: self.visible.end, at_start, at_end, scrolling: self.motion.scrolling() }
    }

    /// How far the viewport's start is into the first item that shows, from the known sizes;
    /// a list Rune measures learns it from Rune's anchor when the payload goes out (`anchor`).
    fn first_offset(&self, first: usize) -> f32 {
        match (&self.axis, self.pos) {
            (Some(axis), Some(pos)) => pos.offset - axis.start(first),
            _ => 0.0,
        }
    }

    fn payload(&self, report: Report, changed: bool) -> Data {
        let num = |n: f64| Data::Num(n);
        let pos = self.pos.unwrap_or_default();
        Data::map([
            ("start", num(self.asked.start as f64)),
            ("end", num(self.asked.end as f64)),
            ("first", num(report.first as f64)),
            ("last", num(report.end as f64 - 1.0)),
            ("atStart", Data::Bool(report.at_start)),
            ("atEnd", Data::Bool(report.at_end)),
            ("offset", num(pos.offset.into())),
            ("viewport", num(pos.viewport.into())),
            ("length", num(pos.length.into())),
            ("scrolling", Data::Bool(report.scrolling)),
            ("changed", Data::Bool(changed)),
            ("firstOffset", num(self.first_offset(report.first).into())),
        ])
    }

    /// Steps the scrolling state at `now`; the time it must be stepped again, if any.
    fn tick(&mut self, seq: &mut Seq, now: f64) -> Option<f64> {
        let mut wake = None;
        if std::mem::take(&mut self.moved) {
            for e in motion::step(seq, &mut self.motion, motion::Event::Moved { now }) {
                if let motion::Effect::WakeAt(t) = e {
                    wake = Some(t);
                }
            }
        }
        if let motion::Motion::Scrolling { attempt, until } = self.motion {
            if now >= until {
                let _ = motion::step(seq, &mut self.motion, motion::Event::Due { attempt, now });
            } else {
                wake = Some(until);
            }
        }
        wake
    }

    /// What the app should hear now: the payload, when it was asked for new items or what it
    /// shows changed.
    fn deliver(&mut self) -> Option<(Data, bool)> {
        if !self.seen {
            return None;
        }
        let report = self.report();
        let changed = self.reported != Some(report);
        if !changed && !self.ask {
            return None;
        }
        self.reported = Some(report);
        self.ask = false;
        Some((self.payload(report, changed), changed))
    }
}

#[derive(Debug, Default)]
struct List {
    rows: Track,
    columns: Option<Track>,
    horizontal: bool,
}

/// How the mirror describes a list each time its element is built.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Shape {
    pub(crate) count: usize,
    pub(crate) overscan: usize,
    pub(crate) horizontal: bool,
    /// The items the app holds now.
    pub(crate) held: Range<usize>,
    pub(crate) columns: Option<(Axis, usize, Range<usize>)>,
}

#[derive(Default)]
pub(crate) struct Virtuals {
    lists: HashMap<NodeId, List>,
    seq: Seq,
    waker: Option<Waker>,
}

pub(crate) type SharedVirtuals = Rc<RefCell<Virtuals>>;

impl Virtuals {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        self.waker = Some(waker);
    }

    fn wake(&self) {
        if let Some(w) = &self.waker {
            w();
        }
    }

    pub(crate) fn configure(&mut self, id: NodeId, shape: Shape) {
        let list = self.lists.entry(id).or_insert_with(|| List {
            rows: Track::new(shape.count, shape.overscan, shape.held.clone()),
            columns: shape.columns.as_ref().map(|(axis, overscan, held)| Track::new(axis.count, *overscan, held.clone())),
            horizontal: shape.horizontal,
        });
        list.horizontal = shape.horizontal;
        let mut asked = false;
        if (list.rows.count, list.rows.overscan) != (shape.count, shape.overscan) {
            (list.rows.count, list.rows.overscan) = (shape.count, shape.overscan);
            asked |= list.rows.reask();
        }
        match (&mut list.columns, shape.columns) {
            (Some(track), Some((axis, overscan, _))) => {
                if (track.count, track.overscan) != (axis.count, overscan) {
                    (track.count, track.overscan) = (axis.count, overscan);
                    if let Some(p) = track.pos {
                        track.visible = axis.visible(p.offset, p.viewport);
                    }
                    track.axis = Some(axis);
                    asked |= track.reask();
                } else {
                    track.axis = Some(axis);
                }
            }
            (slot @ None, Some((axis, overscan, held))) => {
                let mut track = Track::new(axis.count, overscan, held);
                track.axis = Some(axis);
                *slot = Some(track);
            }
            (slot, None) => *slot = None,
        }
        if asked {
            self.wake();
        }
    }

    /// The items of list `id` that show, as Rune reports them.
    pub(crate) fn visible(&mut self, id: NodeId, range: Range<usize>) {
        let Some(list) = self.lists.get_mut(&id) else { return };
        list.rows.visible = range;
        list.rows.seen = true;
        list.rows.reask();
        self.wake();
    }

    /// The viewport around list `id` scrolled.
    pub(crate) fn scrolled(&mut self, id: NodeId, pos: &ScrollPos) {
        let Some(list) = self.lists.get_mut(&id) else { return };
        let along = |axis: usize| Pos { offset: pos.offset[axis], viewport: pos.viewport[axis], length: pos.viewport[axis] + pos.max[axis] };
        list.rows.scrolled(along(if list.horizontal { 0 } else { 1 }));
        if let Some(columns) = &mut list.columns {
            columns.scrolled(along(0));
            columns.reask();
        }
        self.wake();
    }

    /// The `rows` events to send, by list, and when to step again for lists still scrolling.
    pub(crate) fn take(&mut self, now: f64) -> (Vec<(NodeId, Data)>, Option<f64>) {
        let mut out = Vec::new();
        let mut wake: Option<f64> = None;
        let mut soonest = |t: Option<f64>| {
            if let Some(t) = t {
                wake = Some(wake.map_or(t, |w| w.min(t)));
            }
        };
        for (&id, list) in &mut self.lists {
            soonest(list.rows.tick(&mut self.seq, now));
            let columns = list.columns.as_mut().map(|c| {
                soonest(c.tick(&mut self.seq, now));
                c.deliver()
            });
            let rows = list.rows.deliver();
            let columns = columns.flatten();
            if rows.is_none() && columns.is_none() {
                continue;
            }
            let (mut payload, _) = rows.unwrap_or_else(|| {
                let report = list.rows.report();
                (list.rows.payload(report, false), false)
            });
            if let (Data::Map(fields), Some((c, _))) = (&mut payload, columns) {
                fields.push(("columns".into(), c));
            }
            out.push((id, payload));
        }
        out.sort_by_key(|(id, _)| *id);
        (out, wake)
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.lists.remove(&id);
    }

    /// How long the viewport around list `id` is along the list, once it has scrolled.
    pub(crate) fn viewport_of(&self, id: NodeId) -> Option<f32> {
        self.lists.get(&id)?.rows.pos.map(|p| p.viewport)
    }

    /// The items of list `id` that show, once Rune has said.
    pub(crate) fn visible_of(&self, id: NodeId) -> Option<Range<usize>> {
        self.lists.get(&id).filter(|l| l.rows.seen).map(|l| l.rows.visible.clone())
    }
}

#[cfg(test)]
mod tests;
