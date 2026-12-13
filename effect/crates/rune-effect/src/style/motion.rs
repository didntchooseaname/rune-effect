use rune::{Anim, El, LoopSpec, Spring, Transition};

use rune_effect_js::Data;
use super::values::{self, nums};
use super::{Cx, Step, bad, flag, opt};
use crate::motion::Presence;
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    enter: Option<Presence>,
    exit: Option<Presence>,
}

/// The channels `motion` sets a curve for.
const CHANNELS: &[&str] = &["frame", "opacity", "offset", "scale", "rotate", "blur", "brightness", "matched", "rotateY"];

/// `[lead, trail]`: the springs an element's leading and trailing edges travel on.
fn lead(v: &Data) -> Option<(Spring, Spring)> {
    let Data::List(l) = v else { return None };
    let spring = |x: &Data| x.as_str().and_then(|s| values::spring(s).ok());
    match l.as_slice() {
        [a, b] => Some((spring(a)?, spring(b)?)),
        _ => None,
    }
}

/// One curve, or `[enter, exit]` (`[down, up]` for a press).
pub(super) fn pair(v: &Data) -> Result<(Anim, Anim), String> {
    match v {
        Data::List(l) if l.len() == 2 => Ok((values::anim(&l[0])?, values::anim(&l[1])?)),
        v => values::anim(v).map(|a| (a, a)),
    }
}

/// `loop`: `"spin:<secs>"` turns, `"slide:<secs>:<dx>:<dy>"` sweeps by fractions of its size,
/// `"blink:<secs>:<low>"` dips its opacity and `"pulse:<secs>:<low>:<high>"` its scale. A trailing
/// `:essential` keeps it running under reduced motion.
fn looping(s: &str) -> Result<LoopSpec, String> {
    let (spec, essential) = match s.strip_suffix(":essential") {
        Some(spec) => (spec, true),
        None => (s, false),
    };
    let mut parts = spec.split(':');
    let kind = parts.next().unwrap_or_default();
    let nums: Vec<f64> = parts.map(|p| p.trim().parse::<f64>().map_err(|_| format!("loop {s:?}: {p:?} is not a number"))).collect::<Result<_, _>>()?;
    let period = match nums.first() {
        Some(&p) if p.is_finite() && p > 0.0 && p <= 3600.0 => p,
        _ => return Err(format!("loop {s:?}: the period must be positive seconds")),
    };
    let unit = |n: f64| if (0.0..=1.0).contains(&n) { Ok(n as f32) } else { Err(format!("loop {s:?}: {n} must be between 0 and 1")) };
    let finite = |n: f64| if n.is_finite() { Ok(n as f32) } else { Err(format!("loop {s:?}: {n} is not finite")) };
    let spec = match (kind, nums.len()) {
        ("spin", 1) => LoopSpec::rotation(period),
        ("slide", 3) => LoopSpec::slide(period, [0.0, 0.0], [finite(nums[1])?, finite(nums[2])?]),
        ("blink", 2) => LoopSpec::opacity(period, 0.0, unit(nums[1])?, 1.0),
        ("pulse", 3) => LoopSpec::scale(period, 0.0, finite(nums[1])?, finite(nums[2])?),
        _ => {
            return Err(format!(
                "loop must be spin:<s>, slide:<s>:<dx>:<dy>, blink:<s>:<low> or pulse:<s>:<low>:<high>, optionally ending in :essential, got {s:?}"
            ));
        }
    };
    Ok(spec.essential(essential))
}

