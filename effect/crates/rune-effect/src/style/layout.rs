use rune::{Align, El, OverscrollBehavior, ScrollFade, ScrollSpec};

use rune_effect_js::Data;
use super::values::{field, field_num, nums};
use super::{Cx, Step, bad, flag, one_of, opt};
use crate::protocol::Prop;

const TOP: u8 = 1;
const RIGHT: u8 = 2;
const BOTTOM: u8 = 4;
const LEFT: u8 = 8;

#[derive(Default)]
pub(super) struct Pending {
    pad: Option<f32>,
    sides: u8,
    gap: Option<f32>,
    gaps: [Option<f32>; 2],
    center: bool,
    scroll_x: bool,
    stick_bottom: bool,
    anchor: Option<String>,
    side: Option<rune::Side>,
    anchor_align: Option<Align>,
    anchor_gap: Option<f32>,
    anchor_fit: bool,
    anchor_boundary: Option<String>,
    anchor_margin: Option<f32>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::W | Prop::H => match v {
            Data::Num(n) if *n >= 0.0 => Ok(()),
            Data::Str(s) if parse_size(s).is_some() => Ok(()),
            _ => bad(prop, v, "a non-negative number, \"full\", \"fit\" or a percentage such as \"40%\""),
        },
        Prop::MinW | Prop::MinH | Prop::MaxW | Prop::MaxH => match length(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a number or a percentage such as \"40%\""),
        },
        Prop::Basis => match length(v) {
            Some(Length::Points(n)) if n < 0.0 => bad(prop, v, "a non-negative number or a percentage such as \"50%\""),
            Some(_) => Ok(()),
            None => bad(prop, v, "a non-negative number or a percentage such as \"50%\""),
        },
        Prop::Overscroll => match overscroll(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "auto, contain or none, or [x, y] of them"),
        },
        Prop::At => match v {
            Data::List(l) if l.len() == 2 && l.iter().all(|x| matches!(x, Data::Num(n) if n.is_finite())) => Ok(()),
            _ => bad(prop, v, "[x, y]"),
        },
        Prop::Align => one_of(prop, v, &["start", "center", "end", "stretch", "baseline"]),
        Prop::Justify => one_of(prop, v, &["start", "center", "end", "between", "around", "evenly"]),
        Prop::AlignSelf => one_of(prop, v, &["auto", "start", "center", "end", "stretch", "baseline"]),
        Prop::GridPlace => match nums::<4>(v).or_else(|| nums::<2>(v).map(|[c, r]| [c, 1.0, r, 1.0])) {
            Some(q) if q.iter().all(|n| *n >= 0.0) => Ok(()),
            _ => bad(prop, v, "[column, row] or [column, columns, row, rows]"),
        },
        Prop::Pin => match v {
            Data::Map(fields) if fields.iter().all(|(k, x)| matches!(&**k, "left" | "top" | "right" | "bottom") && (matches!(x, Data::Nil) || x.as_f32().is_some_and(|n| n.is_finite()))) => Ok(()),
            _ => bad(prop, v, "{ left, top, right, bottom }"),
        },
        Prop::StuckFade => match nums::<2>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[lead, span]"),
        },
        Prop::WheelScrolls => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "an element id"),
        },
        Prop::Side => one_of(prop, v, &["top", "bottom", "left", "right", "inline-start", "inline-end"]),
        Prop::AnchorAlign => one_of(prop, v, &["start", "center", "end"]),
        Prop::Dir => one_of(prop, v, &["ltr", "rtl", "auto"]),
        Prop::Anchor => match v {
            Data::Str(_) => Ok(()),
            _ if rect_of(v).is_some() => Ok(()),
            _ => bad(prop, v, "an element id or a window rect [x, y, width, height]"),
        },
        Prop::AnchorBoundary => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "an element id"),
        },
        Prop::ScrollFade => match v {
            Data::Num(n) if n.is_finite() && *n >= 0.0 => Ok(()),
            v if is_fade(v, false) => Ok(()),
            _ => bad(prop, v, "a width, or { width, feather, fullAt, linear, blur, endOnly, belowSticky, end }"),
        },
        Prop::FoldGlide => match v.as_str().map(super::values::spring) {
            Some(Ok(_)) => Ok(()),
            _ => bad(prop, v, "a spring such as \"0.3:0\" (seconds, bounce)"),
        },
        Prop::FoldFeather => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a depth in points"),
        },
        Prop::RowFace => match v {
            Data::Str(s) if !s.is_empty() && s.len() <= 256 => Ok(()),
            _ => bad(prop, v, "a name"),
        },
        Prop::FarFromBottom => match v {
            Data::Num(n) if n.is_finite() && *n >= 0.0 => Ok(()),
            Data::Map(_) if field_num(v, "min").is_some_and(|n| n >= 0.0) && field(v, "frame").is_none_or(|f| matches!(f, Data::Str(_))) => Ok(()),
            Data::Map(_) if field_num(v, "gap").is_some_and(|n| n >= 0.0) => Ok(()),
            _ => bad(prop, v, "a distance in points, { min, frame } or { gap }"),
        },
        Prop::AnchorFit
        | Prop::Center
        | Prop::ScrollX
        | Prop::StickBottom
        | Prop::CenterY
        | Prop::ScrollAnchor
        | Prop::Hit
        | Prop::RideTrailing
        | Prop::Inert
        | Prop::MirrorInRtl
        | Prop::TextByteOrder
        | Prop::Unmirrored
        | Prop::ArrivesWhole
        | Prop::WholeRows
        | Prop::ScrollXWheel
        | Prop::ScrollResizeProportion => flag(prop, v),
        Prop::AnchorMargin => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a non-negative number of points"),
        },
        Prop::StickyRight => match v.as_f32() {
            Some(n) if n.is_finite() => Ok(()),
            _ => bad(prop, v, "points from the right edge"),
        },
        _ => return None,
    })
}

