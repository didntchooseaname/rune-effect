use std::ops::Range;

use rune::Tx;
use rune_effect_js::Data;

use crate::style::values;
use crate::tree::{NodeId, Tree};

/// What the `act` transport call asks of one element, run with `Tx` once the view is built.
#[derive(Debug, PartialEq)]
pub(crate) enum Act {
    ScrollCenter,
    ScrollToBottom { smooth: bool },
    ScrollPage(i32),
    StopScroll,
    KeepOnScreen,
    /// Focus that shows its ring (as from the keyboard) or not.
    Focus { ring: bool },
    /// Focus once it is drawn, for an element that comes in with this change.
    FocusWhenShown,
    SelectAll,
    SelectText(Range<usize>),
    ClearSelection,
    /// A `stickBottom` view stops following its end, where it stands, until it is scrolled back.
    ReleaseStickBottom,
    /// Centers the element in the views at or inside the element `within` (all of the window's
    /// when left out), unless it already shows whole there.
    ScrollCenterUnlessVisible { within: Option<String>, smooth: bool },
    /// From a `wheel` handler: this scroll view takes the wheel gesture, momentum included.
    ForwardWheel,
    /// From a `wheel` handler: lets go of the gesture, which goes to what is under the pointer.
    ReleaseWheel,
    /// Puts the row keyed `row` inside this view `offset` points below its top, as `readAnchor`
    /// reads it.
    ScrollToAnchor { row: String, offset: f64 },
}

/// The act named `action`, with `arg` as its options: `[start, end]` UTF-16 code units of the
/// element's text for `selectText`, pages for `scrollPage`, `smooth` for `scrollToBottom`,
/// `ring` for `focus`, `{ within, smooth }` for `scrollCenterUnlessVisible` and `{ key, offset }`
/// for `scrollToAnchor`.
pub(crate) fn parse(tree: &Tree, id: NodeId, action: &str, arg: &Data) -> Result<Act, String> {
    let flag = |key: &str| values::field(arg, key).and_then(Data::as_bool).unwrap_or(false);
    Ok(match action {
        "scrollCenter" => Act::ScrollCenter,
        "scrollToBottom" => Act::ScrollToBottom { smooth: flag("smooth") },
        "scrollPage" => match arg.as_f32().filter(|n| n.is_finite() && n.fract() == 0.0) {
            Some(n) => Act::ScrollPage(n as i32),
            None => return Err(format!("scrollPage takes a whole number of pages, got {}", arg.kind())),
        },
        "stopScroll" => Act::StopScroll,
        "keepOnScreen" => Act::KeepOnScreen,
        "focus" => Act::Focus { ring: flag("ring") },
        "focusWhenShown" => Act::FocusWhenShown,
        "selectAll" => Act::SelectAll,
        "selectText" => match values::nums::<2>(arg) {
            Some([a, b]) if a >= 0.0 && b >= a => {
                let text = tree.text_of(id);
                Act::SelectText(values::utf16_to_byte(&text, a as usize)..values::utf16_to_byte(&text, b as usize))
            }
            _ => return Err("selectText takes [start, end] in UTF-16 code units".into()),
        },
        "clearSelection" => Act::ClearSelection,
        "releaseStickBottom" => Act::ReleaseStickBottom,
        "scrollCenterUnlessVisible" => Act::ScrollCenterUnlessVisible {
            within: values::field(arg, "within").and_then(Data::as_str).map(str::to_owned),
            smooth: flag("smooth"),
        },
        "forwardWheel" => Act::ForwardWheel,
        "releaseWheel" => Act::ReleaseWheel,
        "scrollToAnchor" => match values::field(arg, "key").and_then(Data::as_str) {
            Some(row) if !row.is_empty() => {
                let offset = match values::field(arg, "offset") {
                    Some(Data::Num(n)) if n.is_finite() => *n,
                    _ => 0.0,
                };
                Act::ScrollToAnchor { row: row.to_owned(), offset }
            }
            _ => return Err("scrollToAnchor takes { key, offset }, as readAnchor answers".into()),
        },
        other => return Err(format!("no element act `{other}`")),
    })
}

pub(crate) fn run(act: Act, key: String, tx: &mut Tx) {
    match act {
        Act::ScrollCenter => tx.scroll_center(key),
        Act::ScrollToBottom { smooth: true } => tx.scroll_to_bottom(key),
        Act::ScrollToBottom { smooth: false } => tx.scroll_to_bottom_instant(key),
        Act::ScrollPage(pages) => tx.scroll_page(key, pages),
        Act::StopScroll => tx.stop_scroll(key),
        Act::KeepOnScreen => tx.keep_on_screen(key),
        Act::Focus { ring } => tx.focus(key, ring),
        Act::FocusWhenShown => tx.focus_when_shown(key, true),
        Act::SelectAll => tx.select_all_text(key),
        Act::SelectText(range) => tx.select_text(key, range),
        Act::ClearSelection => tx.clear_text_selection(),
        Act::ReleaseStickBottom => tx.release_stick_bottom(key),
        Act::ScrollCenterUnlessVisible { within, smooth } => {
            let scope = within.unwrap_or_else(|| crate::render::LAYERS.to_owned());
            if smooth { tx.scroll_center_unless_visible_in(scope, key) } else { tx.scroll_center_unless_visible_in_instant(scope, key) }
        }
        Act::ForwardWheel => tx.forward_wheel_to(key),
        Act::ReleaseWheel => tx.release_wheel_owner(),
        Act::ScrollToAnchor { row, offset } => tx.scroll_to_anchor(rune::ScrollAnchor::from_viewport_offset(format!("{key}/{row}"), offset)),
    }
}

#[cfg(test)]
#[path = "acts_tests.rs"]
mod tests;
