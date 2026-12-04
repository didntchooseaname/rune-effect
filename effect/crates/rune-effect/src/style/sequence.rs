use rune::{Beat, Easing, El, Sequence, ShadowBeat, ShadowSequence};

use rune_effect_js::Data;
use super::values::{field, nums};
use super::{Step, opt};
use crate::protocol::Prop;

/// The most beats a track takes.
const MAX_BEATS: usize = 64;

/// The longest a track runs or waits, in seconds.
const MAX_SECONDS: f64 = 3600.0;

#[derive(Clone, Copy)]
enum Mode {
    Hold,
    Release,
    Repeat,
}

/// A CSS easing name or a cubic Bézier `[x1, y1, x2, y2]`; `ease-in-out` when left out.
fn easing(v: Option<&Data>) -> Result<Easing, String> {
    let Some(v) = v else { return Ok(Easing::EASE_IN_OUT) };
    if let Some(s) = v.as_str() {
        return Ok(match s {
            "linear" => Easing::LINEAR,
            "ease" => Easing::EASE,
            "ease-in" => Easing::EASE_IN,
            "ease-out" => Easing::EASE_OUT,
            "ease-in-out" => Easing::EASE_IN_OUT,
            other => return Err(format!("unknown easing {other:?}")),
        });
    }
    match nums::<4>(v) {
        Some([x1, y1, x2, y2]) if (0.0..=1.0).contains(&x1) && (0.0..=1.0).contains(&x2) => Ok(Easing::cubic(x1, y1, x2, y2)),
        _ => Err("an easing must be a CSS name or [x1, y1, x2, y2] with x1 and x2 from 0 to 1".into()),
    }
}

fn number(b: &Data, key: &str, default: f32) -> Result<f32, String> {
    match field(b, key) {
        None => Ok(default),
        Some(x) => x.as_f32().filter(|n| n.is_finite()).ok_or_else(|| format!("a beat's `{key}` must be a finite number")),
    }
}

/// The beats of `v.beats`: 2 to 64, the first at 0 and each later than the one before.
fn track<T>(v: &Data, pose: fn(&Data, f64, Easing) -> Result<T, String>) -> Result<Vec<T>, String> {
    let Some(Data::List(l)) = field(v, "beats") else { return Err("a track needs `beats`".into()) };
    if !(2..=MAX_BEATS).contains(&l.len()) {
        return Err(format!("a track takes 2 to {MAX_BEATS} beats"));
    }
    let mut last = 0.0;
    let mut out = Vec::with_capacity(l.len());
    for (i, b) in l.iter().enumerate() {
        let at = match field(b, "at") {
            Some(Data::Num(n)) if n.is_finite() && *n <= MAX_SECONDS => *n,
            _ => return Err("each beat needs `at`, in seconds".into()),
        };
        if (i == 0 && at != 0.0) || (i > 0 && at <= last) {
            return Err("beat times start at 0 and rise".into());
        }
        last = at;
        out.push(pose(b, at, easing(field(b, "easing"))?)?);
    }
    Ok(out)
}

fn beat(b: &Data, at: f64, easing: Easing) -> Result<Beat, String> {
    let scale = number(b, "scale", 1.0)?;
    if scale < 0.0 {
        return Err("a beat's `scale` can't be negative".into());
    }
    let [x, y] = match field(b, "translate") {
        None => [0.0, 0.0],
        Some(t) => nums::<2>(t).ok_or("a beat's `translate` must be [x, y]")?,
    };
    let rotate = number(b, "rotate", 0.0)?.to_radians();
    Ok(Beat::new(at).opacity(number(b, "opacity", 1.0)?).scale(scale).translate(x, y).rotate(rotate).easing(easing))
}

fn shadow_beat(b: &Data, at: f64, easing: Easing) -> Result<ShadowBeat, String> {
    let (blur, alpha) = (number(b, "blur", 0.0)?, number(b, "alpha", 1.0)?);
    if blur < 0.0 || alpha < 0.0 {
        return Err("a beat's `blur` and `alpha` can't be negative".into());
    }
    let beat = ShadowBeat::new(at).offset(number(b, "x", 0.0)?, number(b, "y", 0.0)?).spread(number(b, "spread", 0.0)?);
    Ok(beat.blur(blur).alpha(alpha).easing(easing))
}

/// `delay` seconds, `mode` and `fps`.
fn options(v: &Data) -> Result<(f64, Mode, Option<f32>), String> {
    let delay = match field(v, "delay") {
        None => 0.0,
        Some(Data::Num(n)) if n.is_finite() && (0.0..=MAX_SECONDS).contains(n) => *n,
        _ => return Err("`delay` must be seconds from 0".into()),
    };
    let mode = match field(v, "mode").map(Data::as_str) {
        None | Some(Some("hold")) => Mode::Hold,
        Some(Some("release")) => Mode::Release,
        Some(Some("repeat")) => Mode::Repeat,
        _ => return Err("`mode` must be hold, release or repeat".into()),
    };
    let fps = match field(v, "fps") {
        None => None,
        Some(x) => Some(x.as_f32().filter(|n| n.is_finite()).ok_or("`fps` must be a number")?),
    };
    Ok((delay, mode, fps))
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let checked = match prop {
        Prop::Sequence => track(v, beat).and_then(|_| options(v)),
        Prop::ShadowSequence => track(v, shadow_beat).and_then(|_| options(v)),
        _ => return None,
    };
    Some(checked.map(|_| ()).map_err(|e| format!("`{}`: {e}", prop.name())))
}

fn sequence(v: &Data) -> Option<Sequence> {
    let (delay, mode, fps) = options(v).ok()?;
    let s = Sequence::new(crate::intern::beats(track(v, beat).ok()?)?).delay(delay);
    let s = match mode {
        Mode::Hold => s,
        Mode::Release => s.release(),
        Mode::Repeat => s.repeating(),
    };
    Some(fps.map_or(s, |f| s.fps(f)))
}

fn shadow_sequence(v: &Data) -> Option<ShadowSequence> {
    let (delay, mode, fps) = options(v).ok()?;
    let s = ShadowSequence::new(crate::intern::shadow_beats(track(v, shadow_beat).ok()?)?).delay(delay);
    let s = match mode {
        Mode::Hold => s,
        Mode::Release => s.release(),
        Mode::Repeat => s.repeating(),
    };
    Some(fps.map_or(s, |f| s.fps(f)))
}

pub(super) fn apply(e: El, prop: Prop, v: &Data) -> Step {
    Step::Done(match prop {
        Prop::Sequence => opt(e, sequence(v), |e, s| e.sequence(s)),
        Prop::ShadowSequence => opt(e, shadow_sequence(v), |e, s| e.shadow_sequence(s)),
        _ => return Step::Pass(e),
    })
}

#[cfg(test)]
#[path = "sequence_tests.rs"]
mod tests;
