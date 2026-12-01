use rune::{Key, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

fn overlays() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-overlays");
    rt
}

#[test]
fn the_alert_dialog_focuses_cancel_and_ignores_a_press_outside() {
    let mut rt = overlays();
    tap(&mut rt, "discard-trigger");
    let popup = find(&rt, "discard-popup").expect("the alert dialog opened");
    assert_eq!(popup.role, "alertdialog");
    assert!(find(&rt, "discard-cancel").is_some_and(|e| e.focused), "initialFocus put focus on Cancel");
    rt.pointer_down(4.0, 4.0);
    rt.pointer_up(4.0, 4.0);
    settle(&mut rt);
    assert!(find(&rt, "discard-popup").is_some(), "a press outside asks nothing");
    key(&mut rt, Key::Escape);
    assert!(find(&rt, "discard-popup").is_none());
    assert_eq!(text(&rt, "draft-state").as_deref(), Some("Draft kept (escape-key)"));
    tap(&mut rt, "discard-trigger");
    tap(&mut rt, "discard-confirm");
    assert_eq!(text(&rt, "draft-state").as_deref(), Some("Draft discarded"));
}
