use rune::{Color, El, ImageFilter};

use rune_effect_js::Data;
use super::values::{self, nums, quad};
use super::{Cx, Env, Step, bad, flag, one_of, opt};
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    border: (Option<[f32; 4]>, Option<Color>),
    outline: (Option<f32>, Option<Color>),
    clip: Option<Data>,
    gradient: Gradient,
    border_gradient: Option<[Color; 2]>,
}

/// `gradient` and the props that shape it, applied once all are read.
#[derive(Default)]
struct Gradient {
    stops: Vec<(f32, Color)>,
    /// Degrees, CSS's convention: 0 bottom to top, 90 left to right, 180 (the default) top to bottom.
    angle: Option<f32>,
    /// Radius in points, or `[rx, ry]`: a radial gradient.
    radial: Option<[f32; 2]>,
    /// Degrees a conic gradient starts from, clockwise from 12 o'clock.
    conic: Option<f32>,
    cx: Option<f32>,
    cy: Option<f32>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Fill | Prop::Hover | Prop::Press | Prop::Border | Prop::Outline | Prop::Tint => color(prop, v),
        Prop::BorderWidth => match quad(v) {
            Some(q) if q.iter().all(|n| *n >= 0.0) => Ok(()),
            _ => bad(prop, v, "a width or [top, right, bottom, left]"),
        },
        Prop::Corners => match quad(v) {
            Some(q) if q.iter().all(|n| *n >= 0.0) => Ok(()),
            _ => bad(prop, v, "[top-left, top-right, bottom-right, bottom-left] radii"),
        },
        Prop::Clip => match v {
            Data::Bool(_) | Data::Num(_) => Ok(()),
            Data::Str(s) if matches!(&**s, "x" | "y") => Ok(()),
            v if nums::<4>(v).is_some() => Ok(()),
            _ => bad(prop, v, "a boolean, \"x\", \"y\", a radius or [top-left, top-right, bottom-right, bottom-left]"),
        },
        Prop::ClipFade | Prop::ClipFadeLinear => match nums::<4>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[left, top, right, bottom] fade widths"),
        },
        Prop::ClipFadeX | Prop::ClipFadeXLinear => match fade_x(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a fade width, or [left, right]"),
        },
        Prop::BorderDash => match v.as_f32().map(|n| vec![n]).or_else(|| values::num_list(v, 3)) {
            Some(d) if !d.is_empty() && d.iter().all(|n| *n >= 0.0) => Ok(()),
            _ => bad(prop, v, "a dash length or [dash, gap, phase]"),
        },
        Prop::BorderGradient => match v {
            Data::List(l) if l.len() == 2 && l.iter().all(values::is_color) => Ok(()),
            _ => bad(prop, v, "[top colour, bottom colour]"),
        },
        Prop::Gradient | Prop::TextGradient => match values::is_stops(v) {
            true => Ok(()),
            false => bad(prop, v, "1 to 16 colours, or [position, colour] pairs"),
        },
        Prop::Radial => match v.as_f32().map(|r| [r, r]).or_else(|| nums::<2>(v)) {
            Some([rx, ry]) if rx > 0.0 && ry > 0.0 => Ok(()),
            _ => bad(prop, v, "a positive radius or [rx, ry]"),
        },
        Prop::Shadow => match values::is_shadows(v, true) {
            true => Ok(()),
            false => bad(prop, v, "{ x, y, blur, spread, color, inset } or { x, y, blur, color, drop: true }, or a list of up to 8"),
        },
        Prop::StuckShadow => match values::is_shadows(v, false) {
            true => Ok(()),
            false => bad(prop, v, "{ x, y, blur, spread, color, inset } or a list of up to 8"),
        },
        Prop::Cutouts => match v {
            Data::List(l) if l.len() <= 16 && l.iter().all(|c| nums::<4>(c).is_some()) => Ok(()),
            _ => bad(prop, v, "a list of [x, y, inner, outer] circles"),
        },
        Prop::ImageFilter => one_of(prop, v, &["linear", "nearest"]),
        Prop::ContinuousCorners | Prop::IconOneColor | Prop::BorderLayout | Prop::ShadowOutside => flag(prop, v),
        _ => return None,
    })
}

