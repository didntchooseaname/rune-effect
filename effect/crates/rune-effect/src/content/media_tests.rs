use super::{Effect, Input, Playback, step};

fn run(state: &mut Playback, input: Input) -> Vec<Effect> {
    step(state, input).into_iter().collect()
}

const LOADED: Input = Input::Loaded { width: 640, height: 360, duration: 10.0 };

#[test]
fn a_source_loads_then_plays_when_the_app_asked_for_it() {
    let mut s = Playback::Empty;
    assert!(run(&mut s, Input::Source { play: true }).is_empty());
    assert_eq!(s, Playback::Loading { autoplay: true });
    assert_eq!(run(&mut s, LOADED), vec![Effect::Load { width: 640, height: 360, duration: 10.0 }, Effect::Play]);
    assert_eq!(s, Playback::Playing { reported: 0.0 });
}

#[test]
fn playing_reports_time_every_quarter_second_and_ends() {
    let mut s = Playback::Playing { reported: 0.0 };
    assert!(run(&mut s, Input::Tick { time: 0.1, duration: 2.0 }).is_empty());
    assert_eq!(run(&mut s, Input::Tick { time: 0.3, duration: 2.0 }), vec![Effect::Time { time: 0.3, duration: 2.0 }]);
    assert_eq!(run(&mut s, Input::Finished { duration: 2.0 }), vec![Effect::Time { time: 2.0, duration: 2.0 }, Effect::Ended]);
    assert_eq!(s, Playback::Ended);
    assert_eq!(run(&mut s, Input::Want(true)), vec![Effect::Play], "play after the end starts over");
}

#[test]
fn the_playing_prop_pauses_and_resumes_and_waits_for_loading() {
    let mut s = Playback::Loading { autoplay: true };
    assert!(run(&mut s, Input::Want(false)).is_empty());
    assert_eq!(run(&mut s, LOADED), vec![Effect::Load { width: 640, height: 360, duration: 10.0 }]);
    assert_eq!(run(&mut s, Input::Want(true)), vec![Effect::Play]);
    assert_eq!(run(&mut s, Input::Want(true)), vec![], "already playing");
    assert_eq!(run(&mut s, Input::Want(false)), vec![Effect::Pause]);
    assert_eq!(run(&mut s, Input::Seeked { time: 4.0, duration: 10.0 }), vec![Effect::Time { time: 4.0, duration: 10.0 }]);
    assert_eq!(s, Playback::Paused { reported: 4.0 });
}

#[test]
fn a_failure_reports_once_and_holds_until_a_new_source() {
    let mut s = Playback::Loading { autoplay: false };
    assert_eq!(run(&mut s, Input::Failed("no codec".into())), vec![Effect::Error("no codec".into())]);
    assert!(run(&mut s, Input::Failed("again".into())).is_empty());
    assert!(run(&mut s, Input::Want(true)).is_empty());
    run(&mut s, Input::Source { play: false });
    assert_eq!(s, Playback::Loading { autoplay: false });
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn a_video_element_reports_that_it_loaded_or_why_it_cannot_play() {
    use crate::tests::{js, runtime};
    let mut rt = runtime(r#"el(1, "video", 0, { id: "clip", w: 160, h: 90, src: "/nonexistent/clip.mp4", playing: true }, ["load", "error"]);"#);
    for _ in 0..200 {
        if js(&rt, "log.length") != "0" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    let event = js(&rt, "log.at(-1)?.event");
    assert!(event == "error" || event == "load", "{event}");
    if event == "error" {
        assert_ne!(js(&rt, "log.at(-1).payload.message"), "");
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn picture_in_picture_needs_a_video_with_a_source() {
    use crate::content::tests::{answer, call};
    use crate::tests::runtime;
    let mut rt = runtime(r#"el(1, "video", 0, { id: "clip", w: 160, h: 90 }, []);"#);
    call(&mut rt, "pictureInPicture", 1, r#"{ on: true }"#);
    let floated = answer(&rt);
    assert!(floated.starts_with("failed: "), "{floated}");
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn probing_a_missing_file_fails() {
    use crate::content::tests::{answer, call};
    use crate::tests::runtime;
    let mut rt = runtime("");
    call(&mut rt, "probeMedia", -1, r#"{ src: "/nonexistent/clip.mp4" }"#);
    let probed = answer(&rt);
    assert!(probed.starts_with("failed: "), "{probed}");
}
