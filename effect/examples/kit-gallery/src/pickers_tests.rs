use rune::{Key, KeyEvent, Mods, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

fn pickers() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-pickers");
    rt
}

fn typed(rt: &mut Runtime<EffectUi>, s: &str) {
    rt.key(KeyEvent { key: Key::Text(s.into()), mods: Mods::default() });
    settle(rt);
}

fn focused(rt: &Runtime<EffectUi>, key: &str) -> bool {
    find(rt, key).is_some_and(|e| e.focused)
}

#[test]
fn the_select_opens_on_its_selection_and_picks_with_the_keyboard() {
    let mut rt = pickers();
    tap(&mut rt, "theme");
    let trigger = find(&rt, "theme").expect("trigger").rect;
    let list = find(&rt, "theme-list").expect("the list opened").rect;
    assert!(list[1] >= trigger[1] + trigger[3] - 0.5, "below its trigger: {trigger:?} {list:?}");
    assert!(focused(&rt, "theme-list-system"), "the selected item takes focus");
    key(&mut rt, Key::Down);
    assert!(focused(&rt, "theme-list-light"), "Down moves through the list");
    key(&mut rt, Key::Down);
    key(&mut rt, Key::Enter);
    assert!(find(&rt, "theme-list").is_none(), "picking closes the list");
    assert_eq!(text(&rt, "theme-state").as_deref(), Some("Theme: dark"));
    tap(&mut rt, "theme");
    assert!(focused(&rt, "theme-list-dark"), "reopens on the new selection");
    key(&mut rt, Key::Escape);
    assert!(find(&rt, "theme-list").is_none(), "Escape closes it");
}

#[test]
fn the_combobox_filters_highlights_and_picks_while_focus_stays_in_the_input() {
    let mut rt = pickers();
    tap(&mut rt, "language");
    typed(&mut rt, "ru");
    assert!(find(&rt, "language-list-rust").is_some());
    assert!(find(&rt, "language-list-go").is_none(), "filtered out");
    assert!(focused(&rt, "language"), "focus stays in the input");
    key(&mut rt, Key::Enter);
    assert_eq!(text(&rt, "language-state").as_deref(), Some("Language: rust"));
    assert!(find(&rt, "language-list").is_none());
    assert!(focused(&rt, "language"), "the input keeps focus after a pick");
    key(&mut rt, Key::Down);
    assert!(find(&rt, "language-list").is_some(), "Down opens the list");
    tap(&mut rt, "language-clear");
    assert_eq!(text(&rt, "language-state").as_deref(), Some("Language: none"));
}

#[test]
fn the_autocomplete_suggests_and_fills_the_input() {
    let mut rt = pickers();
    tap(&mut rt, "city");
    typed(&mut rt, "Be");
    assert!(find(&rt, "city-list-Berlin").is_some() && find(&rt, "city-list-Bern").is_some());
    assert!(find(&rt, "city-list-Paris").is_none());
    tap(&mut rt, "city-list-Bern");
    assert_eq!(text(&rt, "city-state").as_deref(), Some("Going to Bern"));
    assert!(find(&rt, "city-list").is_none());
}

#[test]
fn the_autocomplete_matches_without_accents_or_case() {
    let mut rt = pickers();
    tap(&mut rt, "city");
    typed(&mut rt, "MA");
    assert!(find(&rt, "city-list-Madrid").is_some() && find(&rt, "city-list-M_laga").is_some(), "á matches a");
    for c in ["l", "a", "g"] {
        typed(&mut rt, c);
    }
    assert!(find(&rt, "city-list-Madrid").is_none());
    tap(&mut rt, "city-list-M_laga");
    assert_eq!(text(&rt, "city-state").as_deref(), Some("Going to Málaga"));
}
