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
