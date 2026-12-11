use rune::{El, FillRule, LineCap, LineJoin, Shape, StrokeStyle};
use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::{Env, values};
use crate::tree::Node;

/// The most pieces one `shape` element draws, and the longest path data each takes: every piece
/// is triangulated on the UI thread.
const MAX_PIECES: usize = 256;
const MAX_PATH: usize = 64 * 1024;

/// The most numbers one dash pattern takes.
const MAX_DASH: usize = 32;

/// Checks one piece of a `paths` list: `{ d | points | rect, fill | stroke, width, cap, join,
/// miterLimit, dash, dashOffset, rule, radius, crisp }`.
pub(crate) fn check_piece(v: &Data) -> Result<(), String> {
    let Data::Map(fields) = v else { return Err(format!("a piece must be an object, got {}", v.kind())) };
    let mut geometry = 0;
    for (k, x) in fields {
        if matches!(x, Data::Nil) {
            continue;
        }
        let ok = match &**k {
            "d" => {
                geometry += 1;
                x.as_str().is_some_and(|d| d.len() <= MAX_PATH)
            }
            "points" => {
                geometry += 1;
                matches!(x, Data::List(l) if l.len() <= 4096 && l.iter().all(|p| values::nums::<2>(p).is_some()))
            }
            "rect" => {
                geometry += 1;
                values::nums::<4>(x).is_some()
            }
            "fill" | "stroke" => values::is_color(x),
            "width" | "radius" => x.as_f32().is_some_and(|n| n.is_finite() && n >= 0.0),
            "cap" => matches!(x.as_str(), Some("round" | "butt" | "square")),
            "join" => matches!(x.as_str(), Some("round" | "miter" | "bevel")),
            "miterLimit" => x.as_f32().is_some_and(|n| n.is_finite() && n >= 1.0),
            "dash" => values::num_list(x, MAX_DASH).is_some_and(|d| d.iter().all(|n| *n >= 0.0)),
            "dashOffset" => x.as_f32().is_some_and(f32::is_finite),
            "rule" => matches!(x.as_str(), Some("nonzero" | "evenodd")),
            "crisp" => matches!(x, Data::Bool(_)),
            other => return Err(format!("a piece has no field `{other}`")),
        };
        if !ok {
            return Err(format!("a piece's `{k}` is not valid, got {}", x.kind()));
        }
    }
    match geometry {
        1 => Ok(()),
        _ => Err("a piece takes one of `d`, `points` or `rect`".into()),
    }
}

pub(crate) fn check_paths(v: &Data) -> Result<(), String> {
    match v {
        Data::List(l) if l.len() <= MAX_PIECES => l.iter().try_for_each(check_piece),
        Data::List(_) => Err(format!("`paths` takes at most {MAX_PIECES} pieces")),
        _ => Err(format!("`paths` must be a list of pieces, got {}", v.kind())),
    }
}

/// A stroke's cap, joins and dashes, when it asks for more than a round or butt cap.
fn stroke_style(v: &Data) -> Option<StrokeStyle> {
    let cap = values::field(v, "cap").and_then(Data::as_str);
    let join = values::field(v, "join").and_then(Data::as_str);
    let limit = values::field_num(v, "miterLimit");
    let dash = values::field(v, "dash").and_then(|d| values::num_list(d, MAX_DASH));
    let offset = values::field_num(v, "dashOffset");
    if cap != Some("square") && join.is_none() && limit.is_none() && dash.is_none() && offset.is_none() {
        return None;
    }
    let mut style = StrokeStyle::new()
        .with_cap(match cap {
            Some("butt") => LineCap::Butt,
            Some("square") => LineCap::Square,
            _ => LineCap::Round,
        })
        .with_join(match join {
            Some("miter") => LineJoin::Miter,
            Some("bevel") => LineJoin::Bevel,
            _ => LineJoin::Round,
        });
    if let Some(l) = limit {
        style = style.with_miter_limit(l);
    }
    if let Some(d) = dash {
        style = style.with_dash_array(d);
    }
    if let Some(o) = offset {
        style = style.with_dash_offset(o);
    }
    Some(style)
}

