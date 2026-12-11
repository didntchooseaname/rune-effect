use rune::Runtime;

use crate::EffectUi;
use crate::content::tests::call;
use crate::tests::{js, runtime};

const SETTLED: &str = "log.filter((e) => e.event === 'content' || e.event === 'failed')";

fn settled(rt: &Runtime<EffectUi>) -> usize {
    js(rt, &format!("{SETTLED}.length")).parse().expect("a count")
}

/// Calls `op` and waits for its own answer: `content: <json>` or `failed: <why>`.
fn ask(rt: &mut Runtime<EffectUi>, op: &str, args: &str) -> String {
    let before = settled(rt);
    call(rt, op, -1, args);
    for _ in 0..400 {
        if settled(rt) > before {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    format!("{}: {}", js(rt, &format!("{SETTLED}.at(-1)?.event")), js(rt, &format!("{SETTLED}.at(-1)?.payload?.value")))
}

#[test]
fn a_silent_output_takes_pushed_samples_and_plays() {
    let mut rt = runtime("");
    let opened = ask(&mut rt, "audioOpen", r#"{ format: "i16", sampleRate: 48000, channels: 2, bufferMs: 500, silent: true }"#);
    assert!(opened.starts_with("content: ") && opened.contains("\"handle\":1") && opened.contains("\"backend\":\"silent\""), "{opened}");
    let pushed = ask(&mut rt, "audioPush", r#"{ handle: 1, bytes: new Uint8Array(1920) }"#);
    assert!(pushed.contains("\"accepted\":1920"), "{pushed}");
    assert!(ask(&mut rt, "audioPush", r#"{ handle: 1, bytes: new Uint8Array(3) }"#).starts_with("failed: "), "whole frames only");
    let playing = ask(&mut rt, "audioControl", r#"{ handle: 1, action: "play", volume: 0.5 }"#);
    assert!(playing.contains("\"state\":\"playing\"") && playing.contains("\"volume\":0.5"), "{playing}");
    assert!(ask(&mut rt, "audioRead", r#"{ handle: 1 }"#).starts_with("failed: "), "an output has nothing to read");
    assert_eq!(ask(&mut rt, "audioClose", r#"{ handle: 1 }"#), "content: null");
    assert!(ask(&mut rt, "audioStatus", r#"{ handle: 1 }"#).starts_with("failed: "), "a closed stream is gone");
}

#[test]
fn a_silent_input_reads_and_reports_its_level() {
    let mut rt = runtime("");
    let opened = ask(&mut rt, "audioInputOpen", r#"{ sampleRate: 16000, channels: 1, silent: true }"#);
    assert!(opened.contains("\"handle\":1") && opened.contains("\"sampleRate\":16000"), "{opened}");
    let read = ask(&mut rt, "audioRead", r#"{ handle: 1, max: 4800 }"#);
    assert!(read.starts_with("content: ") && read.contains("\"count\""), "{read}");
    let status = ask(&mut rt, "audioStatus", r#"{ handle: 1 }"#);
    assert!(status.contains("\"state\"") && status.contains("\"dropped\":0"), "{status}");
    assert_eq!(ask(&mut rt, "audioClose", r#"{ handle: 1 }"#), "content: null");
}

#[test]
fn bad_streams_are_refused() {
    let mut rt = runtime("");
    assert!(ask(&mut rt, "audioOpen", r#"{ format: "u8", silent: true }"#).starts_with("failed: "));
    assert!(ask(&mut rt, "audioOpen", r#"{ sampleRate: 1, silent: true }"#).starts_with("failed: "));
    assert!(ask(&mut rt, "audioPush", r#"{ handle: 7, bytes: new Uint8Array(4) }"#).starts_with("failed: "));
    assert!(ask(&mut rt, "audioStatus", r#"{}"#).starts_with("failed: "));
}

/// A tenth of a second of 8 kHz mono silence as a WAV file.
const WAV: &str = r#"(() => {
    const n = 800, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
    const tag = (at, s) => { for (let i = 0; i < 4; i++) b[at + i] = s.charCodeAt(i) };
    tag(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    tag(36, "data"); v.setUint32(40, n * 2, true);
    return b;
})()"#;

#[test]
fn a_silent_clip_decodes_seeks_and_loops() {
    let mut rt = runtime("");
    let opened = ask(&mut rt, "audioClipOpen", &format!(r#"{{ bytes: {WAV}, extension: "wav", silent: true, loop: true }}"#));
    assert!(opened.contains("\"handle\":1") && opened.contains("\"sampleRate\":8000") && opened.contains("\"channels\":1"), "{opened}");
    let moved = ask(&mut rt, "audioControl", r#"{ handle: 1, seconds: 0.05, volume: 0.5 }"#);
    assert!(moved.starts_with("content: ") && moved.contains("\"volume\":0.5"), "{moved}");
    let playing = ask(&mut rt, "audioControl", r#"{ handle: 1, action: "play" }"#);
    assert!(playing.contains("\"state\":\"playing\""), "{playing}");
    assert!(ask(&mut rt, "audioControl", r#"{ handle: 1, action: "spin" }"#).starts_with("failed: "));
    assert!(ask(&mut rt, "audioPush", r#"{ handle: 1, bytes: new Uint8Array(4) }"#).starts_with("failed: "), "a clip takes no samples");
    assert_eq!(ask(&mut rt, "audioClose", r#"{ handle: 1 }"#), "content: null");
}

#[test]
fn a_clip_needs_a_sound() {
    let mut rt = runtime("");
    assert!(ask(&mut rt, "audioClipOpen", r#"{ silent: true }"#).starts_with("failed: "));
    assert!(ask(&mut rt, "audioClipOpen", r#"{ bytes: new Uint8Array(16), silent: true }"#).starts_with("failed: "));
}

#[test]
fn a_silent_voice_session_takes_speaker_samples_and_reads_its_microphone() {
    let mut rt = runtime("");
    let opened = ask(&mut rt, "voiceOpen", r#"{ sampleRate: 48000, channels: 1, bufferMs: 500, silent: true }"#);
    assert!(opened.starts_with("content: ") && opened.contains("\"handle\":1") && opened.contains("\"channels\":1"), "{opened}");
    let pushed = ask(&mut rt, "audioPush", r#"{ handle: 1, bytes: new Uint8Array(new Float32Array(480).buffer) }"#);
    assert!(pushed.contains("\"accepted\":1920"), "{pushed}");
    assert!(ask(&mut rt, "audioPush", r#"{ handle: 1, bytes: new Uint8Array(3) }"#).starts_with("failed: "), "whole frames only");
    let read = ask(&mut rt, "audioRead", r#"{ handle: 1 }"#);
    assert!(read.starts_with("content: ") && read.contains("\"count\":"), "{read}");
    let muted = ask(&mut rt, "audioControl", r#"{ handle: 1, muted: true, echoCancellation: false }"#);
    assert!(muted.contains("\"muted\":true") && muted.contains("\"echoCancellation\":false"), "{muted}");
    assert!(ask(&mut rt, "audioControl", r#"{ handle: 1, action: "spin" }"#).starts_with("failed: "), "an unknown action");
    assert_eq!(ask(&mut rt, "audioClose", r#"{ handle: 1 }"#), "content: null");
}
