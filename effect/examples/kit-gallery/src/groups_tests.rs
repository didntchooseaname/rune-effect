use rune::Key;

use crate::tests::{find, key, runtime, tap, text};

#[test]
fn the_accordion_opens_one_answer_at_a_time() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-groups");
    assert_eq!(text(&rt, "faq-shipping-answer").as_deref(), Some("Three to five days."));
    tap(&mut rt, "faq-returns");
    assert!(find(&rt, "faq-shipping-answer").is_none(), "opening one closes the other");
    assert_eq!(text(&rt, "faq-returns-answer").as_deref(), Some("Within thirty days, unused."));
    assert_eq!(find(&rt, "faq-returns").map(|e| e.role), Some("button"));
    tap(&mut rt, "faq-returns");
    assert!(find(&rt, "faq-returns-answer").is_none(), "pressing the open item closes it");
}

#[test]
fn toolbar_buttons_press_and_arrow_keys_move_among_them() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-groups");
    tap(&mut rt, "format-bold");
    assert_eq!(text(&rt, "format-status").as_deref(), Some("Applied bold, aligned left"));
    assert!(find(&rt, "format-bold").is_some_and(|e| e.focused));
    key(&mut rt, Key::Right);
    assert!(find(&rt, "format-italic").is_some_and(|e| e.focused), "Right moves to the next item");
    key(&mut rt, Key::Right);
    assert!(find(&rt, "format-strike").is_some_and(|e| e.focused), "a disabled item stays reachable");
    tap(&mut rt, "align-center");
    assert_eq!(text(&rt, "format-status").as_deref(), Some("Applied bold, aligned center"));
    tap(&mut rt, "align-center");
    assert_eq!(text(&rt, "format-status").as_deref(), Some("Applied bold, aligned nowhere"));
}

#[test]
fn the_parent_checkbox_ticks_all_none_and_restores_the_mix() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-groups");
    tap(&mut rt, "topping-olives");
    assert_eq!(text(&rt, "toppings-status").as_deref(), Some("With cheese, olives"));
    tap(&mut rt, "toppings-all");
    assert_eq!(text(&rt, "toppings-status").as_deref(), Some("With cheese, olives, basil"));
    tap(&mut rt, "toppings-all");
    assert_eq!(text(&rt, "toppings-status").as_deref(), Some("No toppings"));
    tap(&mut rt, "toppings-all");
    assert_eq!(text(&rt, "toppings-status").as_deref(), Some("With cheese, olives"));
}
