use rune::EscapeBand;
use rune_effect_js::Data;

use super::{escape_band, key_actions};
use crate::protocol::Prop;
use crate::style::check;

fn list(items: &[&str]) -> Data {
    Data::List(items.iter().map(|s| Data::str(s)).collect())
}

#[test]
fn press_props_take_seconds_and_points() {
    assert!(check(Prop::LongPressDelay, &Data::Num(0.8)).is_ok());
    assert!(check(Prop::LongPressDelay, &Data::Num(-1.0)).is_err());
    assert!(check(Prop::LongPressDelay, &Data::Num(600.0)).is_err());
    assert!(check(Prop::ClickSlop, &Data::Num(6.0)).is_ok());
    assert!(check(Prop::ClickSlop, &Data::str("far")).is_err());
    assert!(check(Prop::LongPressDrag, &Data::Bool(true)).is_ok());
}

#[test]
fn key_contexts_take_tags_and_values() {
    assert!(check(Prop::KeyContext, &Data::str("editor")).is_ok());
    assert!(check(Prop::KeyContext, &list(&["editor", "vim"])).is_ok());
    let kv = Data::map([("mode", Data::str("insert")), ("readonly", Data::Bool(false))]);
    assert!(check(Prop::KeyContext, &kv).is_ok());
    assert!(check(Prop::KeyContext, &Data::str("")).is_err());
    assert!(check(Prop::KeyContext, &Data::map([("mode", Data::Num(1.0))])).is_err());
    assert!(check(Prop::KeyActions, &list(&["save", "find"])).is_ok());
    assert!(check(Prop::KeyActions, &list(&["save", ""])).is_err());
    assert_eq!(key_actions(&list(&["save", "find"])), ["save", "find"]);
}

#[test]
fn escape_bands_are_named_or_ranked() {
    assert_eq!(escape_band(&Data::str("popover")), Some(EscapeBand::POPOVER));
    assert_eq!(escape_band(&Data::Num(250.0)).map(EscapeBand::rank), Some(250));
    assert_eq!(escape_band(&Data::Num(2.5)), None);
    assert!(check(Prop::EscapeBand, &Data::str("dialog")).is_err());
    assert!(check(Prop::OverlayTarget, &Data::str("popovers")).is_ok());
    assert!(check(Prop::Portal, &Data::Num(1.0)).is_err());
}
