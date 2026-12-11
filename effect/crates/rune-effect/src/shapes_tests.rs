use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::check;
use crate::tests::runtime;

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

const CHECK: &str = r#"<svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6" fill="none" stroke="currentColor" stroke-width="2"/></svg>"#;

#[test]
fn icons_take_svg_markup_and_size() {
    let rt = runtime(&format!(
        r#"el(1, "icon", 0, {{ id: "check", src: {CHECK:?}, size: 20, color: "accent", label: "Done" }}, []);
        el(2, "icon", 0, {{ id: "frag", src: '<path d="M0 0h16v16H0z"/>', viewBox: 16, iconStroke: 1.5 }}, []);
        el(3, "icon", 0, {{ id: "none", size: 12 }}, []);"#
    ));
    let check = info(&rt, "check");
    assert_eq!(check.rect[2..], [20.0, 20.0]);
    assert_eq!(info(&rt, "frag").rect[2..], [16.0, 16.0], "16 points by default");
    assert_eq!(info(&rt, "none").rect[2..], [12.0, 12.0], "an icon without a picture keeps its room");
    assert!(rt.accessibility_json().to_string().contains("Done"));
}

#[test]
fn shapes_draw_paths_points_and_rects() {
    let rt = runtime(
        r##"el(1, "shape", 0, { id: "chart", w: 200, h: 100, viewBox: [10, 5], trim: [0, 0.5], paths: [
            { d: "M0 5 L5 0 L10 5", stroke: "accent", width: 2, cap: "butt" },
            { points: [[0, 0], [10, 0], [10, 5]], fill: "#ff000080" },
            { rect: [1, 1, 3, 2], radius: 1, fill: "card", stroke: "separator", width: 1 },
            { d: "M0 0 H10 V5 H0 Z M2 1 H8 V4 H2 Z", fill: "text", rule: "evenodd" }
          ] }, []);"##,
    );
    let chart = info(&rt, "chart");
    assert_eq!(chart.rect[2..], [200.0, 100.0]);
    assert_eq!(chart.role, "image");
}

#[test]
fn shape_pieces_are_checked() {
    let piece = |fields: Vec<(&'static str, Data)>| Data::List(vec![Data::map(fields)]);
    assert_eq!(check(Prop::Paths, &piece(vec![("d", Data::str("M0 0 L1 1")), ("stroke", Data::str("accent"))])), Ok(()));
    assert!(check(Prop::Paths, &piece(vec![("stroke", Data::str("accent"))])).is_err(), "no geometry");
    assert!(check(Prop::Paths, &piece(vec![("d", Data::str("M0 0")), ("rect", Data::List(vec![Data::Num(0.0); 4]))])).is_err(), "two geometries");
    assert!(check(Prop::Paths, &piece(vec![("d", Data::str("M0 0")), ("glow", Data::Bool(true))])).is_err());
    assert!(check(Prop::Paths, &Data::List((0..300).map(|_| Data::map([("d", Data::str("M0 0"))])).collect())).is_err(), "too many pieces");
    assert!(check(Prop::ViewBox, &Data::Num(0.0)).is_err());
    assert!(check(Prop::Trim, &Data::str("half")).is_err());
}

#[test]
fn crisp_pieces_fill_without_antialiasing() {
    let rt = runtime(
        r##"el(1, "shape", 0, { id: "bars", w: 40, h: 40, paths: [
          { rect: [0, 0, 10, 40], fill: "accent", crisp: true },
          { d: "M20 0h10v40h-10z", fill: "#ff0000", crisp: true },
          { points: [[32, 0], [40, 0], [40, 40]], fill: "#00ff00", crisp: false }
        ] }, []);"##,
    );
    assert_eq!(info(&rt, "bars").rect[2..], [40.0, 40.0]);
    assert!(check(Prop::Paths, &Data::List(vec![Data::map([("rect", Data::List(vec![Data::Num(0.0); 4])), ("crisp", Data::str("yes"))])])).is_err());
}

#[test]
fn strokes_take_square_caps_joins_and_dashes() {
    let rt = runtime(
        r##"el(1, "shape", 0, { id: "dashed", w: 60, h: 40, paths: [
          { d: "M0 20 H60", stroke: "accent", width: 2, cap: "square", dash: [6, 3], dashOffset: 1 },
          { points: [[0, 0], [30, 30], [60, 0]], stroke: "text", width: 3, join: "miter", miterLimit: 8 },
          { rect: [2, 2, 20, 10], stroke: "separator", width: 1, join: "bevel", dash: [2] }
        ] }, []);"##,
    );
    assert_eq!(info(&rt, "dashed").rect[2..], [60.0, 40.0]);
    let piece = |fields: Vec<(&'static str, Data)>| Data::List(vec![Data::map(fields)]);
    let d = || ("d", Data::str("M0 0 L4 4"));
    assert_eq!(check(Prop::Paths, &piece(vec![d(), ("join", Data::str("round")), ("dash", Data::List(vec![Data::Num(1.0); 32]))])), Ok(()));
    assert!(check(Prop::Paths, &piece(vec![d(), ("join", Data::str("sharp"))])).is_err());
    assert!(check(Prop::Paths, &piece(vec![d(), ("dash", Data::List(vec![Data::Num(-1.0)]))])).is_err());
    assert!(check(Prop::Paths, &piece(vec![d(), ("dash", Data::List(vec![Data::Num(1.0); 33]))])).is_err());
    assert!(check(Prop::Paths, &piece(vec![d(), ("miterLimit", Data::Num(0.5))])).is_err());
}
