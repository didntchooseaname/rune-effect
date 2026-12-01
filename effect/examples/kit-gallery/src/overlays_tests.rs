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

#[test]
fn the_popover_opens_on_hover_and_stays_open_while_the_pointer_is_on_it() {
    let mut rt = overlays();
    let (x, y) = rt.find("shortcuts-trigger").expect("trigger");
    rt.pointer_move(x, y);
    settle(&mut rt);
    let trigger = find(&rt, "shortcuts-trigger").expect("trigger").rect;
    let popup = find(&rt, "shortcuts-popup").expect("the popover opened on hover").rect;
    assert!(popup[1] >= trigger[1] + trigger[3] - 0.5, "below the trigger: {trigger:?} {popup:?}");
    rt.pointer_move(popup[0] + 20.0, popup[1] + 20.0);
    settle(&mut rt);
    assert!(find(&rt, "shortcuts-popup").is_some(), "the pointer on the popup holds it open");
    rt.pointer_move(580.0, 500.0);
    settle(&mut rt);
    assert!(find(&rt, "shortcuts-popup").is_none(), "closed once the pointer left both");
}

#[test]
fn the_sheet_rests_at_its_snap_points_and_a_drag_moves_it_between_them() {
    let mut rt = overlays();
    tap(&mut rt, "sheet-trigger");
    let height = |rt: &Runtime<EffectUi>| find(rt, "sheet-popup").expect("sheet").rect[3];
    assert!((height(&rt) - 0.4 * 520.0).abs() < 1.5, "peeking at 40%: {}", height(&rt));
    assert_eq!(text(&rt, "sheet-status").as_deref(), Some("Peeking"));
    let popup = find(&rt, "sheet-popup").expect("sheet").rect;
    let (x, y) = (popup[0] + popup[2] / 2.0, popup[1] + 10.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y - 120.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y - 200.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y - 200.0);
    settle(&mut rt);
    assert!((height(&rt) - 0.9 * 520.0).abs() < 1.5, "expanded to 90%: {}", height(&rt));
    assert_eq!(text(&rt, "sheet-status").as_deref(), Some("Expanded"));
    tap(&mut rt, "sheet-snap");
    assert!((height(&rt) - 0.4 * 520.0).abs() < 1.5, "the snap trigger steps back: {}", height(&rt));
    let popup = find(&rt, "sheet-popup").expect("sheet").rect;
    let (x, y) = (popup[0] + popup[2] / 2.0, popup[1] + 10.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y + 100.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y + 180.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y + 180.0);
    settle(&mut rt);
    assert!(find(&rt, "sheet-popup").is_none(), "a drag past the lowest snap point closes it");
}