/// One shadow: around the box, or with `drop` cast from what the element and its subtree draw.
fn cast(e: El, env: &Env, v: &Data) -> El {
    let s = values::shadow(env, v);
    if values::is_drop(v) { e.drop_shadow(s.x, s.y, s.blur, s.color) } else { e.box_shadow(s) }
}

/// `clipFadeX`: one width for both sides, or `[left, right]`.
fn fade_x(v: &Data) -> Option<[f32; 2]> {
    v.as_f32().filter(|n| n.is_finite()).map(|n| [n, n]).or_else(|| nums::<2>(v))
}

pub(super) fn color(prop: Prop, v: &Data) -> Result<(), String> {
    match v {
        Data::Str(_) => Ok(()),
        _ => bad(prop, v, "a colour name or #rrggbb[aa]"),
    }
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32().filter(|n| n.is_finite());
    let color = || values::color(cx.env, v);
    Step::Done(match prop {
        Prop::Fill => opt(e, color(), |e, c| e.fill(c)),
        Prop::Hover => opt(e, color(), |e, c| e.hover(c)),
        Prop::Press => opt(e, color(), |e, c| e.press(c)),
        Prop::Border => {
            p.border.1 = color();
            e
        }
        Prop::BorderWidth => {
            p.border.0 = quad(v);
            e
        }
        Prop::Outline => {
            p.outline.1 = color();
            e
        }
        Prop::OutlineWidth => {
            p.outline.0 = num;
            e
        }
        Prop::Radius => opt(e, num, |e, n| e.radius(n)),
        Prop::Corners => opt(e, quad(v), |e, r| e.corners(r)),
        Prop::ContinuousCorners if v.as_bool() == Some(true) => e.continuous_corners(),
        Prop::Opacity => opt(e, num, |e, n| e.opacity(n)),
        Prop::Clip => {
            p.clip = Some(v.clone());
            e
        }
        Prop::ClipFade => opt(e, nums::<4>(v), |e, [l, t, r, b]| e.clip_fade(l, t, r, b)),
        Prop::ClipFadeLinear => opt(e, nums::<4>(v), |e, [l, t, r, b]| e.clip_fade_linear(l, t, r, b)),
        Prop::ClipFadeX => opt(e, fade_x(v), |e, [l, r]| e.clip_fade_x_edges(l, r)),
        Prop::ClipFadeXLinear => opt(e, fade_x(v), |e, [l, r]| e.clip_fade_x_linear(l, r)),
        Prop::ShadowOutside if v.as_bool() == Some(true) => e.shadow_outside(),
        Prop::BorderLayout if v.as_bool() == Some(true) => e.border_layout(),
        Prop::BorderDash => match v.as_f32().map(|n| vec![n, n]).or_else(|| values::num_list(v, 3)).as_deref() {
            Some([dash]) => e.border_dash(*dash, *dash),
            Some([dash, gap]) => e.border_dash(*dash, *gap),
            Some([dash, gap, phase]) => e.border_dash(*dash, *gap).border_dash_phase(*phase),
            _ => e,
        },
        Prop::BorderGradient => {
            if let Data::List(l) = v
                && let (Some(a), Some(b)) = (values::color(cx.env, &l[0]), values::color(cx.env, &l[1]))
            {
                p.border_gradient = Some([a, b]);
            }
            e
        }
        Prop::Gradient => {
            p.gradient.stops = values::stops(cx.env, v);
            e
        }
        Prop::Angle => {
            p.gradient.angle = num;
            e
        }
        Prop::Radial => {
            p.gradient.radial = num.map(|r| [r, r]).or_else(|| nums::<2>(v));
            e
        }
        Prop::Conic => {
            p.gradient.conic = num;
            e
        }
        Prop::Cx => {
            p.gradient.cx = num;
            e
        }
        Prop::Cy => {
            p.gradient.cy = num;
            e
        }
        // The first shadow draws on top, as in CSS.
        Prop::Shadow => match v {
            Data::List(l) => l.iter().rev().fold(e, |e, s| cast(e, cx.env, s)),
            v => cast(e, cx.env, v),
        },
        Prop::StuckShadow => values::shadows(cx.env, v).into_iter().fold(e, El::stuck_shadow),
        Prop::Cutouts => match v {
            Data::List(l) => e.cutout_circles(l.iter().filter_map(nums::<4>).map(|[x, y, inner, outer]| ([x, y], inner, outer))),
            _ => e,
        },
        Prop::Tint => opt(e, color(), |e, c| e.pixels_tint(c)),
        Prop::ImageFilter => match v.as_str() {
            Some("nearest") => e.image_filter(ImageFilter::Nearest),
            Some("linear") => e.image_filter(ImageFilter::Linear),
            _ => e,
        },
        Prop::IconStroke => opt(e, num.filter(|n| *n > 0.0), |e, n| e.icon_stroke_scale(n)),
        Prop::IconOneColor if v.as_bool() == Some(true) => e.icon_one_color(),
        Prop::IconRotation => opt(e, num, |e, n| e.icon_rotation(n.to_radians())),
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(mut e: El, p: Pending, cx: &Cx) -> El {
    let separator = || cx.env.color("separator").unwrap_or(Color::TRANSPARENT);
    if p.border != (None, None) || p.border_gradient.is_some() {
        let widths = p.border.0.unwrap_or([1.0; 4]);
        let c = p.border.1.unwrap_or_else(separator);
        e = match (p.border_gradient, widths) {
            (Some([top, bottom]), [w, ..]) => e.border_gradient(w, top, bottom),
            (None, [t, r, b, l]) if t == r && r == b && b == l => e.border(t, c),
            (None, sides) => e.border_sides(sides, c),
        };
    }
    if p.outline != (None, None) {
        e = e.outline(p.outline.0.unwrap_or(1.0), 0.0, p.outline.1.unwrap_or_else(separator));
    }
    e = gradient(e, &p.gradient);
    match p.clip {
        Some(Data::Bool(true)) => e.clip_soft(0.0),
        Some(Data::Num(r)) => e.clip_rounded(r as f32),
        Some(Data::Str(s)) if &*s == "x" => e.clip_x(),
        Some(Data::Str(s)) if &*s == "y" => e.clip_y(),
        Some(v) => opt(e, nums::<4>(&v), |e, r| e.clip_corners(r)),
        None => e,
    }
}

fn gradient(e: El, g: &Gradient) -> El {
    if g.stops.is_empty() {
        return e;
    }
    let center = [g.cx.unwrap_or(0.5), g.cy.unwrap_or(0.5)];
    match (g.conic, g.radial) {
        (Some(from), _) => e.conic_gradient(center, from.to_radians(), &g.stops),
        (None, Some(r)) => e.radial_gradient(center, r, &g.stops),
        (None, None) => e.linear_gradient(g.angle.unwrap_or(180.0).to_radians(), &g.stops),
    }
}

/// `textGradient`: the glyphs painted with a linear gradient at `angle`.
pub(super) fn text_gradient(e: El, props: &[(Prop, Data)], cx: &Cx) -> El {
    let Some((_, v)) = props.iter().find(|(p, _)| *p == Prop::TextGradient) else { return e };
    let angle = props.iter().find(|(p, _)| *p == Prop::Angle).and_then(|(_, a)| a.as_f32()).unwrap_or(180.0);
    let stops = values::stops(cx.env, v);
    if stops.is_empty() { e } else { e.text_gradient(rune::Gradient::linear(angle.to_radians(), stops)) }
}

#[cfg(test)]
#[path = "paint_tests.rs"]
mod tests;
