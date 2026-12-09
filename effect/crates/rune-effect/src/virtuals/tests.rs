use rune::ScrollPos;
use rune::machine::Seq;
use rune_effect_js::Data;

use super::motion::{self, Effect, Event, Motion};
use super::window::{Axis, ask};
use super::{Shape, Virtuals, with_anchor};

#[test]
fn asks_for_a_viewport_either_side_and_again_only_past_half_of_one() {
    assert_eq!(ask(&(0..5), 1000, 2, &(0..10)), None);
    assert_eq!(ask(&(4..9), 1000, 2, &(0..12)), Some(0..16));
    assert_eq!(ask(&(500..505), 1000, 2, &(0..16)), Some(493..512));
    assert_eq!(ask(&(995..1000), 1000, 2, &(493..512)), Some(988..1000));
    assert_eq!(ask(&(0..0), 0, 2, &(0..10)), Some(0..0));
    assert_eq!(ask(&(0..0), 0, 2, &(0..0)), None);
}

#[test]
fn finds_the_visible_items_of_fixed_and_listed_sizes() {
    let even = Axis { count: 50, size: 80.0, sizes: None };
    assert_eq!(even.visible(800.0, 240.0), 10..13);
    let listed = Axis { count: 4, size: 10.0, sizes: Some(vec![10.0, 30.0, 10.0, 50.0]) };
    assert_eq!(listed.visible(15.0, 20.0), 1..2);
    assert_eq!(listed.visible(0.0, 1000.0), 0..4);
}

#[test]
fn scrolling_ends_once_the_list_holds_still() {
    let (mut seq, mut m) = (Seq::default(), Motion::Still);
    let effects: Vec<_> = motion::step(&mut seq, &mut m, Event::Moved { now: 1.0 }).into_iter().collect();
    assert_eq!(effects, vec![Effect::Report, Effect::WakeAt(1.0 + motion::STILL_AFTER)]);
    let Motion::Scrolling { attempt: first, .. } = m else { panic!("scrolling") };
    let effects: Vec<_> = motion::step(&mut seq, &mut m, Event::Moved { now: 1.1 }).into_iter().collect();
    assert_eq!(effects, vec![Effect::WakeAt(1.1 + motion::STILL_AFTER)]);
    assert!(motion::step(&mut seq, &mut m, Event::Due { attempt: first, now: 2.0 }).is_empty(), "a stale timer");
    let Motion::Scrolling { attempt, .. } = m else { panic!("scrolling") };
    assert!(motion::step(&mut seq, &mut m, Event::Due { attempt, now: 1.2 }).is_empty(), "too soon");
    let effects: Vec<_> = motion::step(&mut seq, &mut m, Event::Due { attempt, now: 1.3 }).into_iter().collect();
    assert_eq!(effects, vec![Effect::Report]);
    assert_eq!(m, Motion::Still);
}

fn field(d: &Data, k: &str) -> f64 {
    match d.get(k) {
        Some(Data::Num(n)) => *n,
        Some(Data::Bool(b)) => f64::from(u8::from(*b)),
        other => panic!("{k}: {other:?}"),
    }
}

fn pos(y: f32) -> ScrollPos {
    let mut p = ScrollPos::default();
    (p.offset, p.max, p.viewport) = ([0.0, y], [0.0, 1900.0], [200.0, 100.0]);
    p
}

#[test]
fn a_list_hears_of_new_rows_and_of_what_shows_only_when_they_change() {
    let mut v = Virtuals::default();
    v.configure(7, Shape { count: 100, overscan: 2, held: 0..10, ..Shape::default() });
    assert!(v.take(0.0).0.is_empty(), "nothing shows yet");
    v.visible(7, 0..5);
    v.scrolled(7, &pos(0.0));
    let (out, _) = v.take(0.0);
    let [(7, p)] = out.as_slice() else { panic!("{out:?}") };
    assert_eq!((field(p, "start"), field(p, "end"), field(p, "first"), field(p, "last")), (0.0, 10.0, 0.0, 4.0));
    assert_eq!((field(p, "atStart"), field(p, "atEnd"), field(p, "changed")), (1.0, 0.0, 1.0));
    assert!(v.take(0.1).0.is_empty(), "nothing changed");
    v.scrolled(7, &pos(500.0));
    v.visible(7, 25..30);
    let (out, wake) = v.take(0.2);
    let p = &out[0].1;
    assert_eq!((field(p, "start"), field(p, "end"), field(p, "first"), field(p, "scrolling")), (18.0, 37.0, 25.0, 1.0));
    assert_eq!(wake, Some(0.2 + motion::STILL_AFTER));
    let (out, wake) = v.take(0.5);
    assert_eq!(field(&out[0].1, "scrolling"), 0.0);
    assert_eq!(wake, None);
    v.scrolled(7, &pos(1900.0));
    v.visible(7, 95..100);
    let p = v.take(0.6).0.remove(0).1;
    assert_eq!((field(&p, "atEnd"), field(&p, "end")), (1.0, 100.0));
}

#[test]
fn a_grid_finds_its_columns_from_the_offset() {
    let mut v = Virtuals::default();
    let columns = Some((Axis { count: 50, size: 80.0, sizes: None }, 0, 0..3));
    v.configure(3, Shape { count: 100, overscan: 0, held: 0..4, columns, ..Shape::default() });
    v.visible(3, 20..23);
    let mut p = ScrollPos::default();
    (p.offset, p.max, p.viewport) = ([800.0, 600.0], [3760.0, 2910.0], [240.0, 90.0]);
    v.scrolled(3, &p);
    let (out, _) = v.take(0.0);
    let columns = out[0].1.get("columns").expect("columns");
    assert_eq!((field(columns, "first"), field(columns, "last"), field(columns, "start"), field(columns, "end")), (10.0, 12.0, 7.0, 16.0));
    assert_eq!(field(columns, "firstOffset"), 0.0);
    p.offset = [830.0, 600.0];
    v.scrolled(3, &p);
    let (out, _) = v.take(0.1);
    let columns = out[0].1.get("columns").expect("columns");
    assert_eq!((field(columns, "first"), field(columns, "firstOffset")), (10.0, 30.0), "30 points into column 10");
}

#[test]
fn listed_sizes_place_each_item() {
    let listed = Axis { count: 4, size: 10.0, sizes: Some(vec![10.0, 30.0, 10.0, 50.0]) };
    assert_eq!((listed.start(0), listed.start(2), listed.start(9)), (0.0, 40.0, 100.0));
    assert_eq!(Axis { count: 50, size: 80.0, sizes: None }.start(3), 240.0);
}

#[test]
fn the_anchor_on_the_first_row_says_how_far_the_viewport_is_into_it() {
    let payload = || Data::map([("first", Data::Num(2.0)), ("firstOffset", Data::Num(0.0))]);
    let into = |p: Data| field(&p, "firstOffset");
    assert_eq!(into(with_anchor(payload(), "2", Some(("2".into(), -15.0)))), 15.0);
    assert_eq!(into(with_anchor(payload(), "2", Some(("3".into(), 5.0)))), 0.0, "another row's anchor");
    assert_eq!(into(with_anchor(payload(), "2", None)), 0.0);
    let bare = with_anchor(Data::map([("first", Data::Num(0.0))]), "0", Some(("0".into(), 8.0)));
    assert_eq!(into(bare), -8.0, "a list below the viewport's start");
}
