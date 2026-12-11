use rune::{Anim, AnimExt, Color, Curve, Easing, Shadow, Spring};

use rune_effect_js::Data;
use super::Env;

/// The most stops Rune's gradients take.
pub(crate) const MAX_STOPS: usize = 16;

/// The longest tween a transition string takes, in seconds: past it a change would never visibly land.
const MAX_SECONDS: f32 = 60.0;

fn finite(v: &Data) -> Option<f32> {
    v.as_f32().filter(|n| n.is_finite())
}

/// `[a, b, ...]` of exactly `N` finite numbers.
pub(crate) fn nums<const N: usize>(v: &Data) -> Option<[f32; N]> {
    let Data::List(l) = v else { return None };
    if l.len() != N {
        return None;
    }
    let mut out = [0.0; N];
    for (slot, x) in out.iter_mut().zip(l) {
        *slot = finite(x)?;
    }
    Some(out)
}

/// A number for all four sides or corners, or `[a, b, c, d]`.
pub(crate) fn quad(v: &Data) -> Option<[f32; 4]> {
    finite(v).map(|n| [n; 4]).or_else(|| nums::<4>(v))
}

/// A list of finite numbers, at most `max` of them.
pub(crate) fn num_list(v: &Data, max: usize) -> Option<Vec<f32>> {
    let Data::List(l) = v else { return None };
    if l.len() > max {
        return None;
    }
    l.iter().map(finite).collect()
}

pub(crate) fn field<'a>(v: &'a Data, key: &str) -> Option<&'a Data> {
    v.get(key).filter(|x| !matches!(x, Data::Nil))
}

pub(crate) fn field_num(v: &Data, key: &str) -> Option<f32> {
    field(v, key).and_then(finite)
}

/// Whether `v` names a colour: a palette name or `#rrggbb[aa]`. Names resolve when the element
/// is built, so only their form is checked here.
pub(crate) fn is_color(v: &Data) -> bool {
    match v.as_str() {
        Some(s) if s.starts_with('#') => rune::color::hex(s).is_some(),
        Some(s) => !s.is_empty(),
        None => false,
    }
}

pub(crate) fn color(env: &Env, v: &Data) -> Option<Color> {
    v.as_str().and_then(|s| env.color(s))
}

/// Gradient stops: colours spread evenly, or `[position, colour]` pairs.
pub(crate) fn is_stops(v: &Data) -> bool {
    let Data::List(l) = v else { return false };
    (1..=MAX_STOPS).contains(&l.len())
        && l.iter().all(|s| match s {
            Data::List(pair) if pair.len() == 2 => finite(&pair[0]).is_some() && is_color(&pair[1]),
            s => is_color(s),
        })
}

pub(crate) fn stops(env: &Env, v: &Data) -> Vec<(f32, Color)> {
    let Data::List(l) = v else { return Vec::new() };
    let last = (l.len().max(2) - 1) as f32;
    l.iter()
        .enumerate()
        .filter_map(|(i, s)| match s {
            Data::List(pair) if pair.len() == 2 => Some((finite(&pair[0])?, color(env, &pair[1])?)),
            s => Some((i as f32 / last, color(env, s)?)),
        })
        .collect()
}

/// A box shadow `{ x, y, blur, spread, color, inset }`: offsets and sizes in points, `blur` as
/// CSS takes it.
pub(crate) fn is_shadow(v: &Data) -> bool {
    is_shadow_with(v, false)
}

/// As `is_shadow`; with `drop`, a shadow may also be `{ drop: true }`, cast from what the element
/// draws (CSS `filter: drop-shadow`), which takes no `spread` or `inset`.
fn is_shadow_with(v: &Data, drop: bool) -> bool {
    let Data::Map(fields) = v else { return false };
    let cast = drop && is_drop(v);
    fields.iter().all(|(k, x)| match &**k {
        "x" | "y" | "blur" => matches!(x, Data::Nil) || finite(x).is_some(),
        "spread" if !cast => matches!(x, Data::Nil) || finite(x).is_some(),
        "color" => matches!(x, Data::Nil) || is_color(x),
        "inset" if !cast => matches!(x, Data::Nil | Data::Bool(_)),
        "drop" if drop => matches!(x, Data::Nil | Data::Bool(_)),
        _ => false,
    })
}

/// One shadow or a list of them, the first on top as in CSS; `drop` lets them be drop shadows.
pub(crate) fn is_shadows(v: &Data, drop: bool) -> bool {
    match v {
        Data::List(l) => l.len() <= 8 && l.iter().all(|s| is_shadow_with(s, drop)),
        v => is_shadow_with(v, drop),
    }
}

/// Whether a shadow is cast from what the element draws rather than from its box.
pub(crate) fn is_drop(v: &Data) -> bool {
    field(v, "drop").and_then(Data::as_bool).unwrap_or(false)
}

pub(crate) fn shadow(env: &Env, v: &Data) -> Shadow {
    Shadow {
        x: field_num(v, "x").unwrap_or(0.0),
        y: field_num(v, "y").unwrap_or(0.0),
        blur: field_num(v, "blur").unwrap_or(0.0).max(0.0),
        spread: field_num(v, "spread").unwrap_or(0.0),
        color: field(v, "color").and_then(|c| color(env, c)).unwrap_or_else(|| Color::BLACK.alpha(0.25)),
        inset: field(v, "inset").and_then(Data::as_bool).unwrap_or(false),
    }
}

/// Shadows in the order Rune paints them: the last added on top.
pub(crate) fn shadows(env: &Env, v: &Data) -> Vec<Shadow> {
    match v {
        Data::List(l) => l.iter().rev().map(|s| shadow(env, s)).collect(),
        v => vec![shadow(env, v)],
    }
}

