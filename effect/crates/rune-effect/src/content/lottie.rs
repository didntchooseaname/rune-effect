//! `lottie`: a Lottie (`.json`) or dotLottie (`.lottie`) animation, loaded off the UI thread by
//! Rune's `LottieCache` and played on its retained vector scenes. `playing`, `loop`, `rate`,
//! `fps`, `marker`, `progress` and `time` steer it; it reports `load` once parsed (or `error`),
//! and `ended` when a play that doesn't loop finishes. Frames repaint without a rebuild.

use rune::{El, Lottie, LottieCache, LottieControl, LottieStatus, Tx, VectorFit, el};
use rune_effect_js::Data;

use super::props::{num, str};
use super::{Build, Content, Entry};
use crate::protocol::{Event, Prop};
use crate::tree::{Node, NodeId};

pub(crate) struct LottieEntry {
    src: Data,
    lottie: Lottie,
    control: Option<LottieControl>,
    reported: bool,
    /// The props last applied to the control.
    applied: Option<Steer>,
}

/// What the props ask of the player.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Steer {
    pub(crate) playing: bool,
    pub(crate) looping: bool,
    pub(crate) speed: f32,
    pub(crate) fps: Option<f32>,
    pub(crate) marker: Option<String>,
    pub(crate) progress: Option<f32>,
    pub(crate) time: Option<f64>,
}

pub(crate) fn steer_of(n: &Node) -> Steer {
    let on = |p: Prop| n.prop(p).and_then(Data::as_bool).unwrap_or(true);
    Steer {
        playing: on(Prop::Playing),
        looping: on(Prop::Loop),
        speed: num(n, Prop::Rate).unwrap_or(1.0),
        fps: num(n, Prop::Fps).filter(|f| *f > 0.0),
        marker: str(n, Prop::Marker).filter(|m| !m.is_empty()).map(str::to_owned),
        progress: num(n, Prop::Progress).map(|p| p.clamp(0.0, 1.0)),
        time: n.prop(Prop::Time).and_then(|t| match t {
            Data::Num(t) if t.is_finite() => Some(t.max(0.0)),
            _ => None,
        }),
    }
}

/// Applies what changed since `before` (everything without it): a seek only when its value moved,
/// so a rebuild doesn't pull a playing animation back.
fn apply(control: &LottieControl, before: Option<&Steer>, want: &Steer) {
    let changed = |differs: Option<bool>| differs.unwrap_or(true);
    if changed(before.map(|b| b.looping != want.looping)) {
        control.set_looping(want.looping);
    }
    if changed(before.map(|b| b.speed != want.speed)) {
        control.set_speed(want.speed);
    }
    if changed(before.map(|b| b.fps != want.fps)) {
        match want.fps {
            Some(fps) => control.set_fps(fps),
            None => control.set_rate(rune::AnimRate::DISPLAY_RATE),
        }
    }
    if changed(before.map(|b| b.marker != want.marker)) {
        match &want.marker {
            Some(name) => {
                control.play_marker(name);
            }
            None => control.clear_segment(),
        }
    }
    if let Some(p) = want.progress
        && changed(before.map(|b| b.progress != want.progress))
    {
        control.seek_progress(p);
    }
    if let Some(t) = want.time
        && changed(before.map(|b| b.time != want.time))
    {
        control.seek_secs(t);
    }
    if changed(before.map(|b| b.playing != want.playing)) {
        if want.playing {
            control.play();
        } else {
            control.pause();
        }
    }
}

fn load(cache: &LottieCache, src: &Data) -> Option<Lottie> {
    match src {
        Data::Bytes(b) => Some(cache.load(b.clone())),
        Data::Str(s) if s.starts_with("https://") || s.starts_with("http://") => Some(cache.url(s)),
        Data::Str(s) if !s.is_empty() => Some(cache.file(s.strip_prefix("file://").unwrap_or(s))),
        _ => None,
    }
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let src = n.prop(Prop::Src).cloned().unwrap_or_default();
    let fresh = !matches!(content.entries.get(&id), Some(Entry::Lottie(l)) if l.src == src);
    if fresh {
        let waker = content.waker.clone();
        let cache = content.lottie.get_or_insert_with(|| match waker {
            Some(w) => LottieCache::new(w),
            None => LottieCache::new(std::sync::Arc::new(|| {})),
        });
        match load(cache, &src) {
            Some(lottie) => {
                content.entries.insert(id, Entry::Lottie(Box::new(LottieEntry { src, lottie, control: None, reported: false, applied: None })));
            }
            None => {
                content.entries.remove(&id);
            }
        }
        return;
    }
    let Some(Entry::Lottie(l)) = content.entries.get_mut(&id) else { return };
    if let Some(control) = &l.control {
        let want = steer_of(n);
        apply(control, l.applied.as_ref(), &want);
        l.applied = Some(want);
    }
}

fn loaded(l: &Lottie) -> Data {
    let Some(a) = l.animation() else { return Data::Nil };
    let [w, h] = a.size();
    let markers = a.markers().iter().map(|m| Data::str(&m.name)).collect();
    Data::map([
        ("status", Data::str("loaded")),
        ("width", Data::Num(w.into())),
        ("height", Data::Num(h.into())),
        ("duration", Data::Num(a.duration_secs())),
        ("frames", Data::Num(a.frame_count())),
        ("frameRate", Data::Num(a.frame_rate())),
        ("markers", Data::List(markers)),
        ("name", a.name().map_or(Data::Nil, Data::str)),
    ])
}

/// Settles loads, steps every playing animation to `now`, and asks to wake when one needs its
/// next frame. Answers the events to send and the nodes to draw again (a control is new).
pub(crate) fn poll(content: &mut Content, tree: &crate::tree::Tree, now: f64, reduced_motion: bool, tx: &mut Tx) -> (Vec<(NodeId, Event, Data)>, Vec<NodeId>) {
    let (mut out, mut stale) = (Vec::new(), Vec::new());
    for (&id, entry) in &mut content.entries {
        let Entry::Lottie(l) = entry else { continue };
        if !l.reported && l.lottie.is_ready() {
            l.reported = true;
            match l.lottie.status() {
                LottieStatus::Ready(_) => {
                    let control = l.lottie.control();
                    if let (Some(c), Some(n)) = (&control, tree.get(id)) {
                        let want = steer_of(n);
                        apply(c, None, &want);
                        l.applied = Some(want);
                    }
                    l.control = control;
                    stale.push(id);
                    out.push((id, Event::Load, loaded(&l.lottie)));
                }
                LottieStatus::Error(e) => out.push((id, Event::Error, Data::map([("message", Data::str(&e.to_string()))]))),
                LottieStatus::Pending => l.reported = false,
            }
        }
        let Some(control) = &l.control else { continue };
        let step = control.step(now, reduced_motion, true);
        if step.completed {
            out.push((id, Event::Ended, Data::map([])));
        }
        if let Some(at) = step.next_wake_at {
            tx.wake_at(at);
        }
    }
    out.sort_by_key(|(id, ..)| *id);
    (out, stale)
}

pub(crate) fn build<S>(b: &Build<S>) -> El {
    let Some(Entry::Lottie(l)) = b.ui.content.entries.get(&b.id) else { return el() };
    let Some(control) = &l.control else { return el() };
    let fit = match str(b.n, Prop::Fit) {
        Some("cover") => VectorFit::Cover,
        Some("fill") => VectorFit::Stretch,
        _ => VectorFit::Contain,
    };
    rune::lottie_fit(control, fit)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "lottie_tests.rs"]
mod tests;
