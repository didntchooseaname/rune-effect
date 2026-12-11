use rune::{MagnifyEvent, PointerKind, RotateEvent, TouchEvent, TouchPhase};
use rune_effect_js::Data;

use super::{telemetry, touch_payload};
use crate::tests::{js, last, rect, runtime, settle};

fn events(rt: &rune::Runtime<crate::EffectUi>, event: &str, field: &str) -> String {
    js(rt, &format!("log.filter((e) => e.event === {event:?}).map((e) => e.payload.{field}).join()"))
}

#[test]
fn a_held_press_is_a_long_press_and_reports_pressing() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "hold", w: 80, h: 40, longPressDelay: 0.2 }, ["longpress", "pressing", "pointermove"]);"#);
    let (x, y) = rt.find("hold").expect("hold");
    rt.pointer_move(x, y);
    rt.pointer_down(x, y);
    for _ in 0..40 {
        rt.frame(1.0 / 60.0);
    }
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("longpress", "phase")), "press");
    assert_eq!(js(&rt, &last("longpress", "pointerType")), "mouse");
    let pressing = events(&rt, "pressing", "pressing");
    assert!(pressing.starts_with("true") && pressing.ends_with("false"), "pressing went {pressing}");
    assert_eq!(js(&rt, &last("pointermove", "pointerType")), "mouse");
}

#[test]
fn pinches_rotations_and_smart_magnify_reach_the_element() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "canvas", w: 200, h: 200 }, ["magnify", "rotate"]);"#);
    let (x, y) = rt.find("canvas").expect("canvas");
    rt.magnify_event(MagnifyEvent::new(0.25).at(x, y));
    rt.rotate_event(RotateEvent::new(15.0).at(x, y));
    rt.smart_magnify(x, y);
    settle(&mut rt);
    assert_eq!(events(&rt, "magnify", "delta"), "0.25,");
    assert_eq!(js(&rt, &last("magnify", "smart")), "true");
    assert_eq!(js(&rt, &last("rotate", "degrees")), "15");
}

#[test]
fn mouse_events_carry_no_pen_readings() {
    let fields = telemetry(PointerKind::Mouse, 1, None);
    let names: Vec<&str> = fields.iter().map(|(k, _)| *k).collect();
    assert_eq!(names, ["pointerType", "pointerId"]);
}

#[test]
fn a_touch_reports_its_phase_finger_and_device() {
    let payload = touch_payload(&TouchEvent::new(7, TouchPhase::Started));
    assert_eq!(payload.get("phase"), Some(&Data::str("started")));
    assert_eq!(payload.get("touchId"), Some(&Data::Num(7.0)));
    assert_eq!(payload.get("pointerType"), Some(&Data::str("touch")));
}

#[test]
fn a_portal_child_draws_in_its_overlay_target() {
    let rt = runtime(
        r#"el(1, "col", 0, { id: "overlays", w: 300, h: 300, overlayTarget: "popovers" }, []);
        el(2, "view", 1, { id: "clipper", w: 40, h: 40, clip: true }, []);
        el(3, "view", 2, { id: "menu", w: 120, h: 90, portal: "popovers", escapeBand: "popover" }, []);"#,
    );
    let [_, _, w, h] = rect(&rt, "menu");
    assert_eq!([w, h], [120.0, 90.0]);
}

#[test]
fn a_snapping_view_reports_the_child_it_rests_on() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "pager", w: 100, h: 100, scrollSnap: "y mandatory", scrollPadding: 0 }, ["scrollsnap"]);
        el(2, "col", 1, { w: 100 }, []);
        el(3, "view", 2, { id: "first", w: 100, h: 100, scrollSnapAlign: "start" }, []);
        el(4, "view", 2, { id: "second", w: 100, h: 100, scrollSnapAlign: "start", scrollSnapStop: "always" }, []);"#,
    );
    settle(&mut rt);
    assert_eq!(js(&rt, &last("scrollsnap", "id")), "first");
}