/// How a change animates: `"instant"`, seconds of a CSS `ease` tween, `"<easing>:<secs>"`
/// (`linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`) or `"spring:<secs>[:<bounce>]"`.
/// A tween may end in `:proportional` (a reversal takes the share of its duration left to
/// travel, as a CSS transition does) and any curve in `:reduced` (keeps its easing under
/// reduced motion, for an opacity fade).
pub(crate) fn anim(v: &Data) -> Result<Anim, String> {
    if let Some(n) = v.as_f32() {
        return tween(n, Easing::EASE, false);
    }
    let Some(s) = v.as_str() else { return Err(format!("a transition must be a string or seconds, got {}", v.kind())) };
    if s == "instant" {
        return Ok(Anim::INSTANT);
    }
    let mut parts = s.split(':');
    let kind = parts.next().unwrap_or_default();
    let mut args: Vec<&str> = parts.collect();
    let (mut proportional, mut reduced) = (false, false);
    let (mut rest, mut token) = (None, None);
    while let Some(&flag) = args.last() {
        match flag {
            "proportional" => proportional = true,
            "reduced" => reduced = true,
            f if f.starts_with("rest=") => rest = Some(flag_num(s, f)?),
            f if f.starts_with("done=") => token = Some(completion_token(s, f)?),
            _ => break,
        }
        args.pop();
    }
    let mut a = curve(s, kind, &args, proportional)?;
    if let Some(pos) = rest {
        a = a.rest_within(pos);
    }
    if let Some(token) = token {
        a = a.completion(token);
    }
    Ok(if reduced { a.preserve_reduced_easing() } else { a })
}

/// `rest=<points>`: how near its target a spring settles.
fn flag_num(s: &str, f: &str) -> Result<f32, String> {
    match f.split_once('=').and_then(|(_, n)| n.parse::<f32>().ok()) {
        Some(n) if n.is_finite() && n > 0.0 => Ok(n),
        _ => Err(format!("{s:?}: {f:?} must be a positive number")),
    }
}

/// `done=<token>`: the token `animcomplete` reports when the curve lands or is cut short.
fn completion_token(s: &str, f: &str) -> Result<u64, String> {
    match f.split_once('=').and_then(|(_, n)| n.parse::<u64>().ok()) {
        Some(n) if n > 0 && n < (1 << 53) => Ok(n),
        _ => Err(format!("{s:?}: {f:?} must be a whole number from 1")),
    }
}

fn tween(secs: f32, easing: Easing, proportional: bool) -> Result<Anim, String> {
    match secs {
        0.0 => Ok(Anim::INSTANT),
        s if s.is_finite() && s > 0.0 && s <= MAX_SECONDS && proportional => Ok(Curve::tween_proportional(s, easing)),
        s if s.is_finite() && s > 0.0 && s <= MAX_SECONDS => Ok(Curve::tween(s, easing).into()),
        s => Err(format!("a duration must be between 0 and {MAX_SECONDS} seconds, got {s}")),
    }
}

fn curve(s: &str, kind: &str, args: &[&str], proportional: bool) -> Result<Anim, String> {
    let num = |a: &str| a.parse::<f32>().ok().filter(|n| n.is_finite());
    let easing = match kind {
        "spring" if proportional => return Err(format!("{s:?}: only a tween can be proportional")),
        "spring" => return spring(&args.join(":")).map(Anim::from),
        "linear" => Easing::LINEAR,
        "ease" => Easing::EASE,
        "ease-in" => Easing::EASE_IN,
        "ease-out" => Easing::EASE_OUT,
        "ease-in-out" => Easing::EASE_IN_OUT,
        _ => return Err(format!("unknown transition {s:?} (instant, seconds, <easing>:<secs> or spring:<secs>[:<bounce>])")),
    };
    match args {
        [d] => tween(num(d).unwrap_or(f32::NAN), easing, proportional),
        _ => Err(format!("{s:?} must be {kind}:<secs>")),
    }
}

/// `"<secs>[:<bounce>]"`: a spring that settles in about `secs`, bouncing by `bounce` (-1 to 1).
pub(crate) fn spring(s: &str) -> Result<Spring, String> {
    let num = |a: &str| a.parse::<f32>().ok().filter(|n| n.is_finite());
    let (secs, bounce) = match s.split(':').collect::<Vec<_>>().as_slice() {
        [d] => (num(d), Some(0.0)),
        [d, b] => (num(d), num(b)),
        _ => (None, None),
    };
    match (secs, bounce) {
        (Some(d), Some(b)) if d > 0.0 && d <= MAX_SECONDS && b > -1.0 && b < 1.0 => Ok(Spring::new(d, b)),
        _ => Err(format!("a spring must be <secs>[:<bounce>] with secs above 0 and bounce between -1 and 1, got {s:?}")),
    }
}

/// UTF-16 code unit offset `i` of `s` (as JavaScript counts) as a byte offset, clamped to `s`.
pub(crate) fn utf16_to_byte(s: &str, i: usize) -> usize {
    let mut units = 0;
    for (byte, c) in s.char_indices() {
        if units >= i {
            return byte;
        }
        units += c.len_utf16();
    }
    s.len()
}

/// Byte offset `b` of `s` as a UTF-16 code unit offset.
pub(crate) fn byte_to_utf16(s: &str, b: usize) -> usize {
    s.get(..b.min(s.len())).map_or(0, |p| p.encode_utf16().count())
}

#[cfg(test)]
#[path = "values_tests.rs"]
mod tests;
