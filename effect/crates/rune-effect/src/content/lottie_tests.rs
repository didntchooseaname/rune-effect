use rune::Runtime;

use crate::EffectUi;
use crate::content::tests::count;
use crate::tests::{js, last, runtime};

/// A square sliding across a 100 point canvas for a second, with an `intro` marker.
const SLIDE: &str = r#"{"v":"5.12.2","nm":"Slide","fr":60,"ip":0,"op":60,"w":100,"h":100,"markers":[{"cm":"intro","tm":0,"dr":30}],"layers":[{"ind":1,"ty":4,"ip":0,"op":60,"ks":{"p":{"a":1,"k":[{"t":0,"s":[10,50]},{"t":60,"s":[90,50]}]},"a":{"a":0,"k":[0,0]},"s":{"a":0,"k":[100,100]},"r":{"a":0,"k":0},"o":{"a":0,"k":100}},"shapes":[{"ty":"rc","p":{"a":0,"k":[0,0]},"s":{"a":0,"k":[20,20]},"r":{"a":0,"k":0}},{"ty":"fl","c":{"a":0,"k":[1,1,1,1]},"o":{"a":0,"k":100}}]}]}"#;

fn lottie(props: &str) -> Runtime<EffectUi> {
    let mut rt = runtime(&format!(
        r#"const anim = Uint8Array.from({SLIDE:?}, (c) => c.charCodeAt(0));
        el(1, "lottie", 0, {{ id: "slide", w: 100, h: 100, {props} }}, ["load", "error", "ended"]);"#
    ));
    for _ in 0..400 {
        if js(&rt, "log.length") != "0" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    rt
}

#[test]
fn a_lottie_loads_from_bytes_and_reports_its_canvas_length_and_markers() {
    let rt = lottie("src: anim");
    assert_eq!(js(&rt, &last("load", "status")), "loaded");
    assert_eq!(js(&rt, &last("load", "width")), "100");
    assert_eq!(js(&rt, &last("load", "duration")), "1");
    assert_eq!(js(&rt, &last("load", "frameRate")), "60");
    assert_eq!(js(&rt, &last("load", "markers")), "intro");
    assert_eq!(js(&rt, &last("load", "name")), "Slide");
    assert!(rt.elements().iter().any(|e| e.label.as_deref() == Some("Slide")), "named after its composition");
}

#[test]
fn a_play_that_does_not_loop_ends_once() {
    let mut rt = lottie("src: anim, loop: false");
    for _ in 0..120 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(count(&rt, "ended"), "1");
}

#[test]
fn a_paused_lottie_never_ends() {
    let mut rt = lottie("src: anim, loop: false, playing: false, progress: 0.5");
    for _ in 0..120 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(count(&rt, "load"), "1");
    assert_eq!(count(&rt, "ended"), "0");
}

#[test]
fn a_missing_file_reports_why() {
    let rt = lottie(r#"src: "/nonexistent/slide.json""#);
    assert_eq!(count(&rt, "error"), "1");
    assert_ne!(js(&rt, &last("error", "message")), "");
}

#[test]
fn a_marker_prop_must_be_a_string() {
    assert!(crate::style::check(crate::protocol::Prop::Marker, &rune_effect_js::Data::str("intro")).is_ok());
    assert!(crate::style::check(crate::protocol::Prop::Marker, &rune_effect_js::Data::Bool(true)).is_err());
}
