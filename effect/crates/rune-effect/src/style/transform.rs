use rune::{El, ScaleMode};

use rune_effect_js::Data;
use super::values::nums;
use super::{Step, bad, flag, one_of};
use crate::protocol::Prop;

/// `skew`: degrees along x, or `[x, y]`; a right angle or more is upright.
fn skew(v: &Data) -> Option<[f32; 2]> {
    let [x, y] = v.as_f32().map(|x| [x, 0.0]).or_else(|| nums::<2>(v))?;
    (x.is_finite() && y.is_finite() && x.abs() < 90.0 && y.abs() < 90.0).then_some([x, y])
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::ScaleXY => match nums::<2>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[x, y] factors (negative mirrors)"),
        },
        Prop::Skew => match skew(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "degrees along x, or [x, y], each between -90 and 90"),
        },
        Prop::TransformMatrix => match nums::<6>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[a, b, c, d, tx, ty] as CSS matrix() takes them"),
        },
        // `liveRotateY` moves through `lives`; a plain prop of it is only checked.
        Prop::RotateY | Prop::LiveRotateY => match v.as_f32() {
            Some(n) if n.is_finite() => Ok(()),
            _ => bad(prop, v, "degrees"),
        },
        Prop::Perspective => match v.as_f32() {
            Some(n) if n.is_finite() && n > 0.0 => Ok(()),
            _ => bad(prop, v, "a positive distance in points"),
        },
        Prop::ScaleMode => one_of(prop, v, &["layer", "screen-units"]),
        Prop::NonScalingStrokes | Prop::ScreenText | Prop::PixelSnapOffset | Prop::ScreenBox => flag(prop, v),
        _ => return None,
    })
}

pub(super) fn apply(e: El, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32().filter(|n| n.is_finite());
    let on = v.as_bool();
    Step::Done(match prop {
        Prop::ScaleXY => match nums::<2>(v) {
            Some([x, y]) => e.scale_xy(x, y),
            None => e,
        },
        Prop::Skew => match skew(v) {
            Some([x, y]) => e.skew_xy(x.to_radians(), y.to_radians()),
            None => e,
        },
        Prop::TransformMatrix => match nums::<6>(v) {
            Some(m) => e.transform_matrix(m),
            None => e,
        },
        Prop::RotateY => match num {
            Some(n) => e.rotate_y(n.to_radians()),
            None => e,
        },
        Prop::Perspective => match num.filter(|n| *n > 0.0) {
            Some(n) => e.perspective(n),
            None => e,
        },
        Prop::ScaleMode => match v.as_str() {
            Some("screen-units") => e.scale_mode(ScaleMode::ScreenUnits),
            Some("layer") => e.scale_mode(ScaleMode::Layer),
            _ => e,
        },
        Prop::NonScalingStrokes => match on {
            Some(on) => e.non_scaling_strokes(on),
            None => e,
        },
        Prop::ScreenText => match on {
            Some(on) => e.screen_text(on),
            None => e,
        },
        Prop::ScreenBox => match on {
            Some(on) => e.screen_box(on),
            None => e,
        },
        Prop::PixelSnapOffset => match on {
            Some(on) => e.pixel_snap_offset(on),
            None => e,
        },
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "transform_tests.rs"]
mod tests;
