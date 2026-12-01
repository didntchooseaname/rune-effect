use rune::Runtime;
use rune_effect::EffectUi;

use crate::tests::{find, runtime, settle, tap, text};

/// An element that shows, not one playing its exit transition.
fn shown(rt: &Runtime<EffectUi>, key: &str) -> bool {
    find(rt, key).is_some_and(|e| !e.exiting)
}

fn wait(rt: &mut Runtime<EffectUi>, secs: f64) {
    for _ in 0..(secs * 60.0) as usize {
        rt.frame(1.0 / 60.0);
    }
}

#[test]
fn toasts_show_close_and_time_out() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    tap(&mut rt, "toast-save");
    assert!(shown(&rt, "toast-saved-0"));
    assert!(rt.accessibility_json().to_string().contains("Draft 1 is on this device."));
    tap(&mut rt, "toast-fail");
    assert!(shown(&rt, "toast-failed"));
    tap(&mut rt, "toast-failed-close");
    assert!(!shown(&rt, "toast-failed"), "the close part dismisses it");
    tap(&mut rt, "toast-save");
    assert!(shown(&rt, "toast-saved-1"), "the viewport above the page lets presses through");
    wait(&mut rt, 2.5);
    assert!(!shown(&rt, "toast-saved-0") && !shown(&rt, "toast-saved-1"), "both timed out");
}

#[test]
fn a_hovered_toast_waits() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    tap(&mut rt, "toast-save");
    let (x, y) = rt.find("toast-saved-0").expect("toast");
    rt.pointer_move(x, y);
    settle(&mut rt);
    wait(&mut rt, 3.0);
    assert!(shown(&rt, "toast-saved-0"), "hovering pauses the timeout");
    rt.pointer_move(5.0, 5.0);
    settle(&mut rt);
    wait(&mut rt, 2.5);
    assert!(!shown(&rt, "toast-saved-0"));
}

#[test]
fn the_scroll_area_thumb_follows_the_wheel_and_drags_the_viewport() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    assert_eq!(text(&rt, "inbox-edges").as_deref(), Some("More below"));
    let thumb = find(&rt, "inbox-thumb").expect("thumb").rect;
    let (x, y) = rt.find("inbox-viewport").expect("viewport");
    rt.wheel(x, y, -60.0);
    settle(&mut rt);
    assert_eq!(text(&rt, "inbox-edges").as_deref(), Some("More above and below"));
    let moved = find(&rt, "inbox-thumb").expect("thumb").rect;
    assert!(moved[1] > thumb[1], "the thumb moved down: {thumb:?} {moved:?}");
    let track = find(&rt, "inbox-track").expect("track").rect;
    let (tx, ty) = (moved[0] + moved[2] / 2.0, moved[1] + moved[3] / 2.0);
    rt.pointer_down(tx, ty);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(tx, track[1] + track[3] + 40.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(tx, track[1] + track[3] + 40.0);
    settle(&mut rt);
    assert_eq!(text(&rt, "inbox-edges").as_deref(), Some("More above"), "dragged to the end");
}
