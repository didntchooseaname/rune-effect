use rune::{App, Env, Key, KeyEvent, Mods, Runtime};
use rune_effect::{ClockMode, EffectUi};

pub(crate) fn runtime() -> Runtime<EffectUi> {
    let mut app = super::app();
    app.options.clock = ClockMode::Manual;
    // A page drawn for the first time in a debug build can pass the default budget on a busy machine.
    app.options.entry_budget = std::time::Duration::from_secs(30);
    let mut rt = App::new(rune_effect::spec(app)).headless_runtime((600.0, 520.0), Env::new(false, 1.0));
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    rt
}

pub(crate) fn settle(rt: &mut Runtime<EffectUi>) {
    rt.frame(0.0);
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
}

pub(crate) fn find(rt: &Runtime<EffectUi>, key: &str) -> Option<rune::ElementInfo> {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key))
}

pub(crate) fn text(rt: &Runtime<EffectUi>, key: &str) -> Option<String> {
    find(rt, key).and_then(|e| e.text)
}

pub(crate) fn tap(rt: &mut Runtime<EffectUi>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no element `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

pub(crate) fn key(rt: &mut Runtime<EffectUi>, key: Key) {
    rt.key(KeyEvent { key, mods: Mods::default() });
    settle(rt);
}

#[test]
fn switches_checkboxes_and_radios_toggle_through_the_model() {
    let mut rt = runtime();
    let a11y = rt.accessibility_json().to_string();
    assert!(a11y.contains("Notifications") && a11y.contains("Share usage data"), "{a11y}");
    tap(&mut rt, "notify");
    tap(&mut rt, "agree");
    tap(&mut rt, "size-large");
    let a11y = rt.accessibility_json().to_string();
    assert!(a11y.contains("\"large\""), "{a11y}");
    assert!(find(&rt, "agree").is_some_and(|e| e.role == "checkbox"));
}

#[test]
fn tabs_switch_panels_and_the_slider_steps_with_arrow_keys() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-audio");
    assert_eq!(text(&rt, "volume-text").as_deref(), Some("Volume 40"));
    tap(&mut rt, "volume-thumb");
    key(&mut rt, Key::Right);
    key(&mut rt, Key::Right);
    assert_eq!(text(&rt, "volume-text").as_deref(), Some("Volume 50"));
}

#[test]
fn arrow_keys_move_between_tabs_and_return_activates_the_focused_one() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-audio");
    rt.focus_by_role("tab", "Audio");
    settle(&mut rt);
    key(&mut rt, Key::Right);
    assert!(find(&rt, "tabs-tab-about").is_some_and(|e| e.focused));
    assert_eq!(text(&rt, "volume-text").as_deref(), Some("Volume 40"), "focus alone keeps the page");
    key(&mut rt, Key::Enter);
    assert!(find(&rt, "volume-text").is_none());
    assert!(find(&rt, "more-trigger").is_some());
}

#[test]
fn the_slider_follows_a_drag_on_its_track() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-audio");
    let track = find(&rt, "volume-track").expect("track").rect;
    let (y, x0) = (track[1] + track[3] / 2.0, track[0]);
    rt.pointer_down(x0 + track[2] * 0.1, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x0 + track[2] * 0.8, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x0 + track[2] * 0.8, y);
    settle(&mut rt);
    assert_eq!(text(&rt, "volume-text").as_deref(), Some("Volume 80"));
}

#[test]
fn a_range_slider_drags_the_nearest_thumb_and_keeps_its_thumbs_apart() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-audio");
    assert_eq!(text(&rt, "band-text").as_deref(), Some("Band 200 to 2000 Hz"));
    let (low, high) = (find(&rt, "band-thumb-0").expect("low").rect, find(&rt, "band-thumb-1").expect("high").rect);
    assert!(low[0] < high[0], "the thumbs sit at their values: {low:?} {high:?}");
    let track = find(&rt, "band-track").expect("track").rect;
    let (y, x0) = (track[1] + track[3] / 2.0, track[0]);
    rt.pointer_down(x0 + track[2] * 0.5, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x0 + track[2] * 0.8, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x0 + track[2] * 0.8, y);
    settle(&mut rt);
    assert_eq!(text(&rt, "band-text").as_deref(), Some("Band 200 to 4000 Hz"), "the nearest thumb, the high one, moved");
    rt.pointer_down(x0 + track[2] * 0.06, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x0 + track[2], y);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x0 + track[2], y);
    settle(&mut rt);
    assert_eq!(text(&rt, "band-text").as_deref(), Some("Band 4500 to 5000 Hz"), "the low one pushed the high one to the end");
    tap(&mut rt, "band-thumb-0");
    key(&mut rt, Key::Home);
    assert_eq!(text(&rt, "band-text").as_deref(), Some("Band 0 to 5000 Hz"), "Home sends it to the start");
}

#[test]
fn the_dialog_is_modal_and_escape_dismisses_it() {
    let mut rt = runtime();
    tap(&mut rt, "save");
    assert!(find(&rt, "confirm-popup").is_some(), "the dialog opened");
    key(&mut rt, Key::Escape);
    assert!(find(&rt, "confirm-popup").is_none(), "escape closed it");
    tap(&mut rt, "save");
    let popup = find(&rt, "confirm-popup").expect("reopened").rect;
    assert!(popup[0] >= 0.0 && popup[0] + popup[2] <= 600.0, "centered in the window: {popup:?}");
    tap(&mut rt, "confirm-save");
    assert!(find(&rt, "confirm-popup").is_none());
    let save = find(&rt, "save").and_then(|e| e.label.or(e.text));
    assert!(rt.accessibility_json().to_string().contains("Save (1)"), "{save:?}");
}

#[test]
fn a_press_outside_the_dialog_closes_it() {
    let mut rt = runtime();
    tap(&mut rt, "save");
    let backdrop = find(&rt, "backdrop").expect("backdrop").rect;
    assert!(backdrop[2] >= 599.5 && backdrop[3] >= 519.5, "the backdrop covers the window: {backdrop:?}");
    rt.pointer_down(4.0, 4.0);
    rt.pointer_up(4.0, 4.0);
    settle(&mut rt);
    assert!(find(&rt, "confirm-popup").is_none(), "a press on the backdrop closed it");
}

#[test]
fn the_popover_anchors_below_its_trigger_and_closes() {
    let mut rt = runtime();
    tap(&mut rt, "info-trigger");
    let trigger = find(&rt, "info-trigger").expect("trigger").rect;
    let popup = find(&rt, "info-popup").expect("popup").rect;
    assert!(popup[1] >= trigger[1] + trigger[3] - 0.5 || popup[1] + popup[3] <= trigger[1] + 0.5, "anchored: {trigger:?} {popup:?}");
    tap(&mut rt, "info-close");
    assert!(find(&rt, "info-popup").is_none());
}

#[test]
fn the_tooltip_opens_above_its_trigger_after_the_pointer_rests_and_closes_when_it_leaves() {
    let mut rt = runtime();
    let (x, y) = rt.find("info-trigger").expect("trigger");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert!(find(&rt, "info-tooltip-popup").is_none(), "not before the delay");
    settle(&mut rt);
    let trigger = find(&rt, "info-trigger").expect("trigger").rect;
    let tip = find(&rt, "info-tooltip-popup").expect("the tooltip opened").rect;
    assert!(tip[1] + tip[3] <= trigger[1] + 0.5, "above the trigger: {trigger:?} {tip:?}");
    assert!(rt.accessibility_json().to_string().contains("What is this?"));
    rt.pointer_move(20.0, 500.0);
    settle(&mut rt);
    assert!(find(&rt, "info-tooltip-popup").is_none(), "closed once the pointer left");
}

#[test]
fn the_collapsible_shows_its_panel() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-about");
    // Kept mounted while closed, so it is there but takes no room.
    let open = |rt: &Runtime<EffectUi>| find(rt, "more-panel").is_some_and(|e| e.rect[3] > 0.0);
    assert!(!open(&rt));
    tap(&mut rt, "more-trigger");
    assert!(open(&rt));
    assert_eq!(text(&rt, "more-text").as_deref(), Some("Rendered by Rune, driven by Effect."));
}
