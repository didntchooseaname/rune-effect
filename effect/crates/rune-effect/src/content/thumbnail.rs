//! `thumbnail`: a still frame of a video at `time` seconds, decoded off the UI thread
//! (Rune's `media::Thumbnails`). It reports `load` once the frame is in, or `error`.

use rune::{El, SurfaceFit, ThumbnailPrecision, Thumbnails, el};
use rune_effect_js::Data;

use super::props::str;
use super::{Build, Content, Entry};
use crate::protocol::{Event, Prop};
use crate::tree::{Node, NodeId};

/// The longest side a frame decodes at, in pixels, unless `maxSize` says.
const MAX_SIZE: u32 = 320;

/// The largest `maxSize`, as Rune's media layer caps it.
const MAX_SIDE: u32 = 8192;

#[derive(Clone, PartialEq)]
struct Want {
    src: String,
    time: u64,
    max: u32,
    keyframe: bool,
}

pub(crate) struct ThumbEntry {
    want: Want,
    strip: Thumbnails,
    reported: bool,
}

fn want(n: &Node) -> Option<Want> {
    let src = str(n, Prop::Src).filter(|s| !s.is_empty())?.to_owned();
    let time = match n.prop(Prop::Time) {
        Some(Data::Num(t)) if t.is_finite() && *t >= 0.0 => *t,
        _ => 0.0,
    };
    let max = match n.prop(Prop::MaxSize) {
        Some(Data::Num(m)) if m.is_finite() && *m >= 1.0 => (*m as u32).min(MAX_SIDE),
        _ => MAX_SIZE,
    };
    Some(Want { src, time: time.to_bits(), max, keyframe: str(n, Prop::Precision) == Some("keyframe") })
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node) {
    let Some(want) = want(n) else {
        content.entries.remove(&id);
        return;
    };
    if matches!(content.entries.get(&id), Some(Entry::Thumb(t)) if t.want == want) {
        return;
    }
    let precision = if want.keyframe { ThumbnailPrecision::NearestKeyframe } else { ThumbnailPrecision::Exact };
    let mut request = Thumbnails::request(want.src.as_str()).at(f64::from_bits(want.time)).max_size(want.max).precision(precision);
    if let Some(w) = &content.waker {
        request = request.waker(w.clone());
    }
    content.entries.insert(id, Entry::Thumb(ThumbEntry { want, strip: request.start(), reported: false }));
}

pub(crate) fn build<S>(b: &Build<S>) -> El {
    let e = el();
    let Some(Entry::Thumb(t)) = b.ui.content.entries.get(&b.id) else { return e };
    let Some(frame) = t.strip.frame(0) else { return e };
    match str(b.n, Prop::Fit) {
        Some("cover") => e.pixels_fit(frame.pixels(), SurfaceFit::Fill),
        Some("fill") => e.pixels(frame.pixels()),
        _ => e.pixels_fit(frame.pixels(), SurfaceFit::Fit),
    }
}

/// `load` or `error` for the frames that settled since the last poll.
pub(crate) fn poll(content: &mut Content) -> Vec<(NodeId, Event, Data)> {
    let mut out = Vec::new();
    for (&id, entry) in content.entries.iter_mut() {
        let Entry::Thumb(t) = entry else { continue };
        if t.reported || !t.strip.is_done() {
            continue;
        }
        t.reported = true;
        let Some(frame) = t.strip.frame(0) else { continue };
        out.push(match frame.error() {
            Some(message) => (id, Event::Error, Data::map([("message", Data::str(message))])),
            None => {
                let (w, h) = frame.size().unwrap_or((0, 0));
                let time = frame.actual_time().unwrap_or_else(|| frame.requested_time());
                let payload =
                    [("status", Data::str("loaded")), ("width", Data::Num(w.into())), ("height", Data::Num(h.into())), ("time", Data::Num(time))];
                (id, Event::Load, Data::map(payload))
            }
        });
    }
    out.sort_by_key(|(id, _, _)| *id);
    out
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "thumbnail_tests.rs"]
mod tests;
