use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::check;
use crate::tests::{runtime, settle};

fn nums(n: &[f64]) -> Data {
    Data::List(n.iter().map(|n| Data::Num(*n)).collect())
}

#[test]
fn transforms_draw_without_moving_layout() {
    let mut rt = runtime(
        r##"el(1, "row", 0, { gap: 4 }, []);
        el(2, "view", 1, { id: "mirrored", w: 40, h: 20, fill: "accent", scaleXY: [-1, 1], origin: [0.5, 0.5] }, []);
        el(3, "view", 1, { id: "slanted", w: 40, h: 20, fill: "accent", skew: [12, 0] }, []);
        el(4, "view", 1, { id: "matrix", w: 40, h: 20, fill: "accent", transformMatrix: [1, 0, 0.2, 1, 4, 0] }, []);
        el(5, "view", 1, { id: "card", w: 40, h: 20, fill: "accent", rotateY: 30, perspective: 600, motion: { rotateY: "spring:0.3" } }, []);
        el(6, "view", 1, { id: "zoomed", w: 40, h: 20, scale: 2, scaleMode: "screen-units", pixelSnapOffset: false }, []);
        el(7, "view", 1, { id: "flip", w: 40, h: 20, fill: "accent" }, []);
        el(8, "view", 6, { id: "pin", w: 10, h: 10, fill: "accent", screenBox: true, origin: [0, 0] }, []);
        r.live(7, P.liveRotateY, 45);
        r.live(7, P.liveMotionBlur, [6, 0]);"##,
    );
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    let laid = |key: &str| rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).map(|e| e.target[0]);
    let start = laid("mirrored").expect("laid out");
    for (i, key) in ["mirrored", "slanted", "matrix", "card", "zoomed", "flip"].into_iter().enumerate() {
        assert_eq!(laid(key), Some(start + i as f32 * 44.0), "{key} keeps its place in the row");
    }
}

#[test]
fn transform_values_are_checked() {
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::ScaleXY, nums(&[-1.0, 2.0]));
    bad(Prop::ScaleXY, Data::Num(2.0));
    good(Prop::Skew, Data::Num(10.0));
    good(Prop::Skew, nums(&[10.0, -5.0]));
    bad(Prop::Skew, Data::Num(90.0));
    good(Prop::TransformMatrix, nums(&[1.0, 0.0, 0.0, 1.0, 0.0, 0.0]));
    bad(Prop::TransformMatrix, nums(&[1.0, 0.0, 0.0, 1.0]));
    good(Prop::RotateY, Data::Num(-180.0));
    good(Prop::Motion, Data::map([("rotateY", Data::str("spring:0.3"))]));
    good(Prop::LiveRotateY, Data::Num(30.0));
    bad(Prop::RotateY, Data::str("45deg"));
    good(Prop::Perspective, Data::Num(800.0));
    bad(Prop::Perspective, Data::Num(0.0));
    good(Prop::ScaleMode, Data::str("screen-units"));
    bad(Prop::ScaleMode, Data::str("screen"));
    bad(Prop::NonScalingStrokes, Data::Num(1.0));
    good(Prop::ScreenText, Data::Bool(true));
    good(Prop::ScreenBox, Data::Bool(false));
    bad(Prop::ScreenBox, Data::str("yes"));
}
