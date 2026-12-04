use rune::{Align, Color, El, TextStyle};

use rune_effect_js::Data;
use super::{Cx, Step, Env, bad, flag, one_of, opt};
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    color: Option<Color>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Color => super::paint::color(prop, v),
        Prop::TextAlign => one_of(prop, v, &["start", "center", "end"]),
        Prop::Weight => match v {
            Data::Num(_) => Ok(()),
            Data::Str(s) if weight(s).is_some() => Ok(()),
            _ => bad(prop, v, "regular, medium, semibold, bold or a number"),
        },
        Prop::Mono | Prop::Italic | Prop::NoWrap | Prop::Truncate | Prop::Selectable => flag(prop, v),
        _ => return None,
    })
}

pub fn weight(s: &str) -> Option<f32> {
    Some(match s {
        "regular" => 400.0,
        "medium" => 500.0,
        "semibold" => 600.0,
        "bold" => 700.0,
        _ => return None,
    })
}

pub fn text_style(props: &[(Prop, Data)], env: &Env) -> TextStyle {
    let mut t = env.text;
    for (p, v) in props {
        match (p, v) {
            (Prop::Size, Data::Num(n)) => t.size = *n as f32,
            (Prop::Weight, Data::Num(n)) => t.weight = *n as f32,
            (Prop::Weight, Data::Str(s)) => t.weight = weight(s).unwrap_or(t.weight),
            (Prop::LineHeight, Data::Num(n)) => t = t.lh(*n as f32),
            (Prop::Tracking, Data::Num(n)) => t = t.tracking(*n as f32),
            (Prop::Mono, Data::Bool(true)) => t = t.mono(),
            (Prop::Italic, Data::Bool(true)) => t = t.italic(),
            _ => {}
        }
    }
    t
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32();
    let flag = v.as_bool().unwrap_or(false);
    if prop == Prop::Color {
        p.color = v.as_str().and_then(|s| cx.env.color(s));
        return Step::Done(e);
    }
    if !cx.text {
        return Step::Pass(e);
    }
    Step::Done(match prop {
        Prop::Wrap => {
            if flag {
                e.wrap()
            } else {
                e
            }
        }
        Prop::NoWrap if flag => e.single_line(),
        Prop::Truncate if flag => e.truncate(),
        Prop::MaxLines => opt(e, num, |e, n| e.max_lines(n.max(0.0) as usize)),
        Prop::Selectable => e.selectable(flag),
        Prop::TextAlign => match v.as_str() {
            Some("center") => e.align(Align::Center),
            Some("end") => e.align(Align::End),
            _ => e.align(Align::Start),
        },
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(e: El, p: &Pending, cx: &Cx) -> El {
    if cx.text {
        e.font(text_style(cx.props, cx.env)).color(p.color.unwrap_or_else(|| cx.env.text_color()))
    } else {
        opt(e, p.color, |e, c| e.color(c))
    }
}
