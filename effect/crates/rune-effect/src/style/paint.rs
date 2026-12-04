use rune::{Color, Cursor, El};

use rune_effect_js::Data;
use super::{Cx, Step, bad, opt};
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    border: (Option<f32>, Option<Color>),
    outline: (Option<f32>, Option<Color>),
    clip: Option<Data>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Fill | Prop::Hover | Prop::Press | Prop::Border | Prop::Outline => color(prop, v),
        Prop::Clip => match v {
            Data::Bool(_) | Data::Num(_) => Ok(()),
            _ => bad(prop, v, "a boolean or a radius"),
        },
        Prop::Cursor => match v.as_str().and_then(cursor) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a cursor name"),
        },
        _ => return None,
    })
}

pub(super) fn color(prop: Prop, v: &Data) -> Result<(), String> {
    match v {
        Data::Str(_) => Ok(()),
        _ => bad(prop, v, "a colour name or #rrggbb[aa]"),
    }
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32();
    let color = || v.as_str().and_then(|s| cx.env.color(s));
    Step::Done(match prop {
        Prop::Fill => opt(e, color(), |e, c| e.fill(c)),
        Prop::Hover => opt(e, color(), |e, c| e.hover(c)),
        Prop::Press => opt(e, color(), |e, c| e.press(c)),
        Prop::Border => {
            p.border.1 = color();
            e
        }
        Prop::BorderWidth => {
            p.border.0 = num;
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
        Prop::Opacity => opt(e, num, |e, n| e.opacity(n)),
        Prop::Clip => {
            p.clip = Some(v.clone());
            e
        }
        Prop::Cursor => opt(e, v.as_str().and_then(cursor), |e, c| e.cursor(c)),
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(mut e: El, p: &Pending, cx: &Cx) -> El {
    let separator = || cx.env.color("separator").unwrap_or(Color::TRANSPARENT);
    if p.border != (None, None) {
        e = e.border(p.border.0.unwrap_or(1.0), p.border.1.unwrap_or_else(separator));
    }
    if p.outline != (None, None) {
        e = e.outline(p.outline.0.unwrap_or(1.0), 0.0, p.outline.1.unwrap_or_else(separator));
    }
    match p.clip {
        Some(Data::Bool(true)) => e.clip_soft(0.0),
        Some(Data::Num(r)) => e.clip_rounded(r as f32),
        _ => e,
    }
}

fn cursor(s: &str) -> Option<Cursor> {
    Some(match s {
        "default" => Cursor::Default,
        "pointer" => Cursor::Pointer,
        "text" => Cursor::Text,
        "grab" => Cursor::Grab,
        "grabbing" => Cursor::Grabbing,
        "move" => Cursor::Move,
        "crosshair" => Cursor::Crosshair,
        "wait" => Cursor::Wait,
        "copy" => Cursor::Copy,
        "cell" => Cursor::Cell,
        _ => return None,
    })
}
