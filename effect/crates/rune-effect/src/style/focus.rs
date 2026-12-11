use rune::{Color, El};

use rune_effect_js::Data;
use super::values::{self, field, field_num, is_color};
use super::{Cx, Step, bad, flag, one_of, opt};
use crate::protocol::Prop;

/// A focus ring: `false` for none, or `{ width, offset, color, radius }`. On a `focusWithinRing`,
/// `visible` draws it only for keyboard focus, `flat` drops the shadows and hover fill while it
/// shows and `except` names elements whose focus draws no ring. `always` draws a ring on pointer
/// focus too.
fn is_ring(v: &Data) -> bool {
    match v {
        Data::Bool(false) => true,
        Data::Map(fields) => fields.iter().all(|(k, x)| match &**k {
            "width" | "offset" | "radius" => matches!(x, Data::Nil) || x.as_f32().is_some_and(|n| n.is_finite()),
            "color" => matches!(x, Data::Nil) || is_color(x),
            "visible" | "flat" | "always" => matches!(x, Data::Nil | Data::Bool(_)),
            "except" => matches!(x, Data::Nil | Data::Str(_)) || matches!(x, Data::List(l) if l.iter().all(|k| matches!(k, Data::Str(_)))),
            _ => false,
        }),
        _ => false,
    }
}

/// The ids a `focusWithinRing`'s `except` names: one, or a list.
fn except(v: &Data) -> Vec<&str> {
    match field(v, "except") {
        Some(Data::Str(s)) => vec![&**s],
        Some(Data::List(l)) => l.iter().filter_map(Data::as_str).collect(),
        _ => Vec::new(),
    }
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::FocusRing | Prop::FocusWithinRing => match is_ring(v) {
            true => Ok(()),
            false => bad(prop, v, "false or { width, offset, color, radius }"),
        },
        Prop::FocusFill | Prop::FocusBorder | Prop::FocusHighlight => super::paint::color(prop, v),
        Prop::FocusReturn | Prop::ModalScope => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "an element id"),
        },
        Prop::DragAxis => one_of(prop, v, &["x", "y"]),
        Prop::DragThreshold => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a non-negative number of points"),
        },
        Prop::KeyboardFocusOnly
        | Prop::FocusFollows
        | Prop::DefaultButton
        | Prop::PressOnReturn
        | Prop::PreserveFocus
        | Prop::RevealSelected
        | Prop::PressFocusesBelow
        | Prop::HoverPassesBelow
        | Prop::PressOnDown
        | Prop::KeyCapture
        | Prop::KeyLayer
        | Prop::ModalClickOutside
        | Prop::ModalWheelOutside
        | Prop::ModalSecondaryRepost
        | Prop::WheelDismissBelow
        | Prop::WheelPassesBelow
        | Prop::TabAlways
        | Prop::FocusOnPress
        | Prop::ControlClickPresses
        | Prop::NoDisabledCursor
        | Prop::LandmarkEntry => flag(prop, v),
        _ => return None,
    })
}

fn ring(env: &super::Env, v: &Data) -> (f32, f32, Color, Option<f32>) {
    let color = field(v, "color").and_then(|c| values::color(env, c)).or_else(|| env.color("accent")).unwrap_or(Color::BLACK);
    (field_num(v, "width").unwrap_or(2.0), field_num(v, "offset").unwrap_or(2.0), color, field_num(v, "radius"))
}

pub(super) fn apply(e: El, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let flag = v.as_bool().unwrap_or(false);
    let color = || values::color(cx.env, v);
    Step::Done(match prop {
        Prop::TabIndex => opt(e, v.as_f32().filter(|n| n.is_finite()), |e, n| e.tab_index(n as i32)),
        Prop::KeyboardFocusOnly if flag => e.keyboard_focus_only(),
        // `false` opts out of the auto-press tabs and radios get by default (manual activation).
        Prop::FocusFollows => match v.as_bool() {
            Some(true) => e.focus_follows(),
            Some(false) => e.no_focus_follows(),
            None => e,
        },
        Prop::LandmarkEntry if flag => e.landmark_entry(),
        Prop::FocusRing => match v {
            Data::Bool(false) => e.no_focus_ring(),
            v => {
                let (w, o, c, r) = ring(cx.env, v);
                let e = e.focus_ring(w, o, c);
                let e = if field(v, "always") == Some(&Data::Bool(true)) { e.focus_ring_always() } else { e };
                opt(e, r, |e, r| e.focus_ring_radius(r))
            }
        },
        Prop::FocusWithinRing if matches!(v, Data::Map(_)) => {
            let (w, o, c, _) = ring(cx.env, v);
            let e = if field(v, "visible") == Some(&Data::Bool(true)) { e.focus_visible_within_ring(w, o, c) } else { e.focus_within_ring(w, o, c) };
            let e = except(v).into_iter().fold(e, |e, k| e.focus_within_ring_except(k));
            let e = if field(v, "always") == Some(&Data::Bool(true)) { e.focus_ring_always() } else { e };
            if field(v, "flat") == Some(&Data::Bool(true)) { e.focus_within_flat() } else { e }
        }
        Prop::FocusFill => opt(e, color(), |e, c| e.focus_fill(c)),
        Prop::FocusBorder => opt(e, color(), |e, c| e.focus_border(c)),
        Prop::FocusHighlight => opt(e, color(), |e, c| e.focus_highlight(c)),
        Prop::DefaultButton if flag => e.default_button(),
        Prop::PressOnReturn if flag => e.press_on_return(),
        Prop::FocusReturn => opt(e, v.as_str(), |e, k| e.focus_return(k)),
        Prop::PreserveFocus => e.preserve_focus_on_press(flag),
        Prop::RevealSelected => e.reveal_selected(flag),
        Prop::PressFocusesBelow if flag => e.press_focuses_below(),
        Prop::HoverPassesBelow if flag => e.hover_passes_below(),
        Prop::WheelPassesBelow if flag => e.wheel_passes_below(),
        Prop::TabAlways => e.tab_always(flag),
        Prop::FocusOnPress if flag => e.focus_on_press(),
        Prop::ControlClickPresses if flag => e.control_click_presses(),
        Prop::NoDisabledCursor if flag => e.no_disabled_cursor(),
        Prop::PressOnDown if flag => e.press_on_down(),
        Prop::WheelDismissBelow => e.wheel_dismiss_below(flag),
        Prop::DragThreshold => opt(e, v.as_f32(), |e, n| e.drag_threshold(n)),
        Prop::DragAxis => match v.as_str() {
            Some("x") => e.touch_drag_axis(true),
            Some("y") => e.touch_drag_axis(false),
            _ => e,
        },
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "focus_tests.rs"]
mod tests;
