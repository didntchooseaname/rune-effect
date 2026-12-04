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

/// Scrolls the virtual list `list` to item `index`, or to its end without one. A row Rune hasn't
/// mounted lands too: Rune places it from its list's estimates, then from its layout.
pub(crate) fn scroll_to_item(tree: &Tree, virtuals: &Virtuals, list: NodeId, index: Option<usize>, align: Align, smooth: bool, tx: &mut Tx) {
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
    match (align, horizontal) {
        (Align::Center, false) if smooth => tx.scroll_center_in(scope, row),
        (Align::Center, false) => tx.scroll_center_in_instant(scope, row),
        (Align::Start, false) => tx.scroll_key_to(format!("{scope}/{row}"), 0.0),
        (Align::End, false) => {
            let size = known_size(spec, index);
            let room = virtuals.viewport_of(list).unwrap_or(size);
            tx.scroll_key_to(format!("{scope}/{row}"), (room - size).max(0.0));
        }
        _ => tx.scroll_into_view_in(scope, row),
    }
}
