use rune::{BackdropBlur, BlendMode, ColorMatrix, El, MotionBlur};

use rune_effect_js::Data;
use super::values::{field, field_num, nums};
use super::{Step, bad};
use crate::protocol::Prop;

/// The most steps one `colorFilter` chain takes.
const MAX_STEPS: usize = 32;

/// The most stops a `mask` takes, as Rune's masks do.
const MAX_MASK_STOPS: usize = 16;

/// The one field of an object that is set.
fn only(v: &Data) -> Option<(&str, &Data)> {
    let Data::Map(fields) = v else { return None };
    let mut set = fields.iter().filter(|(_, x)| !matches!(x, Data::Nil));
    let (k, x) = set.next()?;
    set.next().is_none().then_some((&**k, x))
}

/// One step of a `colorFilter` chain: `{ grayscale | sepia | invert | saturate | contrast |
/// brightness | opacity: amount }`, `{ hueRotate: degrees }`, `{ luminanceToAlpha: true }` or
/// `{ matrix: [20 numbers, row by row] }`.
fn step(v: &Data) -> Option<ColorMatrix> {
    let (k, x) = only(v)?;
    match k {
        "matrix" => match x {
            Data::List(l) if l.len() == 20 => {
                let mut m = [0.0; 20];
                for (slot, n) in m.iter_mut().zip(l) {
                    *slot = n.as_f32().filter(|n| n.is_finite())?;
                }
                Some(ColorMatrix::from_array(m))
            }
            _ => None,
        },
        "luminanceToAlpha" => (x.as_bool() == Some(true)).then(ColorMatrix::luminance_to_alpha),
        _ => {
            let n = x.as_f32().filter(|n| n.is_finite())?;
            Some(match k {
                "grayscale" => ColorMatrix::grayscale(n),
                "sepia" => ColorMatrix::sepia(n),
                "invert" => ColorMatrix::invert(n),
                "saturate" => ColorMatrix::saturate(n),
                "contrast" => ColorMatrix::contrast(n),
                "brightness" => ColorMatrix::brightness(n),
                "opacity" => ColorMatrix::opacity(n),
                "hueRotate" => ColorMatrix::hue_rotate_deg(n),
                _ => return None,
            })
        }
    }
}

/// A `colorFilter`: one step, or a list of them applied in order.
pub(super) fn color_filter(v: &Data) -> Option<ColorMatrix> {
    match v {
        Data::List(l) if l.len() <= MAX_STEPS => l.iter().try_fold(ColorMatrix::IDENTITY, |m, s| Some(m.then(step(s)?))),
        Data::List(_) => None,
        v => step(v),
    }
}

fn blend_mode(s: &str) -> Option<BlendMode> {
    BlendMode::ALL.into_iter().find(|m| m.name() == s)
}

/// `backdropBlur`: a blur in points, or `{ blur, colorFilter }` (the filter runs on the blurred
/// backdrop, as a vibrant glass's saturation does).
fn backdrop(v: &Data) -> Option<BackdropBlur> {
    if let Some(n) = v.as_f32() {
        return (n.is_finite() && n >= 0.0).then(|| BackdropBlur::new(n));
    }
    let Data::Map(fields) = v else { return None };
    if !fields.iter().all(|(k, _)| matches!(&**k, "blur" | "colorFilter")) {
        return None;
    }
    let base = BackdropBlur::new(field_num(v, "blur").filter(|n| *n >= 0.0)?);
    match field(v, "colorFilter") {
        Some(f) => color_filter(f).map(|m| base.color_matrix(m)),
        None => Some(base),
    }
}

/// Mask stops: alphas spread evenly, or `[position, alpha]` pairs.
fn mask_stops(v: &Data) -> Option<Vec<(f32, f32)>> {
    let Data::List(l) = v else { return None };
    if l.is_empty() || l.len() > MAX_MASK_STOPS {
        return None;
    }
    let last = (l.len().max(2) - 1) as f32;
    l.iter()
        .enumerate()
        .map(|(i, s)| match s {
            Data::List(_) => nums::<2>(s).map(|[p, a]| (p, a)),
            s => s.as_f32().filter(|a| a.is_finite()).map(|a| (i as f32 / last, a)),
        })
        .collect()
}

/// What a `mask` asks for.
enum Mask {
    /// Degrees (CSS's convention) and alpha stops.
    Linear(f32, Vec<(f32, f32)>),
    FadeX([f32; 2]),
    FadeY([f32; 2]),
}

/// `mask`: `{ stops, angle }` (a linear alpha gradient over the element and what it holds),
/// `{ fadeX: [start, end] }` or `{ fadeY: [top, bottom] }` (fractions of its size faded at the
/// edges).
fn mask(v: &Data) -> Option<Mask> {
    let Data::Map(fields) = v else { return None };
    if let Some((k, x)) = only(v) {
        match k {
            "fadeX" => return nums::<2>(x).map(Mask::FadeX),
            "fadeY" => return nums::<2>(x).map(Mask::FadeY),
            _ => {}
        }
    }
    if !fields.iter().all(|(k, _)| matches!(&**k, "stops" | "angle")) {
        return None;
    }
    let angle = match field(v, "angle") {
        Some(a) => a.as_f32().filter(|a| a.is_finite())?,
        None => 180.0,
    };
    field(v, "stops").and_then(mask_stops).map(|s| Mask::Linear(angle, s))
}

