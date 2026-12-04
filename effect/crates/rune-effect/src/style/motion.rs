use rune::El;

use rune_effect_js::Data;
use super::{Cx, Step, bad, flag, opt};
use crate::motion::Presence;
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    enter: Option<Presence>,
    exit: Option<Presence>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Enter | Prop::Exit => match v.as_str() {
            Some(s) => crate::motion::parse(s, prop == Prop::Exit).map(|_| ()),
            None => bad(prop, v, "a transition such as \"fade slide-up:12\""),
        },
        Prop::Layout | Prop::Raise => flag(prop, v),
        _ => return None,
    })
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32();
    let flag = v.as_bool().unwrap_or(false);
    Step::Done(match prop {
        Prop::PressScale => opt(e, num.filter(|n| *n > 0.0), |e, n| e.press_scale(n)),
        Prop::Layout if flag && !cx.env.reduced_motion => e.animate_layout(),
        Prop::Enter => {
            p.enter = v.as_str().and_then(|s| crate::motion::parse(s, false).ok());
            e
        }
        Prop::Exit => {
            p.exit = v.as_str().and_then(|s| crate::motion::parse(s, true).ok());
            e
        }
        Prop::Raise if flag => e.raise(),
        Prop::Scale => opt(e, num, |e, n| e.scale(n)),
        Prop::Rotate => opt(e, num, |e, n| e.rotate(n.to_radians())),
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(e: El, p: Pending, cx: &Cx) -> El {
    crate::motion::apply(e, p.enter, p.exit, cx.env.reduced_motion)
}
