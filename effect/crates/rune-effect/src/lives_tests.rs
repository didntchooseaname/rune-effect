use rune_effect_js::Data;

use super::{Change, Lives};
use crate::protocol::Prop;

#[test]
fn a_value_binds_once_then_only_moves() {
    let mut lives = Lives::default();
    assert_eq!(lives.set(1, Prop::Opacity, &Data::Num(0.5)), Ok(Change::Bound));
    assert_eq!(lives.set(1, Prop::Opacity, &Data::Num(0.25)), Ok(Change::Moved));
    assert_eq!(lives.set(1, Prop::Opacity, &Data::Num(0.25)), Ok(Change::Same));
    assert_eq!(lives.get(1, Prop::Opacity), Some(Data::Num(0.25)));
    assert_eq!(lives.set(1, Prop::Opacity, &Data::Nil), Ok(Change::Removed));
    assert!(!lives.has(1, Prop::Opacity));
}

#[test]
fn translate_takes_a_point_and_rotate_degrees() {
    let mut lives = Lives::default();
    let point = Data::List(vec![Data::Num(3.0), Data::Num(-4.0)]);
    assert_eq!(lives.set(2, Prop::Translate, &point), Ok(Change::Bound));
    assert_eq!(lives.get(2, Prop::Translate), Some(point));
    assert!(lives.set(2, Prop::Translate, &Data::Num(1.0)).is_err());
    lives.set(2, Prop::Rotate, &Data::Num(90.0)).unwrap();
    assert_eq!(lives.get(2, Prop::Rotate), Some(Data::Num(90.0)));
    assert!(lives.set(2, Prop::Scale, &Data::Num(-1.0)).is_err());
}

#[test]
fn a_gesture_shares_the_translate_a_view_sets() {
    let mut lives = Lives::default();
    let (moved, bound) = lives.translate(3);
    assert!(bound);
    moved.set([0.0, 12.0]);
    assert_eq!(lives.get(3, Prop::Translate), Some(Data::List(vec![Data::Num(0.0), Data::Num(12.0)])));
    assert_eq!(lives.set(3, Prop::Translate, &Data::List(vec![Data::Num(0.0), Data::Num(0.0)])), Ok(Change::Moved));
    assert_eq!(moved.get(), [0.0, 0.0]);
    lives.forget(3);
    assert!(!lives.has(3, Prop::Translate));
}

#[test]
fn a_turn_about_y_takes_degrees_and_a_smear_two_or_four_numbers() {
    let mut lives = Lives::default();
    assert_eq!(lives.set(4, Prop::LiveRotateY, &Data::Num(90.0)), Ok(Change::Bound));
    assert_eq!(lives.get(4, Prop::LiveRotateY), Some(Data::Num(90.0)));
    let smear = Data::List(vec![Data::Num(12.0), Data::Num(0.0)]);
    assert_eq!(lives.set(4, Prop::LiveMotionBlur, &smear), Ok(Change::Bound));
    let full = Data::List([12.0, 0.0, 0.0, 0.0].map(Data::Num).to_vec());
    assert_eq!(lives.get(4, Prop::LiveMotionBlur), Some(full));
    let turning = Data::List([0.0, 0.0, 90.0, 0.25].map(Data::Num).to_vec());
    assert_eq!(lives.set(4, Prop::LiveMotionBlur, &turning), Ok(Change::Moved));
    assert_eq!(lives.get(4, Prop::LiveMotionBlur), Some(turning));
    assert!(lives.set(4, Prop::LiveMotionBlur, &Data::List(vec![Data::Num(1.0); 3])).is_err());
    assert!(lives.set(4, Prop::LiveRotateY, &Data::str("90")).is_err());
}
