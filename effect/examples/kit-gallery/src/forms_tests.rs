use rune::{Key, KeyEvent, Mods, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

fn typed(rt: &mut Runtime<EffectUi>, s: &str) {
    rt.key(KeyEvent { key: Key::Text(s.into()), mods: Mods::default() });
    settle(rt);
}

/// Scrolls the page until `key` is inside the window.
fn reveal(rt: &mut Runtime<EffectUi>, key: &str) {
    for _ in 0..20 {
        let rect = find(rt, key).unwrap_or_else(|| panic!("no element `{key}`")).rect;
        if rect[1] + rect[3] <= 500.0 {
            return;
        }
        rt.wheel(300.0, 300.0, -80.0);
        settle(rt);
    }
}

fn forms() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-forms");
    rt
}

#[test]
fn the_field_shows_its_error_while_the_email_is_invalid_and_the_form_saves() {
    let mut rt = forms();
    assert!(find(&rt, "email-error").is_none());
    tap(&mut rt, "email");
    assert!(find(&rt, "email").is_some_and(|e| e.focused), "the input takes focus");
    typed(&mut rt, "ada");
    assert_eq!(text(&rt, "email-error").as_deref(), Some("An email address has an @."));
    assert!(find(&rt, "email-error").is_some_and(|e| e.role == "alert"));
    typed(&mut rt, "@example.com");
    assert!(find(&rt, "email-error").is_none(), "valid again");
    key(&mut rt, Key::Enter);
    assert_eq!(text(&rt, "saved").as_deref(), Some("Saved email=ada@example.com quantity=1"), "a disabled note is left out");
    tap(&mut rt, "gift");
    tap(&mut rt, "save-form");
    assert_eq!(text(&rt, "saved").as_deref(), Some("Saved email=ada@example.com gift=on note= quantity=1"));
}

#[test]
fn the_fieldset_disables_its_fields_until_the_switch_is_on() {
    let mut rt = forms();
    assert_eq!(text(&rt, "note-state").as_deref(), Some("Turn on gift shipping to add a note"));
    tap(&mut rt, "gift");
    assert_eq!(text(&rt, "note-state").as_deref(), Some("Shown on the packing slip"));
}

#[test]
fn the_number_field_steps_with_buttons_and_arrow_keys_and_clamps() {
    let mut rt = forms();
    tap(&mut rt, "quantity-inc");
    assert_eq!(text(&rt, "quantity-state").as_deref(), Some("Ordering 2"));
    tap(&mut rt, "quantity");
    key(&mut rt, Key::Up);
    assert_eq!(text(&rt, "quantity-state").as_deref(), Some("Ordering 3"));
    key(&mut rt, Key::PageUp);
    assert_eq!(text(&rt, "quantity-state").as_deref(), Some("Ordering 9"));
    key(&mut rt, Key::Up);
    assert_eq!(text(&rt, "quantity-state").as_deref(), Some("Ordering 9"), "clamped at max");
    tap(&mut rt, "quantity-dec");
    assert_eq!(text(&rt, "quantity-state").as_deref(), Some("Ordering 8"));
    tap(&mut rt, "quantity");
    key(&mut rt, Key::Home);
    assert_eq!(text(&rt, "quantity-state").as_deref(), Some("Ordering 1"), "Home goes to the minimum");
}

#[test]
fn the_price_field_writes_and_reads_euros_as_german_does() {
    let mut rt = forms();
    reveal(&mut rt, "price-state");
    assert_eq!(text(&rt, "price").as_deref(), Some("1.234,50\u{a0}€"));
    tap(&mut rt, "price-inc");
    assert_eq!(text(&rt, "price-state").as_deref(), Some("Stored as 1235"));
    assert_eq!(text(&rt, "price").as_deref(), Some("1.235,00\u{a0}€"));
    tap(&mut rt, "price");
    rt.key(KeyEvent { key: Key::Command('a'), mods: Mods { cmd: true, ..Mods::default() } });
    settle(&mut rt);
    for c in ["1", "2", ",", "5"] {
        typed(&mut rt, c);
    }
    assert_eq!(text(&rt, "price-state").as_deref(), Some("Stored as 12.5"), "the comma is the decimal separator");
    typed(&mut rt, "x");
    assert_eq!(text(&rt, "price").as_deref(), Some("12,5"), "a letter is refused");
    typed(&mut rt, ",");
    assert_eq!(text(&rt, "price").as_deref(), Some("12,5"), "so is a second decimal separator");
    key(&mut rt, Key::Up);
    assert_eq!(text(&rt, "price-state").as_deref(), Some("Stored as 13"));
    assert_eq!(text(&rt, "price").as_deref(), Some("13,00\u{a0}€"), "a step shows the value in the format");
}

#[test]
fn the_code_field_moves_to_the_next_slot_as_digits_arrive() {
    let mut rt = forms();
    reveal(&mut rt, "code-state");
    tap(&mut rt, "code");
    assert!(find(&rt, "code").is_some_and(|e| e.focused), "the first slot takes focus");
    typed(&mut rt, "1");
    assert_eq!(text(&rt, "code-state").as_deref(), Some("1 of 6"));
    assert!(find(&rt, "code-1").is_some_and(|e| e.focused), "focus moved on");
    for d in ["2", "3"] {
        typed(&mut rt, d);
    }
    assert_eq!(text(&rt, "code-state").as_deref(), Some("3 of 6"));
    assert!(find(&rt, "code-3").is_some_and(|e| e.focused), "focus followed the digits");
    typed(&mut rt, "x");
    assert_eq!(text(&rt, "code-state").as_deref(), Some("3 of 6"), "a letter is rejected");
    for d in ["4", "5", "6"] {
        typed(&mut rt, d);
    }
    assert_eq!(text(&rt, "code-state").as_deref(), Some("Code complete"));
}

#[test]
fn an_invalid_email_is_refused_before_submit() {
    let mut rt = forms();
    tap(&mut rt, "email");
    typed(&mut rt, "ada");
    key(&mut rt, Key::Enter);
    assert_eq!(text(&rt, "saved").as_deref(), Some("Not saved"));
}
