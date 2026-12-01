use rune::{Key, KeyEvent, Mods, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

fn dates() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-dates");
    rt
}

fn focused(rt: &Runtime<EffectUi>, key: &str) -> bool {
    find(rt, key).is_some_and(|e| e.focused)
}

fn typed(rt: &mut Runtime<EffectUi>, s: &str) {
    rt.key(KeyEvent { key: Key::Text(s.into()), mods: Mods::default() });
    settle(rt);
}

/// Wheels the page until `key` is inside the window.
fn reveal(rt: &mut Runtime<EffectUi>, key: &str) {
    for _ in 0..40 {
        let r = find(rt, key).unwrap_or_else(|| panic!("no `{key}`")).rect;
        if r[1] >= 0.0 && r[1] + r[3] <= 500.0 {
            return;
        }
        rt.wheel(300.0, 40.0, if r[1] < 0.0 { 80.0 } else { -80.0 });
        settle(rt);
    }
    panic!("`{key}` never came into view");
}

#[test]
fn pressing_a_day_picks_it_and_the_grid_reads_as_one() {
    let mut rt = dates();
    assert_eq!(text(&rt, "cal-state").as_deref(), Some("Picked: none"));
    reveal(&mut rt, "cal-day-2026-12-15");
    tap(&mut rt, "cal-day-2026-12-15");
    assert_eq!(text(&rt, "cal-state").as_deref(), Some("Picked: 2026-12-15"));
    assert!(find(&rt, "cal-grid-0").is_some_and(|e| e.role == "grid"));
    let day = find(&rt, "cal-day-2026-12-15").expect("day");
    assert_eq!(day.label.as_deref(), Some("Tuesday, December 15, 2026"));
    let a11y = rt.accessibility_json().to_string();
    assert!(a11y.contains(r#""name":"Tuesday, December 15, 2026","role":"grid-cell","states":["selected"]"#), "{a11y}");
    assert!(a11y.contains(r#""key":"cal-day-2026-12-25","name":"Friday, December 25, 2026","role":"button","states":["disabled"]"#), "{a11y}");
    tap(&mut rt, "cal-day-2026-12-25");
    assert_eq!(text(&rt, "cal-state").as_deref(), Some("Picked: 2026-12-15"), "an unavailable day isn't picked");
}

#[test]
fn arrow_keys_and_page_keys_move_focus_through_the_grid() {
    let mut rt = dates();
    reveal(&mut rt, "cal-day-2026-12-15");
    tap(&mut rt, "cal-day-2026-12-15");
    assert!(focused(&rt, "cal-day-2026-12-15"), "a pressed day takes focus");
    key(&mut rt, Key::Right);
    assert!(focused(&rt, "cal-day-2026-12-16"), "Right moves a day");
    key(&mut rt, Key::Down);
    assert!(focused(&rt, "cal-day-2026-12-23"), "Down moves a week");
    key(&mut rt, Key::Home);
    assert!(focused(&rt, "cal-day-2026-12-20"), "Home goes to the start of the week");
    key(&mut rt, Key::PageDown);
    assert_eq!(text(&rt, "cal-heading-0").as_deref(), Some("January 2027"));
    assert!(focused(&rt, "cal-day-2027-01-20"), "PageDown moves a month and shows it");
    key(&mut rt, Key::Up);
    key(&mut rt, Key::Enter);
    assert_eq!(text(&rt, "cal-state").as_deref(), Some("Picked: 2027-01-13"), "Return picks the focused day");
}

#[test]
fn tab_enters_the_grid_on_the_selected_day() {
    let mut rt = dates();
    reveal(&mut rt, "cal-day-2026-12-09");
    tap(&mut rt, "cal-day-2026-12-09");
    tap(&mut rt, "cal-next");
    tap(&mut rt, "cal-prev");
    assert!(focused(&rt, "cal-prev"));
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Tab);
    assert!(focused(&rt, "cal-day-2026-12-09"), "the grid's one Tab stop is the picked day");
}

#[test]
fn the_picker_opens_on_a_day_picks_with_the_keyboard_and_closes() {
    let mut rt = dates();
    reveal(&mut rt, "trip-trigger");
    let trigger = find(&rt, "trip-trigger").expect("trigger").rect;
    assert!(find(&rt, "trip-positioner").is_none());
    tap(&mut rt, "trip-trigger");
    assert!(find(&rt, "trip-positioner").is_some(), "the popup opened");
    assert_eq!(find(&rt, "trip-trigger").map(|e| e.rect), Some(trigger), "the page stays scrolled");
    assert!(focused(&rt, "trip-calendar-day-2026-12-01"), "opening focuses today");
    key(&mut rt, Key::Right);
    assert!(focused(&rt, "trip-calendar-day-2026-12-02"));
    key(&mut rt, Key::Enter);
    assert!(find(&rt, "trip-positioner").is_none(), "a pick closes the popup");
    assert_eq!(text(&rt, "trip-state").as_deref(), Some("Departure: 2026-12-02"));
    assert_eq!(text(&rt, "trip-date").as_deref(), Some("12/02/2026"));
    assert!(focused(&rt, "trip-trigger"), "focus goes back to the trigger");
    tap(&mut rt, "trip-trigger");
    assert!(focused(&rt, "trip-calendar-day-2026-12-02"), "reopens on the picked day");
    key(&mut rt, Key::Escape);
    assert!(find(&rt, "trip-positioner").is_none(), "Escape closes it");
    assert!(focused(&rt, "trip-trigger"));
}

#[test]
fn the_range_calendar_picks_a_stay_and_the_fields_commit_typed_text() {
    let mut rt = dates();
    reveal(&mut rt, "stay-day-2026-12-14");
    tap(&mut rt, "stay-day-2026-12-14");
    tap(&mut rt, "stay-day-2026-12-10");
    assert_eq!(text(&rt, "stay-state").as_deref(), Some("Stay: 2026-12-10 to 2026-12-14"));
    reveal(&mut rt, "due");
    assert_eq!(text(&rt, "due").as_deref(), Some("12/18/2026"));
    tap(&mut rt, "due");
    key(&mut rt, Key::End);
    for _ in 0..4 {
        key(&mut rt, Key::Backspace);
    }
    typed(&mut rt, "2027");
    key(&mut rt, Key::Enter);
    assert_eq!(text(&rt, "fields-state").as_deref(), Some("Due 2027-12-18 at 09:30"));
    tap(&mut rt, "start");
    key(&mut rt, Key::End);
    for _ in 0..8 {
        key(&mut rt, Key::Backspace);
    }
    typed(&mut rt, "14:45");
    key(&mut rt, Key::Enter);
    assert_eq!(text(&rt, "fields-state").as_deref(), Some("Due 2027-12-18 at 14:45"));
    assert!(text(&rt, "start").is_some_and(|t| t.starts_with("2:45")), "{:?}", text(&rt, "start"));
}
