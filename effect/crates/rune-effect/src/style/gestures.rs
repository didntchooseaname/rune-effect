use rune::{El, EscapeBand};

use rune_effect_js::Data;
use super::{Cx, Step, bad, flag, opt};
use crate::protocol::Prop;

/// `escapeBand`: a named band, or a rank of its own (higher dismisses first on Escape).
pub(crate) fn escape_band(v: &Data) -> Option<EscapeBand> {
    match v {
        Data::Str(s) => match &**s {
            "default" => Some(EscapeBand::DEFAULT),
            "modal" => Some(EscapeBand::MODAL),
            "popover" => Some(EscapeBand::POPOVER),
            "tooltip" => Some(EscapeBand::TOOLTIP),
            _ => None,
        },
        Data::Num(n) if n.is_finite() && n.fract() == 0.0 && n.abs() <= f64::from(i32::MAX) => Some(EscapeBand::new("custom", *n as i32)),
        _ => None,
    }
}

/// `keyContext`: a tag, a list of tags, or `{ key: value }` where `true` sets a tag, `false`
/// unsets one an ancestor set and a string sets a value.
fn is_context(v: &Data) -> bool {
    match v {
        Data::Str(s) => !s.is_empty(),
        Data::List(l) => l.iter().all(|t| matches!(t, Data::Str(s) if !s.is_empty())),
        Data::Map(fields) => fields.iter().all(|(k, x)| !k.is_empty() && matches!(x, Data::Bool(_) | Data::Str(_))),
        _ => false,
    }
}

pub(crate) fn key_context(mut e: El, v: &Data) -> El {
    match v {
        Data::Str(s) => e.key_context(&**s),
        Data::List(l) => l.iter().filter_map(Data::as_str).fold(e, |e, t| e.key_context(t)),
        Data::Map(fields) => {
            for (k, x) in fields {
                e = match x {
                    Data::Bool(true) => e.key_context(&**k),
                    Data::Bool(false) => e.unset_key_context(&**k),
                    Data::Str(s) => e.key_context_kv(&**k, &**s),
                    _ => e,
                };
            }
            e
        }
        _ => e,
    }
}

/// The action ids an element's `keyActions` handles.
pub(crate) fn key_actions(v: &Data) -> Vec<String> {
    match v {
        Data::List(l) => l.iter().filter_map(Data::as_str).filter(|s| !s.is_empty()).map(str::to_owned).collect(),
        _ => Vec::new(),
    }
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let points = |want: &str| match v.as_f32() {
        Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
        _ => bad(prop, v, want),
    };
    Some(match prop {
        Prop::LongPressDelay => match v.as_f32() {
            Some(n) if (0.0..=60.0).contains(&n) => Ok(()),
            _ => bad(prop, v, "seconds the press is held (0 for the system's)"),
        },
        Prop::ClickSlop => points("a non-negative number of points"),
        Prop::LongPressDrag => flag(prop, v),
        Prop::KeyContext => match is_context(v) {
            true => Ok(()),
            false => bad(prop, v, "a tag, a list of tags or { key: true | false | value }"),
        },
        Prop::KeyActions => match v {
            Data::List(l) if l.iter().all(|a| matches!(a, Data::Str(s) if !s.is_empty())) => Ok(()),
            _ => bad(prop, v, "a list of action ids"),
        },
        Prop::OverlayTarget | Prop::Portal => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "the name of an overlay target"),
        },
        Prop::EscapeBand => match escape_band(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "default, modal, popover, tooltip or a whole rank"),
        },
        _ => return None,
    })
}

pub(super) fn apply(e: El, _cx: &Cx, prop: Prop, v: &Data) -> Step {
    Step::Done(match prop {
        Prop::ClickSlop => opt(e, v.as_f32(), |e, n| e.click_slop(n)),
        Prop::KeyContext => key_context(e, v),
        Prop::OverlayTarget => opt(e, v.as_str(), |e, name| e.overlay_target(name.to_owned())),
        Prop::EscapeBand => opt(e, escape_band(v), |e, band| e.escape_band(band)),
        // Read with the handlers (`pointer`) and by the parent that portals the element (`render`).
        Prop::LongPressDelay | Prop::LongPressDrag | Prop::KeyActions | Prop::Portal => e,
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "gestures_tests.rs"]
mod tests;