fn piece(shape: Shape, v: &Data, env: &Env) -> Shape {
    let color = |k: &str| values::field(v, k).and_then(|c| values::color(env, c));
    let width = values::field_num(v, "width").unwrap_or(1.0);
    let cap = match values::field(v, "cap").and_then(Data::as_str) {
        Some("butt") => LineCap::Butt,
        _ => LineCap::Round,
    };
    let rule = match values::field(v, "rule").and_then(Data::as_str) {
        Some("evenodd") => FillRule::EvenOdd,
        _ => FillRule::NonZero,
    };
    let (fill, stroke) = (color("fill"), color("stroke"));
    let styled = stroke.as_ref().and_then(|_| stroke_style(v));
    // A crisp fill has hard pixel edges, as pixel art or a chart's bars want.
    let crisp = values::field(v, "crisp") == Some(&Data::Bool(true));
    let mut shape = shape;
    if let Some(d) = values::field(v, "d").and_then(Data::as_str) {
        if let Some(c) = fill {
            shape = if crisp { shape.fill_svg_crisp_with(d, rule, c) } else { shape.fill_svg_with(d, rule, c) };
        }
        if let Some(c) = stroke {
            shape = match &styled {
                Some(s) => shape.stroke_svg_styled(d, width, s, c),
                None => shape.stroke_svg(d, width, cap, c),
            };
        }
    } else if let Some(Data::List(points)) = values::field(v, "points") {
        let points: Vec<[f32; 2]> = points.iter().filter_map(values::nums::<2>).collect();
        if let Some(c) = fill {
            shape = if crisp { shape.fill_crisp(points.clone(), c) } else { shape.fill(points.clone(), c) };
        }
        if let Some(c) = stroke {
            shape = match styled {
                Some(s) => shape.stroke_styled(points, false, width, s, c),
                None => shape.stroke_with(points, false, width, cap, c),
            };
        }
    } else if let Some(rect) = values::field(v, "rect").and_then(values::nums::<4>) {
        let radius = values::field_num(v, "radius").unwrap_or(0.0);
        if let Some(c) = fill {
            shape = shape.rounded_rect(rect, radius, c);
        }
        if let Some(c) = stroke {
            let [x, y, w, h] = rect;
            let corners = vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
            shape = match styled {
                Some(s) => shape.stroke_styled(corners, true, width, s, c),
                None => shape.stroke_with(corners, true, width, cap, c),
            };
        }
    }
    shape
}

/// The `shape` element: pieces of vector drawing in its own points, or in `viewBox` units
/// stretched to its size, drawn on to `trim`.
pub(crate) fn element(n: &Node, env: &Env) -> El {
    let mut shape = Shape::new();
    if let Some(Data::List(pieces)) = n.prop(Prop::Paths) {
        for p in pieces.iter().take(MAX_PIECES) {
            shape = piece(shape, p, env);
        }
    }
    if let Some([w, h]) = n.prop(Prop::ViewBox).and_then(values::nums::<2>) {
        shape = shape.view_box(w, h);
    }
    match n.prop(Prop::Trim) {
        Some(Data::Num(t)) => shape = shape.drawn((*t as f32).clamp(0.0, 1.0)),
        Some(v) => {
            if let Some([a, b]) = values::nums::<2>(v) {
                shape = shape.trimmed(a.clamp(0.0, 1.0), b.clamp(0.0, 1.0));
            }
        }
        None => {}
    }
    rune::canvas(shape)
}

/// An `icon`: SVG markup (or its bytes), `size` points square, in the text colour unless `color`
/// says. A fragment of inner elements draws in a `viewBox` square box (24 by default).
pub(crate) fn icon(n: &Node, env: &Env) -> El {
    let size = n.prop(Prop::Size).and_then(Data::as_f32).filter(|s| s.is_finite() && *s > 0.0).unwrap_or(16.0);
    let view = n.prop(Prop::ViewBox).and_then(|v| v.as_f32().or_else(|| values::nums::<2>(v).map(|[w, _]| w))).unwrap_or(24.0);
    let svg = match n.prop(Prop::Src) {
        Some(Data::Str(s)) => Some(s.to_string()),
        Some(Data::Bytes(b)) => std::str::from_utf8(b).ok().map(str::to_owned),
        _ => None,
    };
    match svg.and_then(|s| crate::intern::icon(&s, view)) {
        Some(i) => rune::icon(i, size).color(env.text_color()),
        None => rune::el().size(size, size),
    }
}

#[cfg(test)]
#[path = "shapes_tests.rs"]
mod tests;
