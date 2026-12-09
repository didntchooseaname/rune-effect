use std::ops::Range;

use rune::Tx;
use rune_effect_js::Data;

use super::Virtuals;
use super::el::{known_size, row_key};
use crate::protocol::{Prop, Tag};
use crate::render::key_of;
use crate::tree::{NodeId, Tree};

/// Where an item a list scrolls to lands in its viewport.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Align {
    Start,
    Center,
    End,
    /// Only as far as it takes to show the item whole.
    Nearest,
}

impl Align {
    pub(crate) fn of(s: &str) -> Self {
        match s {
            "start" => Align::Start,
            "center" => Align::Center,
            "end" => Align::End,
            _ => Align::Nearest,
        }
    }
}

/// The key of the scroll viewport around `id`.
fn viewport_key(tree: &Tree, id: NodeId) -> Option<String> {
    let mut at = tree.get(id)?.parent;
    while let Some(p) = at {
        let n = tree.get(p)?;
        if n.tag() == Some(Tag::Scroll) {
            return Some(key_of(n, p));
        }
        at = n.parent;
    }
    None
}

/// Where a list scrolls to: item `index` (its end without one), placed by `align`, shifted by
/// `offset` points into it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct ToItem {
    pub(crate) index: Option<usize>,
    pub(crate) align: Align,
    pub(crate) smooth: bool,
    pub(crate) offset: f32,
}

/// Scrolls the virtual list `list` to an item, or to its end. A row Rune hasn't mounted lands
/// too: Rune places it from its list's estimates, then from its layout. The offset shifts the
/// span `align` places, so `start` leaves the viewport that far into the item.
pub(crate) fn scroll_to_item(tree: &Tree, virtuals: &Virtuals, list: NodeId, to: ToItem, tx: &mut Tx) {
    let ToItem { index, align, smooth, offset } = to;
    let Some(n) = tree.get(list) else { return };
    let none = Data::Nil;
    let spec = n.prop(Prop::Virtual).unwrap_or(&none);
    let horizontal = spec.get("horizontal") == Some(&Data::Bool(true));
    let Some(viewport) = viewport_key(tree, list) else { return };
    let Some(index) = index else {
        match (horizontal, smooth) {
            (true, _) => tx.scroll_to_x(viewport, f32::MAX),
            (false, true) => tx.scroll_to_bottom(viewport),
            (false, false) => tx.scroll_to_bottom_instant(viewport),
        }
        return;
    };
    let scope = key_of(n, list);
    let row = row_key(tree, list, index);
    let size = known_size(spec, index);
    let room = || virtuals.viewport_of(list).unwrap_or(size);
    // Rune anchors a row only along a vertical viewport, so a horizontal list reveals it.
    if offset != 0.0 && offset.is_finite() && !horizontal {
        let key = format!("{scope}/{row}");
        let align = match align {
            Align::Nearest => nearest(virtuals.visible_of(list), index),
            align => Some(align),
        };
        match align {
            Some(Align::Start) => tx.scroll_key_to(key, -offset),
            Some(Align::End) => tx.scroll_key_to(key, (room() - size).max(0.0) - offset),
            Some(Align::Center) => tx.scroll_key_center_at(key, room() / 2.0 - offset),
            _ => {}
        }
        return;
    }
    match (align, horizontal) {
        (Align::Center, false) if smooth => tx.scroll_center_in(scope, row),
        (Align::Center, false) => tx.scroll_center_in_instant(scope, row),
        (Align::Start, false) => tx.scroll_key_to(format!("{scope}/{row}"), 0.0),
        (Align::End, false) => tx.scroll_key_to(format!("{scope}/{row}"), (room() - size).max(0.0)),
        _ => tx.scroll_into_view_in(scope, row),
    }
}

/// Where `nearest` puts item `index` shifted by an offset: at the start from above or at the
/// first row, at the end from below or at the last, and nowhere while it shows between them.
fn nearest(visible: Option<Range<usize>>, index: usize) -> Option<Align> {
    let Some(visible) = visible.filter(|v| !v.is_empty()) else { return Some(Align::Start) };
    if index <= visible.start {
        Some(Align::Start)
    } else if index + 1 >= visible.end {
        Some(Align::End)
    } else {
        None
    }
}