/// `bounce`: `true` springs scale changes on a bouncy spring, a number in `[0, 1)` is the bounce
/// of a half-second spring.
fn bounce(v: &Data) -> Option<Spring> {
    match v {
        Data::Bool(true) => Some(Spring::BOUNCY),
        Data::Num(n) if (0.0..1.0).contains(n) => Some(Spring::new(0.5, *n as f32)),
        _ => None,
    }
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Enter | Prop::Exit | Prop::ChildExit => match v.as_str() {
            Some(s) => crate::motion::parse(s, prop != Prop::Enter).map(|_| ()),
            None => bad(prop, v, "a transition such as \"fade slide-up:12\""),
        },
        Prop::HoverTransition | Prop::PressTransition => pair(v).map(|_| ()),
        Prop::ChildExitMotion | Prop::ChildExitOpacityMotion => values::anim(v).map(|_| ()),
        Prop::TransitionOpacityMotion => pair(v).map(|_| ()),
        Prop::Slant => match v.as_f32() {
            Some(n) if n.is_finite() && n.abs() < 90.0 => Ok(()),
            _ => bad(prop, v, "degrees between -90 and 90"),
        },
        Prop::Spring => match v {
            Data::Str(s) => values::spring(s).map(|_| ()),
            v => bad(prop, v, "a spring such as \"0.35:0.1\" (seconds, bounce)"),
        },
        // A boolean loops a `video` or `audio` element (`content`), a string is a motion loop.
        Prop::Loop => match v {
            Data::Bool(_) => Ok(()),
            Data::Str(s) => looping(s).map(|_| ()),
            v => bad(prop, v, "a boolean (media) or a loop such as \"spin:1\""),
        },
        Prop::Bounce => match v {
            Data::Bool(_) => Ok(()),
            v if bounce(v).is_some() => Ok(()),
            _ => bad(prop, v, "a boolean or a bounce in [0, 1)"),
        },
        Prop::Matched => match v {
            Data::Str(s) if !s.is_empty() => Ok(()),
            _ => bad(prop, v, "a non-empty id shared with the element it flies from"),
        },
        Prop::Origin | Prop::Offset => match nums::<2>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[x, y]"),
        },
        Prop::EnterDelay | Prop::ExitDelay | Prop::TimeScale | Prop::LoopTimes => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a non-negative number"),
        },
        Prop::Motion => match v {
            Data::Map(fields) => fields.iter().try_for_each(|(k, x)| match CHANNELS.contains(&&**k) {
                true if matches!(x, Data::Nil) => Ok(()),
                true => values::anim(x).map(|_| ()),
                false => Err(format!("`motion` has no channel `{k}` ({})", CHANNELS.join(", "))),
            }),
            _ => bad(prop, v, "{ frame, opacity, offset, scale, rotate, blur, brightness, matched, rotateY }"),
        },
        Prop::Lead => match lead(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[lead, trail] springs such as \"0.3:0.1\""),
        },
        Prop::Layout | Prop::Raise | Prop::MatchedCrop | Prop::Instant | Prop::MatchedInPlace | Prop::HoldLandingWidth | Prop::WidthLeads => {
            flag(prop, v)
        }
        _ => return None,
    })
}

/// Under reduced motion a curve lands at once, unless it asks to keep its easing (`:reduced`).
fn kept(a: Anim, reduced: bool) -> Anim {
    if reduced && !a.preserve_reduced_easing { Anim::INSTANT } else { a }
}

