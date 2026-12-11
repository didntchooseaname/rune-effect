use rune::ColorMatrix;
use rune_effect_js::Data;

use super::{color_filter, mask, motion_blur};
use crate::protocol::Prop;
use crate::style::check;
use crate::tests::runtime;

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

fn nums(n: &[f64]) -> Data {
    Data::List(n.iter().map(|n| Data::Num(*n)).collect())
}

#[test]
fn filters_build_the_elements_they_describe() {
    let rt = runtime(
        r##"el(1, "col", 0, { gap: 4 }, []);
        el(2, "view", 1, { id: "gray", w: 40, h: 20, fill: "accent", colorFilter: [{ grayscale: 1 }, { hueRotate: 90 }] }, []);
        el(3, "view", 1, { id: "blend", w: 40, h: 20, fill: "accent", blendMode: "multiply" }, []);
        el(4, "view", 1, { id: "glass", w: 40, h: 20, backdropBlur: { blur: 18, colorFilter: { saturate: 1.8 } } }, []);
        el(5, "view", 1, { id: "masked", w: 40, h: 20, fill: "accent", mask: { stops: [1, [0.6, 1], [1, 0]], angle: 90 } }, []);
        el(6, "view", 1, { id: "edges", w: 40, h: 20, fill: "accent", mask: { fadeY: [0.1, 0.2] } }, []);
        el(7, "view", 1, { id: "smear", w: 40, h: 20, fill: "accent", motionBlur: { x: 12, angle: 10, smooth: true } }, []);
        el(8, "view", 1, { id: "auto", w: 40, h: 20, fill: "accent", motionBlur: "auto" }, []);"##,
    );
    assert_eq!(info(&rt, "glass").backdrop_blur, 18.0);
    for key in ["gray", "blend", "masked", "edges", "smear", "auto"] {
        assert_eq!(info(&rt, key).rect[2], 40.0, "{key} lays out");
    }
}

#[test]
fn a_filter_chain_runs_in_order() {
    let chain = Data::List(vec![Data::map([("grayscale", Data::Num(1.0))]), Data::map([("invert", Data::Num(1.0))])]);
    assert_eq!(color_filter(&chain), Some(ColorMatrix::grayscale(1.0).then(ColorMatrix::invert(1.0))));
    let matrix = Data::map([("matrix", nums(&[1., 0., 0., 0., 0., 0., 1., 0., 0., 0., 0., 0., 1., 0., 0., 0., 0., 0., 1., 0.]))]);
    assert_eq!(color_filter(&matrix), Some(ColorMatrix::IDENTITY));
    let Some(super::Mask::FadeX(fade)) = mask(&Data::map([("fadeX", nums(&[0.1, 0.25]))])) else { panic!("a side fade") };
    assert_eq!(fade, [0.1, 0.25]);
    let blur = motion_blur(&Data::map([("x", Data::Num(8.0)), ("y", Data::Num(-2.0))])).expect("a smear");
    assert_eq!(blur.displacement(), [8.0, -2.0]);
}

#[test]
fn filter_values_are_checked() {
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::ColorFilter, Data::map([("sepia", Data::Num(0.5))]));
    good(Prop::ColorFilter, Data::map([("luminanceToAlpha", Data::Bool(true))]));
    bad(Prop::ColorFilter, Data::map([("sepia", Data::Num(0.5)), ("invert", Data::Num(1.0))]));
    bad(Prop::ColorFilter, Data::map([("blur", Data::Num(2.0))]));
    bad(Prop::ColorFilter, Data::map([("matrix", nums(&[1.0; 19]))]));
    bad(Prop::ColorFilter, Data::List(vec![Data::map([("grayscale", Data::Num(1.0))]); 33]));
    good(Prop::BlendMode, Data::str("plus-lighter"));
    bad(Prop::BlendMode, Data::str("overlay"));
    good(Prop::BackdropBlur, Data::Num(12.0));
    good(Prop::BackdropBlur, Data::map([("blur", Data::Num(12.0)), ("colorFilter", Data::map([("contrast", Data::Num(1.2))]))]));
    bad(Prop::BackdropBlur, Data::Num(-1.0));
    bad(Prop::BackdropBlur, Data::map([("blur", Data::Num(12.0)), ("tint", Data::str("accent"))]));
    good(Prop::Mask, Data::map([("stops", nums(&[1.0, 0.0]))]));
    bad(Prop::Mask, Data::map([("stops", nums(&[1.0; 17]))]));
    bad(Prop::Mask, Data::map([("fadeX", nums(&[0.1]))]));
    good(Prop::MotionBlur, Data::str("auto"));
    good(Prop::MotionBlur, Data::map([("kind", Data::str("velocity")), ("x", Data::Num(300.0)), ("shutterAngle", Data::Num(90.0))]));
    bad(Prop::MotionBlur, Data::map([("kind", Data::str("radial"))]));
    bad(Prop::MotionBlur, Data::map([("speed", Data::Num(1.0))]));
    good(Prop::LiveMotionBlur, nums(&[4.0, 0.0, 10.0, 0.1]));
    bad(Prop::LiveMotionBlur, nums(&[4.0, 0.0, 10.0]));
}
