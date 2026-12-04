use rune_effect_js::Data;

use super::{Effect, Input, Kind, Point, State, kind, step};

fn run(k: &Kind, inputs: &[Input]) -> Vec<Vec<Effect>> {
    let mut state = State::Idle;
    inputs.iter().map(|i| step(k, &mut state, *i).into_iter().collect()).collect()
}

fn down(x: f32) -> Input {
    Input::Down { at: Point { x, w: 100.0, h: 10.0, ..Point::default() }, grab: [0.0, 40.0] }
}

fn moved(x: f32, dy: f32) -> Input {
    Input::Move(Point { x, y: 5.0, w: 100.0, h: 30.0, dx: 0.0, dy, rtl: false })
}

fn map(fields: &[(&'static str, Data)]) -> Data {
    Data::map(fields.iter().cloned())
}

#[test]
fn the_props_name_a_gesture() {
    let steps = map(&[("axis", Data::str("x")), ("steps", Data::Num(10.0))]);
    assert!(matches!(kind(&steps), Some(Kind::Steps { steps: 10.0, .. })));
    let follow = map(&[("axis", Data::str("y")), ("follow", Data::List(vec![Data::Num(0.0), Data::Num(f64::INFINITY)]))]);
    assert!(matches!(kind(&follow), Some(Kind::Follow { min: 0.0, max: f32::INFINITY, slop: 4.0, .. })));
    assert_eq!(kind(&map(&[])), None);
}

#[test]
fn a_slider_reports_only_a_new_step() {
    let k = Kind::Steps { axis: super::Axis::X, steps: 10.0 };
    let out = run(&k, &[down(21.0), moved(22.0, 0.0), moved(26.0, 0.0), moved(29.0, 0.0), Input::Up]);
    assert_eq!(out, vec![vec![Effect::Report], vec![], vec![Effect::Report], vec![], vec![Effect::Report]]);
}

#[test]
fn a_row_reports_past_the_slop_then_each_row_it_crosses() {
    let k = Kind::Unit { axis: super::Axis::Y, slop: 4.0 };
    let out = run(&k, &[down(0.0), moved(0.0, 2.0), moved(0.0, 5.0), moved(0.0, 14.0), moved(0.0, 16.0), moved(0.0, 44.0), Input::Up]);
    let reported: Vec<bool> = out.iter().map(|e| e.contains(&Effect::Report)).collect();
    assert_eq!(reported, [true, false, true, false, true, false, true]);
}

#[test]
fn a_panel_follows_the_travel_and_reports_its_start_and_end() {
    let k = Kind::Follow { axis: super::Axis::Y, min: 0.0, max: 100.0, slop: 4.0 };
    let out = run(&k, &[down(0.0), moved(0.0, -10.0), moved(0.0, 6.0), moved(0.0, 160.0), Input::Up]);
    assert_eq!(out[1], vec![Effect::Follow([0.0, 0.0])], "it moves toward its edge only");
    assert_eq!(out[2], vec![Effect::Report, Effect::Follow([0.0, 6.0])]);
    assert_eq!(out[3], vec![Effect::Follow([0.0, 100.0])]);
    assert_eq!(out[4], vec![Effect::Follow([0.0, 0.0]), Effect::Report]);
}

#[test]
fn a_thumb_scrolls_from_where_the_viewport_stood() {
    let k = Kind::Scroll { axis: super::Axis::Y, viewport: "viewport".into(), ratio: 4.0 };
    let out = run(&k, &[down(0.0), moved(0.0, 25.0), Input::Up]);
    assert_eq!(out, vec![vec![Effect::Report], vec![Effect::ScrollTo([0.0, 140.0])], vec![Effect::Report]]);
}