fn channel(e: El, name: &str, anim: Anim) -> El {
    match name {
        "frame" => e.frame_motion(anim),
        "opacity" => e.opacity_motion(anim),
        "offset" => e.offset_motion(anim),
        "scale" => e.scale_motion(anim),
        "rotate" => e.rotate_motion(anim),
        "blur" => e.blur_motion(anim),
        "brightness" => e.brightness_motion(anim),
        "matched" => e.matched_motion(anim),
        "rotateY" => e.rotate_y_motion(anim),
        _ => e,
    }
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32().filter(|n| n.is_finite());
    let flag = v.as_bool().unwrap_or(false);
    let reduced = cx.env.reduced_motion;
    Step::Done(match prop {
        Prop::PressScale => opt(e, num.filter(|n| *n > 0.0), |e, n| e.press_scale(n)),
        Prop::Layout if flag && !reduced => e.animate_layout(),
        Prop::Enter => {
            p.enter = v.as_str().and_then(|s| crate::motion::parse(s, false).ok());
            e
        }
        Prop::Exit => {
            p.exit = v.as_str().and_then(|s| crate::motion::parse(s, true).ok());
            e
        }
        Prop::ChildExit => match v.as_str().and_then(|s| crate::motion::parse(s, true).ok()) {
            Some(Presence::Animated { effect, .. }) if !reduced => e.child_exit(Transition { removal: effect, ..Transition::opacity() }),
            Some(_) => e.child_exit(Transition { removal: rune::Effect::IDENTITY, ..Transition::opacity() }),
            None => e,
        },
        Prop::ChildExitMotion => opt(e, values::anim(v).ok(), |e, a| e.child_exit_motion(kept(a, reduced))),
        // Rune shortens fades under reduced motion itself.
        Prop::ChildExitOpacityMotion => opt(e, values::anim(v).ok(), |e, a| e.child_exit_opacity_motion(a)),
        Prop::TransitionOpacityMotion => opt(e, pair(v).ok(), |e, (a, b)| e.transition_opacity_motion(a, b)),
        Prop::Slant => opt(e, num, |e, n| e.slant(n.to_radians())),
        Prop::Raise if flag => e.raise(),
        Prop::Scale => opt(e, num, |e, n| e.scale(n)),
        Prop::Rotate => opt(e, num, |e, n| e.rotate(n.to_radians())),
        Prop::Origin => opt(e, nums::<2>(v), |e, [x, y]| e.origin(x, y)),
        Prop::Offset => opt(e, nums::<2>(v), |e, [x, y]| e.offset(x, y)),
        Prop::HoverTransition => opt(e, pair(v).ok(), |e, (a, b)| e.hover_motion(a, b)),
        Prop::PressTransition => opt(e, pair(v).ok(), |e, (a, b)| e.press_motion(a, b)),
        Prop::Spring if !reduced => opt(e, v.as_str().and_then(|s| values::spring(s).ok()), |e, s| e.motion(s)),
        Prop::Bounce if !reduced => opt(e, bounce(v), |e, s| e.scale_motion(s)),
        // Reduced motion leaves a loop out, unless it says work is going on (`:essential`).
        Prop::Loop => match v.as_str().and_then(|s| looping(s).ok()) {
            Some(l) if l.essential || !reduced => e.looping(l),
            _ => e,
        },
        Prop::LoopTimes => opt(e, num, |e, n| e.loop_times(n as u32)),
        Prop::Matched => opt(e, v.as_str().filter(|s| !s.is_empty()), |e, s| e.matched(s)),
        Prop::MatchedCrop if flag => e.matched_crop(),
        Prop::MatchedInPlace if flag => e.matched_in_place(),
        Prop::HoldLandingWidth if flag => e.hold_landing_width(),
        Prop::WidthLeads if flag && !reduced => e.width_leads(),
        Prop::Lead if !reduced => opt(e, lead(v), |e, (a, b)| e.lead(a, b)),
        Prop::EnterDelay => opt(e, num, |e, n| e.enter_delay(n)),
        Prop::ExitDelay => opt(e, num, |e, n| e.exit_delay(n)),
        Prop::Instant if flag => e.instant_changes(),
        Prop::TimeScale => opt(e, num, |e, n| e.time_scale(n)),
        Prop::Motion => match v {
            Data::Map(fields) => fields.iter().fold(e, |e, (k, x)| match values::anim(x) {
                Ok(a) => channel(e, k, kept(a, reduced)),
                Err(_) => e,
            }),
            _ => e,
        },
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(e: El, p: Pending, cx: &Cx) -> El {
    crate::motion::apply(e, p.enter, p.exit, cx.env.reduced_motion)
}

#[cfg(test)]
#[path = "motion_tests.rs"]
mod tests;