/// `scrollFade` as an object; `end` takes `width`, `fullAt`, `linear` and `blur` for the bottom (or
/// right) edge. `blur` blurs what scrolls under the fade, up to that many points at the edge.
fn is_fade(v: &Data, end: bool) -> bool {
    let Data::Map(fields) = v else { return false };
    field_num(v, "width").is_some_and(|w| w >= 0.0)
        && fields.iter().all(|(k, x)| match &**k {
            "width" => true,
            "fullAt" | "blur" => matches!(x, Data::Nil) || x.as_f32().is_some_and(|n| n.is_finite() && n >= 0.0),
            "linear" => matches!(x, Data::Nil | Data::Bool(_)),
            "feather" | "endOnly" | "belowSticky" if !end => matches!(x, Data::Nil | Data::Bool(_)),
            "end" if !end => matches!(x, Data::Nil) || is_fade(x, true),
            _ => false,
        })
}

fn scroll_fade(v: &Data) -> Option<ScrollFade> {
    if let Some(n) = v.as_f32() {
        return (n.is_finite() && n > 0.0).then(|| ScrollFade::strength(n));
    }
    let width = field_num(v, "width")?;
    let on = |k: &str| field(v, k).and_then(Data::as_bool).unwrap_or(false);
    let mut fade = if on("feather") { ScrollFade::feather(width) } else { ScrollFade::strength(width) };
    if let Some(n) = field_num(v, "fullAt") {
        fade = fade.full_at(n);
    }
    if on("linear") {
        fade = fade.linear();
    }
    if let Some(sigma) = field_num(v, "blur") {
        fade = fade.blur(sigma);
    }
    if on("endOnly") {
        fade = fade.end_only();
    }
    if on("belowSticky") {
        fade = fade.below_sticky();
    }
    if let Some(end) = field(v, "end") {
        fade = fade.with_end(scroll_fade(end)?);
    }
    Some(fade)
}

