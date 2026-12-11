use rune::{AlignContent, El, GridAutoFlow, GridTrack, JustifyItems, JustifySelf};

use rune_effect_js::Data;
use super::values::{field, field_num};
use super::{Step, bad, one_of};
use crate::protocol::Prop;

/// The most tracks a grid's columns or rows take.
const MAX_TRACKS: usize = 64;

/// A track's own sizing keyword: `"auto"`, `"min-content"` or `"max-content"`.
fn keyword(s: &str) -> Option<GridTrack> {
    Some(match s {
        "auto" => GridTrack::auto(),
        "min-content" => GridTrack::min_content(),
        "max-content" => GridTrack::max_content(),
        _ => return None,
    })
}

/// `"<n>fr"`: a share of the room left, at least what its content needs.
fn share(s: &str) -> Option<f32> {
    let n: f32 = s.strip_suffix("fr")?.trim().parse().ok()?;
    (n.is_finite() && n > 0.0).then_some(n)
}

/// A bound of `{ minmax: [min, max] }`: points or a keyword, and for `max` a share too.
fn bound(v: &Data, max: bool) -> Option<GridTrack> {
    match v {
        Data::Num(n) if n.is_finite() && *n >= 0.0 => Some(GridTrack::fixed(*n as f32)),
        Data::Str(s) => match share(s) {
            Some(n) => max.then(|| GridTrack::fr(n)),
            None => keyword(s),
        },
        _ => None,
    }
}

/// A grid track: points, `"<n>fr"`, `"auto"`, `"min-content"`, `"max-content"`, `{ min, share }`,
/// `{ fitContent: points }` or `{ minmax: [min, max] }`.
pub(super) fn track(v: &Data) -> Option<GridTrack> {
    match v {
        Data::Num(n) if n.is_finite() && *n >= 0.0 => Some(GridTrack::fixed(*n as f32)),
        // Kept as it always drew: a share that may shrink below its content.
        Data::Str(s) if s.ends_with("fr") => share(s).map(|n| GridTrack::new(0.0, n)),
        Data::Str(s) => keyword(s),
        Data::Map(fields) => {
            if let Some(max) = field_num(v, "fitContent") {
                return (fields.len() == 1 && max >= 0.0).then(|| GridTrack::fit_content(max));
            }
            if let Some(Data::List(pair)) = field(v, "minmax") {
                return match pair.as_slice() {
                    [a, b] if fields.len() == 1 => Some(GridTrack::minmax(bound(a, false)?, bound(b, true)?)),
                    _ => None,
                };
            }
            if !fields.iter().all(|(k, _)| matches!(&**k, "min" | "share")) {
                return None;
            }
            let (min, share) = (field_num(v, "min").unwrap_or(0.0), field_num(v, "share").unwrap_or(0.0));
            (min >= 0.0 && share >= 0.0).then(|| GridTrack::new(min, share))
        }
        _ => None,
    }
}

fn tracks(v: &Data) -> Option<Vec<GridTrack>> {
    match v {
        Data::List(l) if !l.is_empty() && l.len() <= MAX_TRACKS => l.iter().map(track).collect(),
        _ => None,
    }
}

const CONTENT: &[&str] = &["normal", "start", "end", "flex-start", "flex-end", "center", "stretch", "between", "evenly", "around"];
const ITEMS: &[&str] = &["normal", "start", "end", "flex-start", "flex-end", "self-start", "self-end", "center", "baseline", "stretch"];
const SELF: &[&str] = &["auto", "start", "end", "flex-start", "flex-end", "self-start", "self-end", "center", "baseline", "stretch"];
const FLOW: &[&str] = &["row", "column", "row-dense", "column-dense"];

fn align_content(s: &str) -> Option<AlignContent> {
    Some(match s {
        "normal" => AlignContent::Normal,
        "start" => AlignContent::Start,
        "end" => AlignContent::End,
        "flex-start" => AlignContent::FlexStart,
        "flex-end" => AlignContent::FlexEnd,
        "center" => AlignContent::Center,
        "stretch" => AlignContent::Stretch,
        "between" => AlignContent::SpaceBetween,
        "evenly" => AlignContent::SpaceEvenly,
        "around" => AlignContent::SpaceAround,
        _ => return None,
    })
}

