use std::time::Duration;

use rune::{Cursor, El};

use rune_effect_js::Data;
use super::values::{self, field};
use super::{Cx, Step, bad, flag, opt};
use crate::protocol::Prop;

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Cursor => match v {
            Data::Str(s) if cursor(s).is_some() => Ok(()),
            v if is_cursor_image(v) => Ok(()),
            _ => bad(prop, v, "a CSS cursor name or { png, hot }"),
        },
        Prop::HoverFill
        | Prop::PressFill
        | Prop::HoverBorder
        | Prop::PressBorder
        | Prop::PressColor
        | Prop::HoverGroupColor
        | Prop::HoverGroupFill
        | Prop::HoverGroupBorder => super::paint::color(prop, v),
        Prop::HoverBrightness | Prop::PressBrightness => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a non-negative factor"),
        },
        Prop::HoverScale | Prop::HoverGroupScale => match v.as_f32() {
            Some(n) if n.is_finite() && n > 0.0 => Ok(()),
            _ => bad(prop, v, "a positive scale"),
        },
        Prop::HoverRadius | Prop::HoverGroupRadius => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a corner radius in points"),
        },
        Prop::PressOffset => match values::nums::<2>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[x, y]"),
        },
        Prop::GroupOpacity => match values::nums::<2>(v) {
            Some([a, b]) if (0.0..=1.0).contains(&a) && (0.0..=1.0).contains(&b) => Ok(()),
            _ => bad(prop, v, "[rest, hovered] opacities between 0 and 1"),
        },
        Prop::HoverDelays => match values::nums::<2>(v) {
            Some([a, b]) if a >= 0.0 && b >= 0.0 && a <= 60.0 && b <= 60.0 => Ok(()),
            _ => bad(prop, v, "[enter, leave] seconds"),
        },
        Prop::HoverGroup => match v {
            Data::Bool(_) => Ok(()),
            Data::Str(s) if !s.is_empty() => Ok(()),
            _ => bad(prop, v, "a boolean or a group name"),
        },
        Prop::GroupFocusWithin => match v {
            Data::Str(s) if !s.is_empty() => Ok(()),
            _ => bad(prop, v, "the id of an ancestor"),
        },
        Prop::GroupTransition | Prop::HoverTransitionWithin => super::motion::pair(v).map(|_| ()),
        Prop::RevealOnHover | Prop::HoverAlone | Prop::HoverGroupPointer | Prop::HoverTracksBounds => flag(prop, v),
        _ => return None,
    })
}