pub(super) fn apply(e: El, p: &mut Pending, _cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32();
    let flag = v.as_bool().unwrap_or(false);
    Step::Done(match prop {
        Prop::W => match size_of(v) {
            Some(Size::Points(n)) => e.w(n),
            Some(Size::Full) => e.w_full(),
            Some(Size::Fit) => e.w_fit(),
            Some(Size::Frac(f)) => e.w_frac(f),
            None => e,
        },
        Prop::H => match size_of(v) {
            Some(Size::Points(n)) => e.h(n),
            Some(Size::Full) => e.h_full(),
            Some(Size::Fit) => e.h_fit(),
            Some(Size::Frac(f)) => e.h_frac(f),
            None => e,
        },
        Prop::MinW => match length(v) {
            Some(Length::Points(n)) => e.min_w(n),
            Some(Length::Frac(f)) => e.min_w_frac(f),
            None => e,
        },
        Prop::MinH => match length(v) {
            Some(Length::Points(n)) => e.min_h(n),
            Some(Length::Frac(f)) => e.min_h_frac(f),
            None => e,
        },
        Prop::MaxW => match length(v) {
            Some(Length::Points(n)) => e.max_w(n),
            Some(Length::Frac(f)) => e.max_w_frac(f),
            None => e,
        },
        Prop::MaxH => match length(v) {
            Some(Length::Points(n)) => e.max_h(n),
            Some(Length::Frac(f)) => e.max_h_frac(f),
            None => e,
        },
        Prop::Basis => match length(v) {
            Some(Length::Points(n)) => e.flex_basis(n),
            Some(Length::Frac(f)) => e.flex_basis_frac(f),
            None => e,
        },
        Prop::Overscroll => match overscroll(v) {
            Some([x, y]) if x == y => e.overscroll_behavior(x),
            Some([x, y]) => e.overscroll_behavior_x(x).overscroll_behavior_y(y),
            None => e,
        },
        Prop::Grow => opt(e, num, |e, n| e.grow(n)),
        Prop::Shrink => match num {
            Some(1.0) => e.shrink(),
            Some(n) if n > 0.0 => e.shrink_by(n),
            _ => e,
        },
        Prop::Aspect => opt(e, num.filter(|n| *n > 0.0), |e, n| e.aspect_ratio(n)),
        Prop::Pad => {
            p.pad = num;
            e
        }
        Prop::Px => opt(e, num, |e, n| {
            p.sides |= LEFT | RIGHT;
            e.px(n)
        }),
        Prop::Py => opt(e, num, |e, n| {
            p.sides |= TOP | BOTTOM;
            e.py(n)
        }),
        Prop::Pt => opt(e, num, |e, n| {
            p.sides |= TOP;
            e.pt(n)
        }),
        Prop::Pr => opt(e, num, |e, n| {
            p.sides |= RIGHT;
            e.pr(n)
        }),
        Prop::Pb => opt(e, num, |e, n| {
            p.sides |= BOTTOM;
            e.pb(n)
        }),
        Prop::Pl => opt(e, num, |e, n| {
            p.sides |= LEFT;
            e.pl(n)
        }),
        Prop::M => opt(e, num, |e, n| e.mx(n).my(n)),
        Prop::Mx => opt(e, num, |e, n| e.mx(n)),
        Prop::My => opt(e, num, |e, n| e.my(n)),
        Prop::Mt => opt(e, num, |e, n| e.mt(n)),
        Prop::Mr => opt(e, num, |e, n| e.mr(n)),
        Prop::Mb => opt(e, num, |e, n| e.mb(n)),
        Prop::Ml => opt(e, num, |e, n| e.ml(n)),
        Prop::Gap => {
            p.gap = num;
            e
        }
        Prop::RowGap => {
            p.gaps[0] = num;
            e
        }
        Prop::ColGap => {
            p.gaps[1] = num;
            e
        }
        Prop::Align => match v.as_str() {
            Some("start") => e.items_start(),
            Some("center") => e.items_center(),
            Some("end") => e.items_end(),
            Some("stretch") => e.items_stretch(),
            Some("baseline") => e.items_baseline(),
            _ => e,
        },
        Prop::Justify => match v.as_str() {
            Some("start") => e.justify_start(),
            Some("center") => e.justify_center(),
            Some("end") => e.justify_end(),
            Some("between") => e.justify_between(),
            Some("around") => e.justify_around(),
            Some("evenly") => e.justify_evenly(),
            _ => e,
        },
        Prop::AlignSelf => match v.as_str() {
            Some("auto") => e.self_auto(),
            Some("start") => e.self_start(),
            Some("center") => e.self_center(),
            Some("end") => e.self_end(),
            Some("stretch") => e.self_stretch(),
            Some("baseline") => e.self_baseline(),
            _ => e,
        },
        Prop::CenterY if flag => e.center_y(),
        Prop::AspectFit => opt(e, num.filter(|n| *n > 0.0), |e, n| e.aspect_fit(n)),
        Prop::AutoFitCols => opt(e, num, |e, n| e.auto_fit_columns(n)),
        Prop::AutoFillCols => opt(e, num, |e, n| e.auto_fill_columns(n)),
        Prop::GridPlace => match nums::<4>(v).or_else(|| nums::<2>(v).map(|[c, r]| [c, 1.0, r, 1.0])) {
            Some([c, cs, r, rs]) => e.grid_place(c as usize, cs as usize, r as usize, rs as usize),
            None => e,
        },
        Prop::GridCell => opt(e, num.filter(|n| *n >= 0.0), |e, n| e.grid_cell(n as usize)),
        Prop::Pin => {
            let side = |k: &str| field_num(v, k);
            if field(v, "left").or(field(v, "top")).or(field(v, "right")).or(field(v, "bottom")).is_some() {
                e.pin(side("left"), side("top"), side("right"), side("bottom"))
            } else {
                e
            }
        }
        Prop::StickyTop => opt(e, num, |e, n| e.sticky_top(n)),
        Prop::StickyBottom => opt(e, num, |e, n| e.sticky_bottom(n)),
        Prop::StickyLeft => opt(e, num, |e, n| e.sticky_left(n)),
        Prop::StickyRight => opt(e, num.filter(|n| n.is_finite()), |e, n| e.sticky_right(n)),
        Prop::StickyShowing => opt(e, num, |e, n| e.sticky_top_showing(n)),
        Prop::StuckFade => opt(e, nums::<2>(v), |e, [lead, span]| e.stuck_fade(lead, span)),
        Prop::StuckReveal => opt(e, num, |e, n| e.stuck_reveal(n)),
        Prop::ScrollFade => opt(e, scroll_fade(v), |e, f| e.scroll_fade(f)),
        Prop::RideBottom => opt(e, num.filter(|n| n.is_finite()), |e, n| e.ride_bottom(n)),
        Prop::TextByteOrder => e.text_byte_order(flag),
        Prop::Unmirrored if flag => e.unmirrored(),
        Prop::WholeRows if flag => e.whole_rows(),
        Prop::ScrollMargin => opt(e, num, |e, n| e.scroll_margin(n)),
        Prop::ScrollAnchor => {
            if flag {
                e.scroll_anchor()
            } else {
                e.no_scroll_anchor()
            }
        }
        Prop::WheelScrolls => opt(e, v.as_str(), |e, k| e.wheel_scrolls(k)),
        Prop::Hit if flag => e.hit(),
        Prop::PaintOrder => opt(e, num, |e, n| e.paint_order(n.clamp(i16::MIN as f32, i16::MAX as f32) as i16)),
        Prop::RideTrailing if flag => e.ride_trailing(),
        Prop::Inert if flag => e.inert(),
        Prop::MirrorInRtl if flag => e.mirror_in_rtl(),
        Prop::Center => {
            p.center = flag;
            e
        }
        Prop::Wrap => {
            if flag {
                e.flex_wrap()
            } else {
                e
            }
        }
        Prop::Cols => opt(e, num.filter(|n| *n >= 1.0), |e, n| e.equal_columns(n as usize)),
        Prop::ScrollX => {
            p.scroll_x = flag;
            e
        }
        Prop::StickBottom => {
            p.stick_bottom = flag;
            e
        }
        Prop::Anchor => {
            p.anchor = v.as_str().map(str::to_owned).or_else(|| rect_of(v).map(rect_anchor_key));
            e
        }
        Prop::AnchorBoundary => {
            p.anchor_boundary = v.as_str().map(str::to_owned);
            e
        }
        Prop::Side => {
            // Layered overlays sit at the root, which lays out left to right: the inline sides are
            // the physical ones.
            p.side = match v.as_str() {
                Some("top") => Some(rune::Side::Top),
                Some("left" | "inline-start") => Some(rune::Side::Left),
                Some("right" | "inline-end") => Some(rune::Side::Right),
                Some("bottom") => Some(rune::Side::Bottom),
                _ => None,
            };
            e
        }
        Prop::AnchorAlign => {
            p.anchor_align = match v.as_str() {
                Some("center") => Some(Align::Center),
                Some("end") => Some(Align::End),
                Some("start") => Some(Align::Start),
                _ => None,
            };
            e
        }
        Prop::AnchorGap => {
            p.anchor_gap = num;
            e
        }
        Prop::AnchorMargin => {
            p.anchor_margin = num.filter(|n| *n >= 0.0);
            e
        }
        Prop::ScrollXWheel => e.scroll_x_wheel(flag),
        Prop::ScrollResizeProportion => e.scroll_resize_proportion(flag),
        Prop::AnchorFit => {
            p.anchor_fit = flag;
            e
        }
        Prop::At => match v {
            Data::List(l) => match (l.first().and_then(Data::as_f32), l.get(1).and_then(Data::as_f32)) {
                (Some(x), Some(y)) => e.absolute(x, y),
                _ => e,
            },
            _ => e,
        },
        Prop::Dir => match v.as_str() {
            Some("ltr") => e.dir(rune::Direction::Ltr),
            Some("rtl") => e.dir(rune::Direction::Rtl),
            Some("auto") => e.dir(rune::Direction::Auto),
            _ => e,
        },
        _ => return Step::Pass(e),
    })
}

