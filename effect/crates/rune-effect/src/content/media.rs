//! `video` and `audio`: Rune's `Player` (a path, a URL or bytes in memory), controlled by
//! `playing`, `loop`, `muted`, `volume` and `rate`, seeked through `RuneContent.seek`, reporting
//! `load`, `timeupdate`, `ended` and `error`.

use std::time::Duration;

use rune::machine::Effects;
use rune::{El, MediaStream, Player, PlayerState, SurfaceFit, Tx, el};
use rune_effect_js::Data;

use super::props::{flag, num, str};
use super::{Build, Content, Entry};
use crate::HostState;
use crate::js::Completer;
use crate::protocol::{Event, Prop, Tag};
use crate::tree::{Node, NodeId};

/// How often a playing element reports its time, as a browser's `timeupdate` does.
const TICK: f64 = 0.25;

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Playback {
    Empty,
    Loading { autoplay: bool },
    /// Loaded and still; `reported` is the time the app last heard.
    Paused { reported: f64 },
    Playing { reported: f64 },
    Ended,
    Failed(String),
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Input {
    /// A new source started loading; `play` is the `playing` prop.
    Source { play: bool },
    Loaded { width: u32, height: u32, duration: f64 },
    /// The `playing` prop.
    Want(bool),
    /// A poll while playing.
    Tick { time: f64, duration: f64 },
    Seeked { time: f64, duration: f64 },
    Finished { duration: f64 },
    Failed(String),
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Effect {
    Play,
    Pause,
    Load { width: u32, height: u32, duration: f64 },
    Time { time: f64, duration: f64 },
    Ended,
    Error(String),
}

pub(crate) fn step(state: &mut Playback, input: Input) -> Effects<Effect> {
    use Playback as P;
    match (&*state, input) {
        (_, Input::Source { play }) => {
            *state = P::Loading { autoplay: play };
            Effects::none()
        }
        (P::Failed(_), _) => Effects::none(),
        (_, Input::Failed(message)) => {
            *state = P::Failed(message.clone());
            Effects::one(Effect::Error(message))
        }
        (P::Loading { autoplay }, Input::Loaded { width, height, duration }) => {
            let load = Effect::Load { width, height, duration };
            if *autoplay {
                *state = P::Playing { reported: 0.0 };
                Effects::two(load, Effect::Play)
            } else {
                *state = P::Paused { reported: 0.0 };
                Effects::one(load)
            }
        }
        (P::Loading { .. }, Input::Want(play)) => {
            *state = P::Loading { autoplay: play };
            Effects::none()
        }
        (P::Paused { reported }, Input::Want(true)) => {
            *state = P::Playing { reported: *reported };
            Effects::one(Effect::Play)
        }
        (P::Ended, Input::Want(true)) => {
            *state = P::Playing { reported: 0.0 };
            Effects::one(Effect::Play)
        }
        (P::Playing { reported }, Input::Want(false)) => {
            *state = P::Paused { reported: *reported };
            Effects::one(Effect::Pause)
        }
        (P::Playing { reported }, Input::Tick { time, duration }) if (time - reported).abs() >= TICK => {
            *state = P::Playing { reported: time };
            Effects::one(Effect::Time { time, duration })
        }
        (P::Playing { .. }, Input::Seeked { time, duration }) => {
            *state = P::Playing { reported: time };
            Effects::one(Effect::Time { time, duration })
        }
        (P::Paused { .. } | P::Ended, Input::Seeked { time, duration }) => {
            *state = P::Paused { reported: time };
            Effects::one(Effect::Time { time, duration })
        }
        (P::Playing { .. }, Input::Finished { duration }) => {
            *state = P::Ended;
            Effects::two(Effect::Time { time: duration, duration }, Effect::Ended)
        }
        _ => Effects::none(),
    }
}

pub(crate) struct MediaEntry {
    player: Option<Player>,
    src: Option<Data>,
    playback: Playback,
    /// Effects to tell the app on the next poll.
    pending: Vec<Effect>,
}

fn apply(player: &Player, effects: Effects<Effect>, pending: &mut Vec<Effect>) {
    for e in effects {
        match e {
            Effect::Play => player.play(),
            Effect::Pause => player.pause(),
            other => pending.push(other),
        }
    }
}

pub(crate) fn sync(content: &mut Content, id: NodeId, n: &Node, tag: Tag) {
    let waker = content.waker.clone();
    let entry = content.entries.entry(id).or_insert_with(|| {
        Entry::Media(MediaEntry { player: None, src: None, playback: Playback::Empty, pending: Vec::new() })
    });
    let Entry::Media(m) = entry else { return };
    let play = flag(n, Prop::Playing);
    let src = n.prop(Prop::Src).cloned();
    if src != m.src {
        let audio = tag == Tag::Audio;
        m.player = match &src {
            Some(Data::Str(s)) => Some(if audio { Player::audio(&**s) } else { Player::new((&**s).into()) }),
            Some(Data::Bytes(b)) => {
                let (mime, ext) = container(b, audio);
                let stream = MediaStream::from_bytes(b.clone(), mime, ext);
                Some(if audio { Player::audio_stream(stream) } else { Player::stream(stream) })
            }
            _ => None,
        };
        if let (Some(p), Some(w)) = (&m.player, waker) {
            p.set_waker(w);
        }
        m.playback = Playback::Empty;
        if m.player.is_some() {
            let _ = step(&mut m.playback, Input::Source { play });
        }
        m.src = src;
    }
    let Some(player) = &m.player else { return };
    player.set_looping(flag(n, Prop::Loop));
    player.set_muted(flag(n, Prop::Muted));
    player.set_volume(num(n, Prop::Volume).unwrap_or(1.0));
    if let Some(rate) = num(n, Prop::Rate).filter(|r| *r > 0.0) {
        player.set_rate(rate);
    }
    apply(player, step(&mut m.playback, Input::Want(play)), &mut m.pending);
}

/// The MIME type and extension of media bytes, from their container's signature; the platform's
/// decoder picks its demuxer by them.
pub(crate) fn container(b: &[u8], audio: bool) -> (&'static str, &'static str) {
    let at = |i: usize, sig: &[u8]| b.get(i..i + sig.len()) == Some(sig);
    if at(4, b"ftyp") {
        return if at(8, b"qt  ") {
            ("video/quicktime", "mov")
        } else if at(8, b"M4A ") || at(8, b"M4B ") || audio {
            ("audio/mp4", "m4a")
        } else {
            ("video/mp4", "mp4")
        };
    }
    if at(0, &[0x1a, 0x45, 0xdf, 0xa3]) {
        return if audio { ("audio/webm", "webm") } else { ("video/webm", "webm") };
    }
    if at(0, b"RIFF") && at(8, b"WAVE") {
        return ("audio/wav", "wav");
    }
    if at(0, b"RIFF") && at(8, b"AVI ") {
        return ("video/x-msvideo", "avi");
    }
    if at(0, b"FORM") && (at(8, b"AIFF") || at(8, b"AIFC")) {
        return ("audio/aiff", "aiff");
    }
    if at(0, b"OggS") {
        return ("audio/ogg", "ogg");
    }
    if at(0, b"fLaC") {
        return ("audio/flac", "flac");
    }
    if at(0, b"ID3") || matches!(b, [0xff, x, ..] if x & 0xe0 == 0xe0 && x & 0x06 != 0) {
        return ("audio/mpeg", "mp3");
    }
    if matches!(b, [0xff, x, ..] if x & 0xf6 == 0xf0) {
        return ("audio/aac", "aac");
    }
    if audio { ("audio/mpeg", "mp3") } else { ("video/mp4", "mp4") }
}

fn observe(player: &Player, playback: &Playback) -> Option<Input> {
    let duration = player.duration().unwrap_or(0.0);
    match (player.state(), playback) {
        (PlayerState::Failed(message), _) => Some(Input::Failed(message)),
        (PlayerState::Ready | PlayerState::Playing, Playback::Loading { .. }) => {
            let (width, height) = player.natural_size().unwrap_or((0, 0));
            Some(Input::Loaded { width, height, duration })
        }
        (PlayerState::Ended, Playback::Playing { .. }) => Some(Input::Finished { duration }),
        (_, Playback::Playing { .. }) => Some(Input::Tick { time: player.time(), duration }),
        _ => None,
    }
}

fn payload(e: Effect) -> (Event, Data) {
    match e {
        Effect::Load { width, height, duration } => (
            Event::Load,
            Data::map([
                ("status", Data::str("loaded")),
                ("width", Data::Num(width.into())),
                ("height", Data::Num(height.into())),
                ("duration", Data::Num(duration)),
            ]),
        ),
        Effect::Time { time, duration } => (Event::TimeUpdate, Data::map([("time", Data::Num(time)), ("duration", Data::Num(duration))])),
        Effect::Ended => (Event::Ended, Data::map([])),
        Effect::Error(message) => (Event::Error, Data::map([("message", Data::str(&message))])),
        Effect::Play | Effect::Pause => (Event::Load, Data::Nil),
    }
}

/// Steps every player with what it does now; the events to send. Asks for another poll while
/// one plays.
pub(crate) fn poll(content: &mut Content, tx: &mut Tx) -> Vec<(NodeId, Event, Data)> {
    let mut out = Vec::new();
    let mut playing = false;
    for (&id, entry) in &mut content.entries {
        let Entry::Media(m) = entry else { continue };
        if let Some(player) = &m.player
            && let Some(input) = observe(player, &m.playback)
        {
            apply(player, step(&mut m.playback, input), &mut m.pending);
        }
        playing |= matches!(m.playback, Playback::Playing { .. });
        out.extend(m.pending.drain(..).map(|e| {
            let (event, data) = payload(e);
            (id, event, data)
        }));
    }
    if playing {
        tx.wake_after(Duration::from_secs_f64(TICK));
    }
    out.sort_by_key(|(id, ..)| *id);
    out
}

/// `RuneContent.seek`: `{ seconds }`.
pub(crate) fn seek(content: &mut Content, id: NodeId, args: &Data) -> Result<Data, String> {
    let Some(Entry::Media(m)) = content.entries.get_mut(&id) else { return Err("seek needs a video or audio element".into()) };
    let Some(player) = &m.player else { return Err("the element has no source".into()) };
    let time = args.get("seconds").and_then(Data::as_f32).ok_or("seek needs `seconds`")? as f64;
    player.seek(time.max(0.0));
    let duration = player.duration().unwrap_or(0.0);
    apply(player, step(&mut m.playback, Input::Seeked { time, duration }), &mut m.pending);
    if let Some(w) = &content.waker {
        w();
    }
    Ok(Data::Nil)
}

/// `RuneContent.pictureInPicture`: `{ on }` floats the video in the system's own window (macOS,
/// the web), answering whether it can.
pub(crate) fn picture_in_picture(content: &Content, id: NodeId, args: &Data) -> Result<Data, String> {
    let Some(Entry::Media(MediaEntry { player: Some(player), .. })) = content.entries.get(&id) else {
        return Err("picture in picture needs a video element with a source".into());
    };
    if args.get("on").and_then(Data::as_bool).unwrap_or(true) {
        if !player.can_enter_picture_in_picture() {
            return Ok(Data::Bool(false));
        }
        player.request_picture_in_picture();
    } else {
        player.exit_picture_in_picture();
    }
    Ok(Data::Bool(true))
}

/// `RuneContent.probeMedia`: `{ src }`'s duration, size, frame time and sound, read from the
/// container without playing it (macOS, Windows).
pub(crate) fn probe(args: &Data, done: Completer) {
    let src = args.get("src").and_then(Data::as_str).map(str::to_owned);
    super::calls::blocking(done, move || {
        let info = rune::probe_media(src.ok_or("probeMedia needs a `src`")?)?;
        let size = info.natural_size;
        Ok(Data::map([
            ("duration", info.duration.map_or(Data::Nil, Data::Num)),
            ("frameDuration", info.frame_duration.map_or(Data::Nil, Data::Num)),
            ("width", size.map_or(Data::Nil, |(w, _)| Data::Num(w.into()))),
            ("height", size.map_or(Data::Nil, |(_, h)| Data::Num(h.into()))),
            ("sound", Data::Bool(info.has_sound)),
            ("wideGamut", Data::Bool(info.gamut == rune::ColorGamut::DisplayP3)),
        ]))
    });
}

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let Some(Entry::Media(MediaEntry { player: Some(player), .. })) = b.ui.content.entries.get(&b.id) else { return el() };
    if b.n.tag() == Some(Tag::Audio) {
        return el();
    }
    let fit = match str(b.n, Prop::Fit) {
        Some("cover") => SurfaceFit::Fill,
        Some("fill") => SurfaceFit::Stretch,
        _ => SurfaceFit::Fit,
    };
    el().video(player, fit)
}

#[cfg(test)]
#[path = "media_tests.rs"]
mod tests;
