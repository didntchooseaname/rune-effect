//! Sound clips for `RuneContent`: a whole sound (WAV, MP3, AAC, Ogg, FLAC, AIFF) decoded into
//! memory and played by Rune's `media::AudioClipPlayer`, which seeks to the frame and loops
//! without a gap.

use std::time::Duration;

use rune::{AudioClip, AudioClipPlayer, AudioOutputState, AudioTrim};
use rune_effect_js::Data;

use super::pcm::{event, num};

/// `{ bytes, extension }` decoded, or the file at `path`, on its own output: runs on a worker.
pub(super) fn open(args: &Data) -> Result<AudioClipPlayer, String> {
    let clip = match (args.get("bytes"), args.get("path").and_then(Data::as_str)) {
        (Some(Data::Bytes(b)), _) => AudioClip::decode_with_hint(b.to_vec(), args.get("extension").and_then(Data::as_str), AudioTrim::Auto),
        (_, Some(path)) => AudioClip::from_file(path),
        _ => return Err("audioClipOpen needs `bytes` or a `path`".into()),
    }
    .map_err(|e| e.to_string())?;
    let silent = args.get("silent").and_then(Data::as_bool).unwrap_or(false);
    let player = if silent { AudioClipPlayer::open_silent(clip) } else { AudioClipPlayer::open(clip) }.map_err(|e| e.to_string())?;
    control(&player, args)?;
    Ok(player)
}

pub(super) fn info(handle: u32, player: &AudioClipPlayer) -> Data {
    Data::map([
        ("handle", Data::Num(handle.into())),
        ("sampleRate", Data::Num(player.sample_rate().into())),
        ("channels", Data::Num(player.channels().into())),
        ("duration", Data::Num(player.duration().as_secs_f64())),
        ("backend", Data::str(&format!("{:?}", player.backend()).to_lowercase())),
    ])
}

/// `{ action: play | pause | stop, seconds, loop, loopStart, loopEnd, volume, muted }`, times in
/// seconds.
pub(super) fn control(player: &AudioClipPlayer, args: &Data) -> Result<(), String> {
    if let Some(on) = args.get("loop").and_then(Data::as_bool) {
        player.set_looping(on);
    }
    let rate = f64::from(player.sample_rate());
    let frame = |key: &str| num(args, key).map(|s| (s.max(0.0) * rate) as u64);
    if let (Some(start), Some(end)) = (frame("loopStart"), frame("loopEnd")) {
        player.set_loop_range(Some(start..end)).map_err(|e| e.to_string())?;
    }
    if let Some(v) = num(args, "volume") {
        player.set_volume(v as f32);
    }
    if let Some(m) = args.get("muted").and_then(Data::as_bool) {
        player.set_muted(m);
    }
    if let Some(s) = num(args, "seconds") {
        player.seek(Duration::from_secs_f64(s.max(0.0)));
    }
    match args.get("action").and_then(Data::as_str) {
        Some("play") => player.play(),
        Some("pause") => player.pause(),
        Some("stop") => player.stop(),
        None => {}
        Some(other) => return Err(format!("unknown clip action `{other}`")),
    }
    Ok(())
}

pub(super) fn status(player: &AudioClipPlayer) -> Data {
    let (state, error) = match player.state() {
        AudioOutputState::Paused => ("paused", None),
        AudioOutputState::Playing => ("playing", None),
        AudioOutputState::Draining => ("draining", None),
        AudioOutputState::Ended => ("ended", None),
        AudioOutputState::DeviceLost(why) => ("lost", Some(why)),
        _ => ("unknown", None),
    };
    let rate = f64::from(player.sample_rate().max(1));
    Data::map([
        ("state", Data::str(state)),
        ("error", error.map_or(Data::Nil, |why| Data::str(&why))),
        ("time", Data::Num(player.frame_position() as f64 / rate)),
        ("duration", Data::Num(player.duration().as_secs_f64())),
        ("loops", Data::Num(player.loop_count() as f64)),
        ("volume", Data::Num(player.volume().into())),
        ("muted", Data::Bool(player.muted())),
        ("events", Data::List(player.take_events().into_iter().map(event).collect())),
    ])
}