/// Padding and centering, which the side props refine.
pub(super) fn finish_box(mut e: El, p: &Pending) -> El {
    match (p.pad, p.sides) {
        (Some(v), 0) => e = e.padding(v),
        (Some(v), s) => {
            if s & TOP == 0 {
                e = e.pt(v);
            }
            if s & RIGHT == 0 {
                e = e.pr(v);
            }
            if s & BOTTOM == 0 {
                e = e.pb(v);
            }
            if s & LEFT == 0 {
                e = e.pl(v);
            }
        }
        (None, _) => {}
    }
    if p.center {
        e = e.center();
    }
    match (p.gap, p.gaps) {
        (gap, [None, None]) => opt(e, gap, |e, n| e.gap(n)),
        (gap, [row, col]) => e.gaps(row.or(gap).unwrap_or(0.0), col.or(gap).unwrap_or(0.0)),
    }
}

/// Anchoring and scrolling, which take the element's other settings as they are.
pub(super) fn finish_place(mut e: El, p: Pending) -> El {
    if let Some(key) = p.anchor {
        let (side, align, gap) = (p.side.unwrap_or(rune::Side::Bottom), p.anchor_align.unwrap_or(Align::Start), p.anchor_gap.unwrap_or(4.0));
        e = if p.anchor_fit { e.anchored_fit(key, side, align, gap) } else { e.anchored(key, side, align, gap) };
        if let Some(margin) = p.anchor_margin {
            e = e.anchored_margin(margin);
        }
        if let Some(boundary) = p.anchor_boundary {
            e = e.anchored_in(boundary);
        }
    }
    if p.scroll_x {
        e = e.scroll_x();
    } else if p.stick_bottom {
        e = e.scroll(ScrollSpec { stick_bottom: true });
    }
    e
}

