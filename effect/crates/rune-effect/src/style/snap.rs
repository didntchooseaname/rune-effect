use rune::{El, ScrollSnapAlign, ScrollSnapAxis, ScrollSnapStop, ScrollSnapType};

use rune_effect_js::Data;
use super::{Cx, Step, bad, flag, opt, values};
use crate::protocol::Prop;

/// `scrollSnap`, as CSS `scroll-snap-type` writes it: `"none"`, or an axis (`x`, `y`, `both`)
/// and `mandatory` or `proximity` (the default).
pub(crate) fn snap_type(s: &str) -> Option<ScrollSnapType> {
    let mut words = s.split_whitespace();
    let axis = match words.next()? {
        "none" => return words.next().is_none().then_some(ScrollSnapType::None),
        "x" => ScrollSnapAxis::X,
        "y" => ScrollSnapAxis::Y,
        "both" => ScrollSnapAxis::Both,
        _ => return None,
    };
    let snap = match words.next() {
        None | Some("proximity") => ScrollSnapType::Proximity(axis),
        Some("mandatory") => ScrollSnapType::Mandatory(axis),
        Some(_) => return None,
    };
    words.next().is_none().then_some(snap)
}

fn align(v: &Data) -> Option<ScrollSnapAlign> {
    Some(match v.as_str()? {
        "none" => ScrollSnapAlign::None,
        "start" => ScrollSnapAlign::Start,
        "center" => ScrollSnapAlign::Center,
        "end" => ScrollSnapAlign::End,
        _ => return None,
    })
}

/// `scrollSnapAlign`: one alignment, or `[x, y]`.
fn aligns(v: &Data) -> Option<(ScrollSnapAlign, ScrollSnapAlign)> {
    match v {
        Data::List(l) if l.len() == 2 => Some((align(&l[0])?, align(&l[1])?)),
        v => align(v).map(|a| (a, a)),
    }
}

/// `stickBottomStopAt`: the id of the element a bottom-following view stops following before
/// it scrolls out of the top, and how far below the top it stays (`{ id, offset }`).
pub(crate) fn stop_at(v: &Data) -> Option<(String, f32)> {
    match v {
        Data::Str(s) => Some((s.to_string(), 0.0)),
        Data::Map(_) => {
            let id = values::field(v, "id")?.as_str()?.to_owned();
            let offset = match values::field(v, "offset") {
                None | Some(Data::Nil) => 0.0,
                Some(x) => x.as_f32()?,
            };
            Some((id, offset))
        }
        _ => None,
    }
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::ScrollSnap => match v.as_str().and_then(snap_type) {
            Some(_) => Ok(()),
            None => bad(prop, v, "\"none\" or an axis (x, y, both) and mandatory or proximity"),
        },
        Prop::ScrollSnapAlign => match aligns(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "none, start, center or end, or [x, y]"),
        },
        Prop::ScrollSnapStop => super::one_of(prop, v, &["normal", "always"]),
        Prop::ScrollPadding | Prop::ScrollSnapMargin => match values::quad(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "points, or [top, right, bottom, left]"),
        },
        Prop::StickBottomStopAt => match stop_at(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "an element id or { id, offset }"),
        },
        Prop::FreezeWhileSelected => flag(prop, v),
        _ => return None,
    })
}

pub(super) fn apply(e: El, _cx: &Cx, prop: Prop, v: &Data) -> Step {
    Step::Done(match prop {
        Prop::ScrollSnap => opt(e, v.as_str().and_then(snap_type), |e, t| e.scroll_snap_type(t)),
        Prop::ScrollSnapAlign => opt(e, aligns(v), |e, (x, y)| e.scroll_snap_align_xy(x, y)),
        Prop::ScrollSnapStop => match v.as_str() {
            Some("always") => e.scroll_snap_stop(ScrollSnapStop::Always),
            _ => e.scroll_snap_stop(ScrollSnapStop::Normal),
        },
        Prop::ScrollPadding => opt(e, values::quad(v), |e, s| e.scroll_padding_sides(s)),
        Prop::ScrollSnapMargin => opt(e, values::quad(v), |e, s| e.scroll_snap_margin_sides(s)),
        Prop::StickBottomStopAt => opt(e, stop_at(v), |e, (id, offset)| e.stick_bottom_stop_at(id, offset)),
        Prop::FreezeWhileSelected => match v {
            Data::Bool(on) => e.freeze_while_selected(*on),
            _ => e,
        },
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "snap_tests.rs"]
mod tests;
