//! PCM audio streams for `RuneContent`, by handle: Rune's `media::AudioOutput` (samples the app
//! pushes, played on the system's output) and `AudioInputStream` (the microphone's samples, which
//! the app reads). Opening and closing may wait on the system's audio service, so they run off the
//! UI thread; pushing, reading, the controls and the status don't block.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use rune::{
    AudioClipPlayer, AudioEvent, AudioInputConfig, AudioInputState, AudioInputStream, AudioOutput, AudioOutputSpec, AudioOutputState,
    AudioPushError, SampleFormat,
};
use rune_effect_js::Data;

use super::calls::blocking;
use super::{clip, voice};
use crate::js::Completer;

/// The most streams open at once, outputs and inputs together.
const MAX_STREAMS: usize = 16;

/// The most samples one read answers: a second of 48 kHz stereo.
pub(super) const MAX_READ: usize = 96_000;

/// The longest buffer a stream asks for; Rune's media layer holds at most 10 s.
const MAX_BUFFER_MS: f64 = 10_000.0;

/// A handle's stream: still opening on a worker, or open.
enum Slot {
    Opening,
    Output(AudioOutput),
    Input(AudioInputStream),
    Clip(AudioClipPlayer),
    Voice(Box<voice::VoiceSlot>),
}

type Slots = Arc<Mutex<HashMap<u32, Slot>>>;

/// The streams this app opened, shared with the workers that open and close them.
#[derive(Default)]
pub(crate) struct Pcm {
    slots: Slots,
    next: u32,
}

fn lock(slots: &Slots) -> MutexGuard<'_, HashMap<u32, Slot>> {
    slots.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) fn num(args: &Data, key: &str) -> Option<f64> {
    match args.get(key)? {
        Data::Num(n) if n.is_finite() => Some(*n),
        _ => None,
    }
}

pub(super) fn buffer(args: &Data) -> Option<Duration> {
    num(args, "bufferMs").filter(|ms| *ms > 0.0).map(|ms| Duration::from_secs_f64(ms.min(MAX_BUFFER_MS) / 1000.0))
}

fn output_spec(args: &Data) -> Result<AudioOutputSpec, String> {
    let format = match args.get("format").and_then(Data::as_str) {
        None | Some("f32") => SampleFormat::F32,
        Some("i16") => SampleFormat::I16,
        Some(other) => return Err(format!("unknown sample format `{other}` (f32 or i16)")),
    };
    let rate = num(args, "sampleRate").unwrap_or(48_000.0) as u32;
    let channels = num(args, "channels").unwrap_or(2.0) as u16;
    let mut spec = AudioOutputSpec::new(format, rate, channels);
    if let Some(d) = buffer(args) {
        spec = spec.buffer_duration(d);
    }
    if let Some(v) = num(args, "volume") {
        spec = spec.volume(v as f32);
    }
    if let Some(m) = args.get("muted").and_then(Data::as_bool) {
        spec = spec.muted(m);
    }
    if let Some(name) = args.get("name").and_then(Data::as_str) {
        spec = spec.stream_name(name);
    }
    Ok(spec)
}

fn input_config(args: &Data) -> AudioInputConfig {
    let rate = num(args, "sampleRate").unwrap_or(48_000.0) as u32;
    let channels = num(args, "channels").unwrap_or(1.0) as u16;
    let mut config = AudioInputConfig::new(rate, channels);
    if let Some(d) = buffer(args) {
        config = config.buffer_duration(d);
    }
    if let Some(id) = args.get("device").and_then(Data::as_str) {
        config = config.device_id(id);
    }
    config
}

enum Want {
    Output(AudioOutputSpec),
    Input(AudioInputConfig),
    /// The `audioClipOpen` arguments.
    Clip(Data),
    Voice(rune::media::VoiceSpec),
}

pub(crate) fn run(pcm: &mut Pcm, op: &str, args: &Data, done: Completer) {
    let handle = num(args, "handle").filter(|h| *h >= 0.0).map(|h| h as u32);
    match op {
        "audioOpen" => match output_spec(args) {
            Ok(spec) => open(pcm, Want::Output(spec), args, done),
            Err(e) => done.settle(Err(e)),
        },
        "audioInputOpen" => open(pcm, Want::Input(input_config(args)), args, done),
        "audioClipOpen" => open(pcm, Want::Clip(args.clone()), args, done),
        "voiceOpen" => open(pcm, Want::Voice(voice::spec(args)), args, done),
        "audioClose" => close(pcm, handle, done),
        _ => done.settle(handle.ok_or_else(|| format!("{op} needs a `handle`")).and_then(|h| act(&pcm.slots, h, op, args))),
    }
}