const BLUR_FIELDS: &[&str] = &["kind", "x", "y", "angle", "scale", "frameDt", "shutterAngle", "maxRadius", "smooth", "tracks"];

/// `motionBlur`: `"auto"` (the element's own springs smear it) or `{ kind, x, y, angle, scale,
/// frameDt, shutterAngle, maxRadius, smooth, tracks }`. With `kind` `"shutter"` (the default)
/// `x`, `y`, `angle` (degrees) and `scale` are how far it moves over one open shutter; with
/// `"velocity"` they are rates per second, over a 180 degree shutter at 60 Hz unless `frameDt`
/// and `shutterAngle` say otherwise.
fn motion_blur(v: &Data) -> Option<MotionBlur> {
    if v.as_str() == Some("auto") {
        return Some(MotionBlur::auto());
    }
    let Data::Map(fields) = v else { return None };
    let num = |k: &str| match field(v, k) {
        None => Some(None),
        Some(x) => x.as_f32().filter(|n| n.is_finite()).map(Some),
    };
    let flag = |k: &str| match field(v, k) {
        None => Some(None),
        Some(x) => x.as_bool().map(Some),
    };
    if !fields.iter().all(|(k, _)| BLUR_FIELDS.contains(&&**k)) {
        return None;
    }
    let (x, y) = (num("x")?, num("y")?);
    let (angle, scale) = (num("angle")?.map(f32::to_radians), num("scale")?);
    let mut blur = match field(v, "kind").map(Data::as_str) {
        None | Some(Some("shutter")) => MotionBlur::shutter(0.0, 0.0),
        Some(Some("velocity")) => MotionBlur::velocity(0.0, 0.0),
        Some(Some("auto")) => MotionBlur::auto(),
        _ => return None,
    };
    if x.is_some() || y.is_some() {
        blur = blur.with_velocity(x.unwrap_or(0.0), y.unwrap_or(0.0));
    }
    if let Some(a) = angle {
        blur = blur.with_angular_velocity(a);
    }
    if let Some(k) = scale {
        blur = blur.with_scale_rate(k);
    }
    if let Some(dt) = num("frameDt")? {
        blur = blur.with_frame_dt(dt);
    }
    if let Some(deg) = num("shutterAngle")? {
        blur = blur.with_shutter_angle(deg);
    }
    if let Some(r) = num("maxRadius")? {
        blur = blur.with_max_radius(r);
    }
    if let Some(on) = flag("smooth")? {
        blur = blur.with_smooth_shutter(on);
    }
    if let Some(on) = flag("tracks")? {
        blur = blur.with_auto_tracks(on);
    }
    Some(blur)
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let ok = |valid: bool, want: &str| if valid { Ok(()) } else { bad(prop, v, want) };
    Some(match prop {
        Prop::ColorFilter => ok(
            color_filter(v).is_some(),
            "a filter such as { grayscale: 1 } or a list of up to 32 (grayscale, sepia, invert, saturate, contrast, brightness, opacity, hueRotate, luminanceToAlpha, matrix)",
        ),
        Prop::BlendMode => ok(
            v.as_str().and_then(blend_mode).is_some(),
            "normal, plus-lighter, multiply, screen, darken, lighten, dst-over, src-atop, dst-out or xor",
        ),
        Prop::BackdropBlur => ok(backdrop(v).is_some(), "a non-negative blur in points, or { blur, colorFilter }"),
        Prop::Mask => ok(mask(v).is_some(), "{ stops, angle }, { fadeX: [start, end] } or { fadeY: [top, bottom] }"),
        // Moves through `lives`; a plain prop of it is only checked.
        Prop::LiveMotionBlur => ok(nums::<2>(v).is_some() || nums::<4>(v).is_some(), "[x, y] or [x, y, angle, scale]"),
        Prop::MotionBlur => ok(
            motion_blur(v).is_some(),
            "\"auto\" or { kind, x, y, angle, scale, frameDt, shutterAngle, maxRadius, smooth, tracks }",
        ),
        _ => return None,
    })
}

pub(super) fn apply(e: El, prop: Prop, v: &Data) -> Step {
    Step::Done(match prop {
        Prop::ColorFilter => match color_filter(v) {
            Some(m) => e.color_matrix(m),
            None => e,
        },
        Prop::BlendMode => match v.as_str().and_then(blend_mode) {
            Some(m) => e.blend_mode(m),
            None => e,
        },
        Prop::BackdropBlur => match backdrop(v) {
            Some(b) => e.backdrop_blur(b),
            None => e,
        },
        Prop::Mask => match mask(v) {
            Some(Mask::Linear(angle, stops)) => e.mask_linear(angle.to_radians(), stops),
            Some(Mask::FadeX([start, end])) => e.mask_fade_x(start, end),
            Some(Mask::FadeY([top, bottom])) => e.mask_fade_y(top, bottom),
            None => e,
        },
        Prop::MotionBlur => match motion_blur(v) {
            Some(b) => e.motion_blur(b),
            None => e,
        },
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "filters_tests.rs"]
mod tests;
