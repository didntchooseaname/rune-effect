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