fn open(pcm: &mut Pcm, want: Want, args: &Data, done: Completer) {
    let silent = args.get("silent").and_then(Data::as_bool).unwrap_or(false);
    let handle = {
        let mut slots = lock(&pcm.slots);
        if slots.len() >= MAX_STREAMS {
            return done.settle(Err(format!("at most {MAX_STREAMS} audio streams are open at once")));
        }
        pcm.next = pcm.next.wrapping_add(1).max(1);
        slots.insert(pcm.next, Slot::Opening);
        pcm.next
    };
    let slots = pcm.slots.clone();
    blocking(done, move || {
        let result = match want {
            Want::Output(spec) => {
                let out = if silent { AudioOutput::open_silent(spec) } else { AudioOutput::open(spec) };
                out.map(|out| (info(handle, out.sample_rate(), out.channels(), Some(&out)), Slot::Output(out))).map_err(|e| e.to_string())
            }
            Want::Input(config) => {
                let input = if silent { AudioInputStream::open_silent(config) } else { AudioInputStream::open(config) };
                input.map(|i| (info(handle, i.sample_rate(), i.channels(), None), Slot::Input(i))).map_err(|e| e.to_string())
            }
            Want::Clip(args) => clip::open(&args).map(|p| (clip::info(handle, &p), Slot::Clip(p))),
            Want::Voice(spec) => voice::open(spec, silent).map(|(rate, channels, v)| (info(handle, rate, channels, None), Slot::Voice(Box::new(v)))),
        };
        let mut open = lock(&slots);
        let still_wanted = matches!(open.get(&handle), Some(Slot::Opening));
        match result {
            Ok((info, slot)) if still_wanted => {
                open.insert(handle, slot);
                Ok(info)
            }
            Ok(_) => Err("the stream was closed before it opened".into()),
            Err(e) => {
                if still_wanted {
                    open.remove(&handle);
                }
                Err(e)
            }
        }
    });
}

fn info(handle: u32, rate: u32, channels: u16, out: Option<&AudioOutput>) -> Data {
    let mut fields = vec![("handle", Data::Num(handle.into())), ("sampleRate", Data::Num(rate.into())), ("channels", Data::Num(channels.into()))];
    if let Some(out) = out {
        fields.push(("backend", Data::str(&format!("{:?}", out.backend()).to_lowercase())));
    }
    Data::map(fields)
}

fn close(pcm: &mut Pcm, handle: Option<u32>, done: Completer) {
    let Some(handle) = handle else { return done.settle(Err("audioClose needs a `handle`".into())) };
    let removed = lock(&pcm.slots).remove(&handle);
    match removed {
        None => done.settle(Err(format!("no audio stream {handle}"))),
        // The worker opening it closes it when it is done.
        Some(Slot::Opening) => done.settle(Ok(Data::Nil)),
        // Its last clone stops the device, which may wait on the system's audio service.
        Some(slot) => blocking(done, move || {
            match slot {
                Slot::Input(input) => {
                    input.stop();
                }
                Slot::Voice(v) => voice::close(*v),
                _ => drop(slot),
            }
            Ok(Data::Nil)
        }),
    }
}

fn act(slots: &Slots, handle: u32, op: &str, args: &Data) -> Result<Data, String> {
    let mut slots = lock(slots);
    match (slots.get_mut(&handle), op) {
        (Some(Slot::Voice(v)), op) => voice::act(v, op, args),
        (Some(Slot::Output(out)), "audioPush") => push(out, args),
        (Some(Slot::Output(out)), "audioControl") => {
            control(out, args)?;
            Ok(output_status(out))
        }
        (Some(Slot::Output(out)), "audioStatus") => Ok(output_status(out)),
        (Some(Slot::Input(input)), "audioRead") => Ok(read(input, args)),
        (Some(Slot::Input(input)), "audioStatus") => Ok(input_status(input)),
        (Some(Slot::Clip(player)), "audioControl") => {
            clip::control(player, args)?;
            Ok(clip::status(player))
        }
        (Some(Slot::Clip(player)), "audioStatus") => Ok(clip::status(player)),
        (Some(Slot::Opening), _) => Err(format!("audio stream {handle} is still opening")),
        (Some(_), op) => Err(format!("`{op}` doesn't apply to audio stream {handle}")),
        (None, _) => Err(format!("no audio stream {handle}")),
    }
}

