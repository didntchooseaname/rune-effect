use rune::{ScrollSnapAxis, ScrollSnapType};
use rune_effect_js::Data;

use super::{snap_type, stop_at};
use crate::protocol::Prop;
use crate::style::check;

#[test]
fn snap_types_read_as_css_writes_them() {
    assert_eq!(snap_type("none"), Some(ScrollSnapType::None));
    assert_eq!(snap_type("x"), Some(ScrollSnapType::Proximity(ScrollSnapAxis::X)));
    assert_eq!(snap_type("y mandatory"), Some(ScrollSnapType::Mandatory(ScrollSnapAxis::Y)));
    assert_eq!(snap_type("both proximity"), Some(ScrollSnapType::Proximity(ScrollSnapAxis::Both)));
    assert_eq!(snap_type("y always"), None);
    assert_eq!(snap_type("y mandatory extra"), None);
    assert_eq!(snap_type(""), None);
}

#[test]
fn snap_props_check_their_values() {
    assert!(check(Prop::ScrollSnap, &Data::str("x mandatory")).is_ok());
    assert!(check(Prop::ScrollSnap, &Data::Bool(true)).is_err());
    assert!(check(Prop::ScrollSnapAlign, &Data::str("center")).is_ok());
    assert!(check(Prop::ScrollSnapAlign, &Data::List(vec![Data::str("start"), Data::str("end")])).is_ok());
    assert!(check(Prop::ScrollSnapAlign, &Data::str("middle")).is_err());
    assert!(check(Prop::ScrollSnapStop, &Data::str("always")).is_ok());
    assert!(check(Prop::ScrollPadding, &Data::Num(12.0)).is_ok());
    assert!(check(Prop::ScrollSnapMargin, &Data::List(vec![Data::Num(1.0), Data::Num(2.0), Data::Num(3.0), Data::Num(-4.0)])).is_ok());
    assert!(check(Prop::ScrollPadding, &Data::List(vec![Data::Num(1.0)])).is_err());
    assert!(check(Prop::FreezeWhileSelected, &Data::Bool(true)).is_ok());
}

#[test]
fn stick_bottom_stops_at_an_id_and_an_offset() {
    assert_eq!(stop_at(&Data::str("reply")), Some(("reply".to_owned(), 0.0)));
    let v = Data::map([("id", Data::str("reply")), ("offset", Data::Num(16.0))]);
    assert_eq!(stop_at(&v), Some(("reply".to_owned(), 16.0)));
    assert_eq!(stop_at(&Data::map([("offset", Data::Num(16.0))])), None);
    assert!(check(Prop::StickBottomStopAt, &Data::Num(3.0)).is_err());
}
