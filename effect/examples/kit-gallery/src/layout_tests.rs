use rune::Key;

use crate::tests::{find, key, runtime, tap, text};

fn x_of(rt: &rune::Runtime<rune_effect::EffectUi>, key: &str) -> f32 {
    find(rt, key).unwrap_or_else(|| panic!("no element `{key}`")).rect[0]
}

#[test]
fn a_right_to_left_region_mirrors_its_rows_until_it_turns_left_to_right() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-layout");
    assert!(x_of(&rt, "direction-first") > x_of(&rt, "direction-second"), "the first child sits at the right");
    assert!(x_of(&rt, "flow-start") > x_of(&rt, "flow-end"));
    tap(&mut rt, "direction-toggle");
    assert!(x_of(&rt, "direction-first") < x_of(&rt, "direction-second"), "left to right again");
}

#[test]
fn a_right_to_left_slider_rises_with_the_left_arrow() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-layout");
    tap(&mut rt, "balance-thumb");
    key(&mut rt, Key::Left);
    assert_eq!(text(&rt, "balance-text").as_deref(), Some("Balance 60"));
    key(&mut rt, Key::Right);
    key(&mut rt, Key::Right);
    assert_eq!(text(&rt, "balance-text").as_deref(), Some("Balance 40"));
}

#[test]
fn arrow_keys_move_between_navigation_links_and_stop_at_the_ends() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-layout");
    tap(&mut rt, "section-overview");
    assert_eq!(text(&rt, "section-state").as_deref(), Some("Showing overview"));
    assert_eq!(find(&rt, "section-overview").map(|e| e.role), Some("link"));
    assert!(rt.accessibility_json().to_string().contains("\"page\""), "the current link is announced");
    key(&mut rt, Key::Right);
    assert!(find(&rt, "section-guides").is_some_and(|e| e.focused));
    key(&mut rt, Key::Right);
    key(&mut rt, Key::Right);
    assert!(find(&rt, "section-reference").is_some_and(|e| e.focused), "focus stops at the last link");
    key(&mut rt, Key::Left);
    assert!(find(&rt, "section-guides").is_some_and(|e| e.focused));
    key(&mut rt, Key::Down);
    assert!(find(&rt, "section-guides").is_some_and(|e| e.focused), "a horizontal list keeps Down to itself");
}

#[test]
fn the_keyboard_band_follows_the_software_keyboard() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-layout");
    assert_eq!(text(&rt, "keyboard-state").as_deref(), Some("No software keyboard"));
    rt.set_keyboard_inset(280.0);
    crate::tests::settle(&mut rt);
    assert_eq!(text(&rt, "keyboard-state").as_deref(), Some("The keyboard covers 280 points"));
    rt.set_keyboard_inset(0.0);
    crate::tests::settle(&mut rt);
    assert_eq!(text(&rt, "keyboard-state").as_deref(), Some("No software keyboard"));
}
