use rune::{Align, El, ScrollSpec};

use rune_effect_js::Data;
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
    center: bool,
    scroll_x: bool,
    stick_bottom: bool,
    anchor: Option<String>,
    side: Option<rune::Side>,
    anchor_align: Option<Align>,
    anchor_gap: Option<f32>,
    anchor_fit: bool,
    anchor_boundary: Option<String>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::W | Prop::H => match v {
            Data::Num(n) if *n >= 0.0 => Ok(()),
            Data::Str(s) if parse_size(s).is_some() => Ok(()),
            _ => bad(prop, v, "a non-negative number, \"full\", \"fit\" or a percentage such as \"40%\""),
        },
        Prop::At => match v {
            Data::List(l) if l.len() == 2 && l.iter().all(|x| matches!(x, Data::Num(n) if n.is_finite())) => Ok(()),
            _ => bad(prop, v, "[x, y]"),
        },
        Prop::Align => one_of(prop, v, &["start", "center", "end", "stretch"]),
        Prop::Justify => one_of(prop, v, &["start", "center", "end", "between"]),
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
        Prop::AnchorFit | Prop::Center | Prop::Wrap | Prop::ScrollX | Prop::StickBottom => flag(prop, v),
        _ => return None,
    })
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
        Prop::MinW => opt(e, num, |e, n| e.min_w(n)),
        Prop::MinH => opt(e, num, |e, n| e.min_h(n)),
        Prop::MaxW => opt(e, num, |e, n| e.max_w(n)),
        Prop::MaxH => opt(e, num, |e, n| e.max_h(n)),
        Prop::Grow => opt(e, num, |e, n| e.grow(n)),
        Prop::Shrink => {
            if num.unwrap_or(0.0) > 0.0 {
                e.shrink()
            } else {
                e
            }
        }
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
        Prop::Gap => opt(e, num, |e, n| e.gap(n)),
        Prop::Align => match v.as_str() {
            Some("start") => e.items_start(),
            Some("center") => e.items_center(),
            Some("end") => e.items_end(),
            Some("stretch") => e.items_stretch(),
            _ => e,
        },
        Prop::Justify => match v.as_str() {
            Some("start") => e.justify_start(),
            Some("center") => e.justify_center(),
            Some("end") => e.justify_end(),
            Some("between") => e.justify_between(),
            _ => e,
        },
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
    e
}

/// Anchoring and scrolling, which take the element's other settings as they are.
pub(super) fn finish_place(mut e: El, p: Pending) -> El {
    if let Some(key) = p.anchor {
        let (side, align, gap) = (p.side.unwrap_or(rune::Side::Bottom), p.anchor_align.unwrap_or(Align::Start), p.anchor_gap.unwrap_or(4.0));
        e = if p.anchor_fit { e.anchored_fit(key, side, align, gap) } else { e.anchored(key, side, align, gap) };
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