fn justify_items(s: &str) -> Option<JustifyItems> {
    Some(match s {
        "normal" => JustifyItems::Normal,
        "start" => JustifyItems::Start,
        "end" => JustifyItems::End,
        "flex-start" => JustifyItems::FlexStart,
        "flex-end" => JustifyItems::FlexEnd,
        "self-start" => JustifyItems::SelfStart,
        "self-end" => JustifyItems::SelfEnd,
        "center" => JustifyItems::Center,
        "baseline" => JustifyItems::Baseline,
        "stretch" => JustifyItems::Stretch,
        _ => return None,
    })
}

fn justify_self(s: &str) -> Option<JustifySelf> {
    Some(match s {
        "auto" => JustifySelf::Auto,
        "start" => JustifySelf::Start,
        "end" => JustifySelf::End,
        "flex-start" => JustifySelf::FlexStart,
        "flex-end" => JustifySelf::FlexEnd,
        "self-start" => JustifySelf::SelfStart,
        "self-end" => JustifySelf::SelfEnd,
        "center" => JustifySelf::Center,
        "baseline" => JustifySelf::Baseline,
        "stretch" => JustifySelf::Stretch,
        _ => return None,
    })
}

fn flow(s: &str) -> Option<GridAutoFlow> {
    Some(match s {
        "row" => GridAutoFlow::Row,
        "column" => GridAutoFlow::Column,
        "row-dense" => GridAutoFlow::RowDense,
        "column-dense" => GridAutoFlow::ColumnDense,
        _ => return None,
    })
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::GridCols | Prop::GridRows => match tracks(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "1 to 64 tracks: points, \"<n>fr\", \"auto\", \"min-content\", \"max-content\", { min, share }, { fitContent } or { minmax }"),
        },
        Prop::AutoFitRows | Prop::AutoFillRows => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "the least height of a row in points"),
        },
        Prop::EqualRows => match v.as_f32() {
            Some(n) if (1.0..=1024.0).contains(&n) => Ok(()),
            _ => bad(prop, v, "a number of rows"),
        },
        Prop::AlignContent => one_of(prop, v, CONTENT),
        Prop::JustifyItems => one_of(prop, v, ITEMS),
        Prop::JustifySelf => one_of(prop, v, SELF),
        Prop::GridAutoFlow => one_of(prop, v, FLOW),
        _ => return None,
    })
}

pub(super) fn apply(e: El, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32().filter(|n| n.is_finite());
    let s = v.as_str();
    Step::Done(match prop {
        Prop::GridCols => match tracks(v) {
            Some(t) => e.grid_columns(&t),
            None => e,
        },
        Prop::GridRows => match tracks(v) {
            Some(t) => e.grid_rows(&t),
            None => e,
        },
        Prop::AutoFitRows => match num {
            Some(n) => e.auto_fit_rows(n),
            None => e,
        },
        Prop::AutoFillRows => match num {
            Some(n) => e.auto_fill_rows(n),
            None => e,
        },
        Prop::EqualRows => match num.filter(|n| *n >= 1.0) {
            Some(n) => e.equal_rows(n as usize),
            None => e,
        },
        Prop::AlignContent => match s.and_then(align_content) {
            Some(a) => e.align_content(a),
            None => e,
        },
        Prop::JustifyItems => match s.and_then(justify_items) {
            Some(a) => e.justify_items(a),
            None => e,
        },
        Prop::JustifySelf => match s.and_then(justify_self) {
            Some(a) => e.justify_self(a),
            None => e,
        },
        Prop::GridAutoFlow => match s.and_then(flow) {
            Some(f) => e.grid_auto_flow(f),
            None => e,
        },
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "grid_tests.rs"]
mod tests;