pub(super) fn apply(e: El, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let flag = v.as_bool().unwrap_or(false);
    let num = v.as_f32().filter(|n| n.is_finite());
    let color = || values::color(cx.env, v);
    Step::Done(match prop {
        Prop::Cursor => match v {
            Data::Str(s) => opt(e, cursor(s), |e, c| e.cursor(c)),
            v => opt(e, cursor_image(v), |e, c| e.cursor(c)),
        },
        Prop::HoverFill => opt(e, color(), |e, c| e.hover_fill(c)),
        Prop::PressFill => opt(e, color(), |e, c| e.press_fill(c)),
        Prop::HoverBorder => opt(e, color(), |e, c| e.hover_border(c)),
        Prop::PressBorder => opt(e, color(), |e, c| e.press_border(c)),
        Prop::PressColor => opt(e, color(), |e, c| e.press_color(c)),
        Prop::HoverBrightness => opt(e, num, |e, n| e.hover_brightness(n)),
        Prop::PressBrightness => opt(e, num, |e, n| e.press_brightness(n)),
        Prop::PressOffset => opt(e, values::nums::<2>(v), |e, [x, y]| e.press_offset(x, y)),
        Prop::HoverScale => opt(e, num, |e, n| e.hover_scale(n)),
        Prop::HoverGroupScale => opt(e, num, |e, n| e.group_scale(n)),
        Prop::HoverRadius => opt(e, num, |e, n| e.hover_radius(n)),
        Prop::HoverGroupRadius => opt(e, num, |e, n| e.group_radius(n)),
        Prop::HoverGroup => match v {
            Data::Bool(true) => e.hover_group(),
            Data::Str(s) => e.hover_group_shared(&**s),
            _ => e,
        },
        Prop::HoverGroupColor => opt(e, color(), |e, c| e.group_color(c)),
        Prop::HoverGroupFill => opt(e, color(), |e, c| e.group_fill(c)),
        Prop::HoverGroupBorder => opt(e, color(), |e, c| e.group_border(c)),
        Prop::RevealOnHover if flag => e.group_opacity(0.0, 1.0),
        Prop::GroupOpacity => opt(e, values::nums::<2>(v), |e, [rest, hovered]| e.group_opacity(rest, hovered)),
        Prop::HoverAlone if flag => e.hover_alone(),
        Prop::HoverGroupPointer if flag => e.hover_group_pointer(),
        Prop::GroupFocusWithin => opt(e, v.as_str().filter(|s| !s.is_empty()), |e, k| e.group_focus_within(k)),
        Prop::GroupTransition => opt(e, super::motion::pair(v).ok(), |e, (a, b)| e.group_motion(a, b)),
        Prop::HoverTransitionWithin => opt(e, super::motion::pair(v).ok(), |e, (a, b)| e.hover_motion_within(a, b)),
        Prop::HoverTracksBounds if flag => e.hover_tracks_bounds(),
        Prop::HoverDelays => opt(e, values::nums::<2>(v), |e, [a, b]| e.hover_delays(Duration::from_secs_f32(a), Duration::from_secs_f32(b))),
        _ => return Step::Pass(e),
    })
}

pub(crate) fn cursor(s: &str) -> Option<Cursor> {
    Some(match s {
        "default" => Cursor::Default,
        "pointer" => Cursor::Pointer,
        "text" => Cursor::Text,
        "grab" => Cursor::Grab,
        "grabbing" => Cursor::Grabbing,
        "not-allowed" => Cursor::NotAllowed,
        "move" => Cursor::Move,
        "all-scroll" => Cursor::AllScroll,
        "col-resize" => Cursor::ResizeColumn,
        "row-resize" => Cursor::ResizeRow,
        "ew-resize" => Cursor::ResizeEw,
        "ns-resize" => Cursor::ResizeNs,
        "nwse-resize" => Cursor::ResizeNwse,
        "nesw-resize" => Cursor::ResizeNesw,
        "n-resize" => Cursor::ResizeN,
        "e-resize" => Cursor::ResizeE,
        "s-resize" => Cursor::ResizeS,
        "w-resize" => Cursor::ResizeW,
        "alias" => Cursor::Alias,
        "copy" => Cursor::Copy,
        "crosshair" => Cursor::Crosshair,
        "cell" => Cursor::Cell,
        "zoom-in" => Cursor::ZoomIn,
        "zoom-out" => Cursor::ZoomOut,
        "help" => Cursor::Help,
        "progress" => Cursor::Progress,
        "wait" => Cursor::Wait,
        "none" => Cursor::Hidden,
        _ => return None,
    })
}

/// The most bytes a cursor picture takes: a 2x PNG of a 32 pt cursor is far below it.
const MAX_CURSOR_PNG: usize = 256 * 1024;

/// An app's own cursor: `{ png, hot: [x, y] }`, a PNG drawn at 2x and its hot spot in points.
fn is_cursor_image(v: &Data) -> bool {
    let Data::Map(fields) = v else { return false };
    matches!(field(v, "png"), Some(Data::Bytes(b)) if b.len() <= MAX_CURSOR_PNG)
        && fields.iter().all(|(k, x)| match &**k {
            "png" => true,
            "hot" => matches!(x, Data::Nil) || values::nums::<2>(x).is_some(),
            _ => false,
        })
}

fn cursor_image(v: &Data) -> Option<Cursor> {
    let Some(Data::Bytes(png)) = field(v, "png") else { return None };
    let hot = field(v, "hot").and_then(values::nums::<2>).unwrap_or([0.0, 0.0]);
    crate::intern::cursor(png, hot).map(Cursor::Image)
}
