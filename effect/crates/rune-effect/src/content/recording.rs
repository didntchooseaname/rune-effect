//! Audio recording for `RuneContent.record*`: one microphone recording at a time, to a file.
//! Starting, stopping and cancelling touch the file, so they run off the UI thread.

use rune::machine::Effects;
use rune::{Recorder, RecorderState};
use rune_effect_js::Data;

use super::Content;
use super::calls::blocking;
use crate::js::Completer;

#[derive(Default)]
pub(crate) enum Recording {
    #[default]
    Idle,
    Recording(Recorder),
}

pub(crate) enum Input {
    Start(String),
    Stop,
    Cancel,
}

pub(crate) enum Effect {
    Begin(Recorder),
    Finish(Recorder),
    Discard(Recorder),
    Refuse(&'static str),
}

pub(crate) fn step(state: &mut Recording, input: Input) -> Effects<Effect> {
    match (std::mem::take(state), input) {
        (Recording::Idle, Input::Start(path)) => {
            let recorder = Recorder::to_file(path);
            *state = Recording::Recording(recorder.clone());
            Effects::one(Effect::Begin(recorder))
        }
        (Recording::Recording(r), Input::Start(path)) => {
            if matches!(r.state(), RecorderState::Starting | RecorderState::Recording | RecorderState::Paused) {
                *state = Recording::Recording(r);
                return Effects::one(Effect::Refuse("a recording is already running"));
            }
            // The last one failed or was stopped: start over.
            let recorder = Recorder::to_file(path);
            *state = Recording::Recording(recorder.clone());
            Effects::one(Effect::Begin(recorder))
        }
        (Recording::Recording(r), Input::Stop) => Effects::one(Effect::Finish(r)),
        (Recording::Recording(r), Input::Cancel) => Effects::one(Effect::Discard(r)),
        (Recording::Idle, Input::Stop | Input::Cancel) => Effects::one(Effect::Refuse("nothing is recording")),
    }
}

fn state_name(state: &RecorderState) -> &'static str {
    match state {
        RecorderState::Idle => "idle",
        RecorderState::Starting => "starting",
        RecorderState::Recording => "recording",
        RecorderState::Paused => "paused",
        RecorderState::Stopped => "stopped",
        RecorderState::Interrupted(_) => "interrupted",
        RecorderState::Failed(_) => "failed",
        _ => "unknown",
    }
}

fn status(r: &Recorder) -> Data {
    Data::map([
        ("state", Data::str(state_name(&r.state()))),
        ("elapsed", Data::Num(r.elapsed())),
        ("level", Data::Num(r.level().meter().into())),
    ])
}

pub(crate) fn run(content: &mut Content, op: &str, args: &Data, done: Completer) {
    let input = match op {
        "recordStart" => match args.get("path").and_then(Data::as_str) {
            Some(path) => Input::Start(path.to_owned()),
            None => return done.settle(Err("recordStart needs a `path`".into())),
        },
        "recordStop" => Input::Stop,
        "recordCancel" => Input::Cancel,
        _ => {
            let state = match &content.recording {
                Recording::Recording(r) => status(r),
                Recording::Idle => Data::map([("state", Data::str("idle"))]),
            };
            return done.settle(Ok(state));
        }
    };
    let mut done = Some(done);
    for effect in step(&mut content.recording, input) {
        let Some(done) = done.take() else { break };
        match effect {
            Effect::Refuse(why) => done.settle(Err(why.into())),
            Effect::Begin(r) => blocking(done, move || {
                r.start();
                match r.state() {
                    RecorderState::Failed(why) | RecorderState::Interrupted(why) => Err(why),
                    _ => Ok(status(&r)),
                }
            }),
            Effect::Finish(r) => blocking(done, move || {
                let rec = r.stop()?;
                Ok(Data::map([("path", Data::str(&rec.path.to_string_lossy())), ("duration", Data::Num(rec.duration))]))
            }),
            Effect::Discard(r) => blocking(done, move || {
                r.cancel();
                Ok(Data::Nil)
            }),
        }
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "recording_tests.rs"]
mod tests;