fn push(out: &AudioOutput, args: &Data) -> Result<Data, String> {
    let Some(Data::Bytes(pcm)) = args.get("bytes") else { return Err("audioPush needs `bytes`".into()) };
    let accepted = match out.push_bytes(&pcm[..]) {
        Ok(n) => n,
        Err(AudioPushError::Full) => 0,
        Err(AudioPushError::Draining) => return Err("the stream is finishing: flush it before pushing again".into()),
        Err(AudioPushError::DeviceLost) => return Err("the output device was lost".into()),
        Err(AudioPushError::Unaligned) => return Err("the bytes must be whole frames".into()),
        Err(e) => return Err(format!("{e:?}")),
    };
    Ok(Data::map([("accepted", Data::Num(accepted as f64)), ("free", Data::Num(out.free_bytes() as f64))]))
}

fn control(out: &AudioOutput, args: &Data) -> Result<(), String> {
    match args.get("action").and_then(Data::as_str) {
        Some("play") => out.play(),
        Some("pause") => out.pause(),
        Some("flush") => out.flush(),
        Some("finish") => out.finish(),
        None => {}
        Some(other) => return Err(format!("unknown audio action `{other}`")),
    }
    if let Some(v) = num(args, "volume") {
        out.set_volume(v as f32);
    }
    if let Some(m) = args.get("muted").and_then(Data::as_bool) {
        out.set_muted(m);
    }
    Ok(())
}

fn output_status(out: &AudioOutput) -> Data {
    let (state, error) = match out.state() {
        AudioOutputState::Paused => ("paused", None),
        AudioOutputState::Playing => ("playing", None),
        AudioOutputState::Draining => ("draining", None),
        AudioOutputState::Ended => ("ended", None),
        AudioOutputState::DeviceLost(why) => ("lost", Some(why)),
        _ => ("unknown", None),
    };
    let events = out.take_events().into_iter().map(event);
    let at = out.position();
    Data::map([
        ("state", Data::str(state)),
        ("error", error.map_or(Data::Nil, |why| Data::str(&why))),
        ("heard", Data::Num(at.duration().as_secs_f64())),
        ("queued", Data::Num(at.queued_frames() as f64)),
        ("latency", Data::Num(at.latency().as_secs_f64())),
        ("free", Data::Num(out.free_bytes() as f64)),
        ("volume", Data::Num(out.volume().into())),
        ("muted", Data::Bool(out.muted())),
        ("events", Data::List(events.collect())),
    ])
}

pub(super) fn event(e: AudioEvent) -> Data {
    Data::str(match e {
        AudioEvent::Underrun => "underrun",
        AudioEvent::Ended => "ended",
        AudioEvent::DeviceLost(_) => "lost",
        AudioEvent::DeviceChanged { .. } => "deviceChanged",
        _ => "unknown",
    })
}

fn input_status(input: &AudioInputStream) -> Data {
    let (state, error) = match input.state() {
        AudioInputState::Running => ("running", None),
        AudioInputState::Stopped => ("stopped", None),
        AudioInputState::DeviceLost(why) => ("lost", Some(why)),
        _ => ("unknown", None),
    };
    Data::map([
        ("state", Data::str(state)),
        ("error", error.map_or(Data::Nil, |why| Data::str(&why))),
        ("available", Data::Num(input.available_samples() as f64)),
        ("dropped", Data::Num(input.dropped_samples() as f64)),
        ("level", Data::Num(input.rms_level().into())),
        ("peak", Data::Num(input.peak_level().into())),
    ])
}

/// Up to `max` samples, interleaved, as little-endian `f32` bytes (a `Float32Array`'s).
fn read(input: &AudioInputStream, args: &Data) -> Data {
    let max = num(args, "max").map_or(MAX_READ, |m| (m.max(0.0) as usize).min(MAX_READ));
    let mut samples = vec![0.0f32; max.min(input.available_samples())];
    let n = input.try_read_samples(&mut samples);
    let bytes: Vec<u8> = samples[..n].iter().flat_map(|s| s.to_le_bytes()).collect();
    Data::map([
        ("samples", Data::Bytes(bytes.into())),
        ("count", Data::Num(n as f64)),
        ("level", Data::Num(input.rms_level().into())),
        ("dropped", Data::Num(input.dropped_samples() as f64)),
    ])
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "pcm_tests.rs"]
mod tests;