/// A minimum, maximum or basis: points, or a percentage of the parent as a fraction.
enum Length {
    Points(f32),
    Frac(f32),
}

fn length(v: &Data) -> Option<Length> {
    match v {
        Data::Num(n) if n.is_finite() => Some(Length::Points(*n as f32)),
        Data::Str(s) => match parse_size(s)? {
            Size::Frac(f) => Some(Length::Frac(f)),
            _ => None,
        },
        _ => None,
    }
}

/// `overscroll`: one behavior for both axes, or `[x, y]`.
fn overscroll(v: &Data) -> Option<[OverscrollBehavior; 2]> {
    let one = |v: &Data| match v.as_str()? {
        "auto" => Some(OverscrollBehavior::Auto),
        "contain" => Some(OverscrollBehavior::Contain),
        "none" => Some(OverscrollBehavior::None),
        _ => None,
    };
    match v {
        Data::List(l) if l.len() == 2 => Some([one(&l[0])?, one(&l[1])?]),
        v => one(v).map(|b| [b, b]),
    }
}

pub enum Size {
    Points(f32),
    Full,
    Fit,
    Frac(f32),
}

pub fn parse_size(s: &str) -> Option<Size> {
    match s {
        "full" => Some(Size::Full),
        "fit" => Some(Size::Fit),
        _ => {
            let pct: f32 = s.strip_suffix('%')?.trim().parse().ok()?;
            (pct.is_finite() && pct >= 0.0).then(|| Size::Frac(pct / 100.0))
        }
    }
}

fn size_of(v: &Data) -> Option<Size> {
    match v {
        Data::Num(n) => Some(Size::Points(*n as f32)),
        Data::Str(s) => parse_size(s),
        _ => None,
    }
}

/// `[x, y, width, height]` in window points, as the `anchor` prop takes a rect.
pub fn rect_of(v: &Data) -> Option<[f32; 4]> {
    let Data::List(l) = v else { return None };
    let n: Vec<f32> = l.iter().filter_map(Data::as_f32).filter(|n| n.is_finite()).collect();
    match n.as_slice() {
        [x, y, w, h] if l.len() == 4 && *w >= 0.0 && *h >= 0.0 => Some([*x, *y, *w, *h]),
        _ => None,
    }
}

/// The key of the invisible element `render` places at an anchor rect for overlays to anchor to.
pub fn rect_anchor_key([x, y, w, h]: [f32; 4]) -> String {
    format!("rune-effect-anchor {x} {y} {w} {h}")
}

#[cfg(test)]
#[path = "layout_tests.rs"]
mod tests;
