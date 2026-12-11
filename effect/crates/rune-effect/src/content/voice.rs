//! Echo-cancelled two-way audio (rune-media's `Voice`, on macOS and iOS) behind an audio stream
//! handle: `audioPush` feeds its speaker, `audioRead` takes what the microphone heard without the
//! speaker's sound, `audioControl` starts, stops and mutes it. A `silent` session runs anywhere
//! on stand-in devices that hear and play nothing.

use rune_effect_js::Data;
use rune_media::{FakeVoice, Voice, VoiceEvent, VoiceMic, VoicePushError, VoiceSpeaker, VoiceSpec, VoiceState};

use super::pcm::{MAX_READ, buffer, num};

pub(crate) struct VoiceSlot {
    voice: Voice,
    mic: VoiceMic,
    speaker: VoiceSpeaker,
    /// A silent session's devices, kept as long as it is open.
    _fake: Option<FakeVoice>,
}

pub(crate) fn spec(args: &Data) -> VoiceSpec {
    let rate = num(args, "sampleRate").unwrap_or(48_000.0) as u32;
    let channels = num(args, "channels").unwrap_or(1.0) as u16;
    let mut spec = VoiceSpec::new(rate, channels);
    if let Some(on) = args.get("echoCancellation").and_then(Data::as_bool) {
        spec = spec.echo_cancellation(on);
    }
    if let Some(m) = args.get("muted").and_then(Data::as_bool) {
        spec = spec.muted(m);
    }
    if let Some(d) = buffer(args) {
        spec = spec.mic_buffer(d).speaker_buffer(d);
    }
    spec
}

/// Opens the session and starts it; answers its rate and channels with it.
pub(crate) fn open(spec: VoiceSpec, silent: bool) -> Result<(u32, u16, VoiceSlot), String> {
    let fake = silent.then(FakeVoice::new);
    let opened = match &fake {
        Some(f) => Voice::open_fake(spec, f),
        None => Voice::open(spec),
    };
    let (voice, mic, speaker) = opened.map_err(|e| e.to_string())?;
    voice.start();
    Ok((voice.sample_rate(), voice.channels(), VoiceSlot { voice, mic, speaker, _fake: fake }))
}

pub(crate) fn act(slot: &mut VoiceSlot, op: &str, args: &Data) -> Result<Data, String> {
    match op {
        "audioPush" => push(slot, args),
        "audioRead" => Ok(read(slot, args)),
        "audioControl" => {
            control(slot, args)?;
            Ok(status(slot))
        }
        "audioStatus" => Ok(status(slot)),
        op => Err(format!("`{op}` doesn't apply to a voice session")),
    }
}

/// Stops the session before it is dropped, which waits on the system's audio service.
pub(crate) fn close(slot: VoiceSlot) {
    slot.voice.stop();
    drop(slot);
}

fn frame_bytes(slot: &VoiceSlot) -> usize {
    usize::from(slot.voice.channels()) * 4
}

/// Little-endian `f32` samples (a `Float32Array`'s bytes), whole frames, for the speaker.
fn push(slot: &mut VoiceSlot, args: &Data) -> Result<Data, String> {
    let Some(Data::Bytes(bytes)) = args.get("bytes") else { return Err("audioPush needs `bytes`".into()) };
    if !bytes.len().is_multiple_of(frame_bytes(slot)) {
        return Err("the bytes must be whole frames of f32 samples".into());
    }
    let samples: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect();
    let frames = match slot.speaker.push(&samples) {
        Ok(n) => n,
        Err(VoicePushError::Full) => 0,
        Err(e) => return Err(e.to_string()),
    };
    let free = slot.speaker.free_frames() * frame_bytes(slot);
    Ok(Data::map([("accepted", Data::Num((frames * frame_bytes(slot)) as f64)), ("free", Data::Num(free as f64))]))
}

/// Up to `max` samples the microphone heard, interleaved, as little-endian `f32` bytes.
fn read(slot: &mut VoiceSlot, args: &Data) -> Data {
    let channels = usize::from(slot.voice.channels()).max(1);
    let max = num(args, "max").map_or(MAX_READ, |m| (m.max(0.0) as usize).min(MAX_READ));
    let mut samples = vec![0.0f32; (max / channels).min(slot.mic.available_frames()) * channels];
    let n = slot.mic.read(&mut samples) * channels;
    let heard = &samples[..n];
    let level = if heard.is_empty() { 0.0 } else { (heard.iter().map(|s| s * s).sum::<f32>() / heard.len() as f32).sqrt() };
    let bytes: Vec<u8> = heard.iter().flat_map(|s| s.to_le_bytes()).collect();
    Data::map([
        ("samples", Data::Bytes(bytes.into())),
        ("count", Data::Num(n as f64)),
        ("level", Data::Num(level.into())),
        ("dropped", Data::Num((slot.mic.dropped_frames() as usize * channels) as f64)),
    ])
}

fn control(slot: &mut VoiceSlot, args: &Data) -> Result<(), String> {
    match args.get("action").and_then(Data::as_str) {
        Some("start") => slot.voice.start(),
        Some("stop") => slot.voice.stop(),
        // Barge-in: what the speaker still had queued is dropped.
        Some("clear") => slot.speaker.clear(),
        None => {}
        Some(other) => return Err(format!("unknown voice action `{other}` (start, stop or clear)")),
    }
    if let Some(m) = args.get("muted").and_then(Data::as_bool) {
        slot.voice.set_muted(m);
    }
    if let Some(on) = args.get("echoCancellation").and_then(Data::as_bool) {
        slot.voice.set_echo_cancellation(on);
    }
    Ok(())
}

fn event(e: VoiceEvent) -> Data {
    Data::str(match e {
        VoiceEvent::Started => "started",
        VoiceEvent::Stopped => "stopped",
        VoiceEvent::DeviceChanged => "deviceChanged",
        VoiceEvent::Interrupted => "interrupted",
        VoiceEvent::InterruptionEnded { .. } => "interruptionEnded",
        VoiceEvent::MediaServerReset => "mediaServerReset",
        VoiceEvent::Failed(_) => "failed",
        _ => "unknown",
    })
}

fn status(slot: &VoiceSlot) -> Data {
    let (state, error) = match slot.voice.state() {
        VoiceState::Stopped => ("stopped", None),
        VoiceState::Starting => ("starting", None),
        VoiceState::Running => ("running", None),
        VoiceState::Rebuilding => ("rebuilding", None),
        VoiceState::Interrupted => ("interrupted", None),
        VoiceState::Failed(why) => ("failed", Some(why)),
        _ => ("unknown", None),
    };
    let channels = usize::from(slot.voice.channels());
    Data::map([
        ("state", Data::str(state)),
        ("error", error.map_or(Data::Nil, |why| Data::str(&why))),
        ("muted", Data::Bool(slot.voice.muted())),
        ("echoCancellation", Data::Bool(slot.voice.echo_cancellation())),
        ("available", Data::Num((slot.mic.available_frames() * channels) as f64)),
        ("dropped", Data::Num((slot.mic.dropped_frames() as usize * channels) as f64)),
        ("queued", Data::Num(slot.speaker.queued_frames() as f64)),
        ("free", Data::Num((slot.speaker.free_frames() * frame_bytes(slot)) as f64)),
        ("played", Data::Num(slot.speaker.played_frames() as f64)),
        ("events", Data::List(slot.voice.take_events().into_iter().map(event).collect())),
    ])
}
