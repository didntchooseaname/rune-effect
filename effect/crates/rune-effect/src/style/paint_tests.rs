use rune::Cursor;
use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::check;
use crate::tests::{runtime, settle};

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

const PAINTED: &str = r##"
el(1, "col", 0, { gap: 4 }, []);
el(2, "view", 1, { id: "sides", w: 60, h: 20, borderWidth: [0, 0, 2, 0], border: "#ff0000" }, []);
el(3, "view", 1, { id: "corners", w: 60, h: 20, corners: [8, 8, 0, 0], continuousCorners: true, fill: "card" }, []);
el(4, "view", 1, { id: "glow", w: 60, h: 20, gradient: ["#ff0000", [0.8, "#0000ff"]], angle: 90,
  shadow: [{ y: 1, blur: 2 }, { y: 8, blur: 24, spread: -4, color: "#00000040" }] }, []);
el(5, "view", 1, { id: "ring", w: 60, h: 60, gradient: ["accent", "white"], conic: 45, cx: 0.5, cy: 0.5 }, []);
el(6, "view", 1, { id: "dashed", w: 60, h: 20, border: "accent", borderDash: [4, 2, 1] }, []);
el(7, "view", 1, { id: "soft", w: 60, h: 20, blur: 3, brightness: 1.2, layerOpacity: 0.5 }, []);
el(8, "view", 1, { id: "frosted", w: 60, h: 20, backdropBlur: 12, material: { kind: "glass", tint: "accent", saturation: 1.6 } }, []);
el(9, "view", 1, { id: "clipped", w: 60, h: 20, clip: [4, 4, 0, 0], clipFade: [0, 0, 12, 0] }, []);
el(10, "view", 1, { id: "shaded", w: 60, h: 20, fill: "accent", shader: "@fragment fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> { return rune_sample(in.uv) * rune_param(0u); }", shaderParams: [0.5], shaderClock: true }, []);
el(11, "view", 1, { id: "dimmed", w: 60, h: 20, dim: 0.4 }, []);
el(12, "view", 11, { id: "inside", w: 10, h: 10, fill: "accent" }, []);
el(13, "view", 1, { id: "lifted", w: 60, h: 20, fill: "accent", shadow: [{ y: 4, blur: 8, color: "#00000066", drop: true }, { y: 1, blur: 2 }] }, []);
el(14, "view", 1, { id: "textured", w: 60, h: 20, shader: "@fragment fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> { return rune_tex0(in.uv) * rune_tex1(in.uv).a; }", shaderTextures: [png, { src: png, fit: "cover" }] }, []);
"##;

#[test]
fn paint_props_build_the_element_they_describe() {
    let rt = runtime(PAINTED);
    let sides = info(&rt, "sides");
    assert_eq!(sides.border_color, rune::color::hex("#ff0000"));
    let soft = info(&rt, "soft");
    assert_eq!((soft.blur, soft.layer_opacity), (3.0, 0.5));
    assert_eq!(info(&rt, "frosted").backdrop_blur, 12.0);
    assert!(info(&rt, "clipped").clips);
    assert!(info(&rt, "corners").radius > 0.0, "the corners round it");
    for key in ["glow", "ring", "dashed", "shaded", "inside", "lifted", "textured"] {
        assert_eq!(info(&rt, key).rect[2], if key == "inside" { 10.0 } else { 60.0 }, "{key} lays out");
    }
}

#[test]
fn paint_values_are_checked_before_they_reach_the_tree() {
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::BorderWidth, Data::List(vec![Data::Num(1.0), Data::Num(0.0), Data::Num(1.0), Data::Num(0.0)]));
    bad(Prop::BorderWidth, Data::List(vec![Data::Num(1.0), Data::Num(-1.0), Data::Num(1.0), Data::Num(0.0)]));
    bad(Prop::Gradient, Data::List(vec![Data::Num(1.0)]));
    bad(Prop::Gradient, Data::List((0..17).map(|_| Data::str("accent")).collect()));
    bad(Prop::Shadow, Data::map([("depth", Data::Num(2.0))]));
    bad(Prop::Material, Data::str("velvet"));
    good(Prop::Material, Data::str("sidebar"));
    bad(Prop::ShaderParams, Data::List((0..65).map(|_| Data::Num(1.0)).collect()));
    bad(Prop::Shader, Data::str(""));
    let png = || Data::str("icons/mark.png");
    good(Prop::ShaderTextures, Data::List(vec![png(), Data::map([("src", png()), ("fit", Data::str("contain"))])]));
    bad(Prop::ShaderTextures, Data::List((0..5).map(|_| png()).collect()));
    bad(Prop::ShaderTextures, Data::List(vec![Data::map([("src", png()), ("fit", Data::str("stretch"))])]));
    bad(Prop::ShaderTextures, Data::List(vec![Data::map([("fit", Data::str("cover"))])]));
    good(Prop::Shadow, Data::map([("blur", Data::Num(8.0)), ("drop", Data::Bool(true))]));
    bad(Prop::StuckShadow, Data::map([("blur", Data::Num(8.0)), ("drop", Data::Bool(true))]));
    bad(Prop::Cursor, Data::str("hand"));
    good(Prop::Cursor, Data::str("zoom-in"));
    bad(Prop::Cursor, Data::map([("png", Data::str("not bytes"))]));
}

#[test]
fn a_cursor_shows_over_its_element() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "zoom", w: 50, h: 50, cursor: "zoom-in", hit: true }, []);
        el(2, "view", 0, { id: "resize", w: 50, h: 50, cursor: "col-resize" }, ["press"]);
        el(3, "view", 0, { id: "custom", w: 50, h: 50, cursor: { png, hot: [1, 1] }, hit: true }, []);"#,
    );
    let (x, y) = rt.find("zoom").expect("zoom");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert_eq!(rt.cursor(), Cursor::ZoomIn);
    let (x, y) = rt.find("resize").expect("resize");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert_eq!(rt.cursor(), Cursor::ResizeColumn);
    let (x, y) = rt.find("custom").expect("custom");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert!(matches!(rt.cursor(), Cursor::Image(_)), "an app's own picture");
}

#[test]
fn hover_and_press_looks_follow_the_pointer() {
    let mut rt = runtime(
        r##"el(1, "row", 0, { id: "card", w: 80, h: 40, fill: "card", hoverFill: "#ff0000", pressScale: 0.9, pressOffset: [0, 1], hoverGroup: true }, []);
        el(2, "view", 1, { id: "badge", w: 10, h: 10, fill: "accent", revealOnHover: true }, []);"##,
    );
    let (x, y) = rt.find("card").expect("card");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert!(info(&rt, "card").hover > 0.0, "hovered");
}

#[test]
fn linear_fades_borders_in_layout_and_tiled_pictures_build() {
    let rt = runtime(
        r##"el(1, "col", 0, {}, []);
        el(2, "view", 1, { id: "faded", w: 60, h: 20, clipFadeLinear: [0, 8, 0, 8] }, []);
        el(3, "col", 1, { id: "boxed", w: 60, borderWidth: 4, border: "#ff0000", borderLayout: true }, []);
        el(4, "view", 3, { id: "inside", w: 10, h: 10 }, []);
        el(5, "image", 1, { id: "tiled", w: 40, h: 40, src: png, tile: [2, 3] }, []);
        el(6, "image", 1, { id: "mirrored", w: 40, h: 40, src: png, imageWrap: { rect: [4, 4, 8, 12], mode: "mirror" } }, []);"##,
    );
    assert!(info(&rt, "faded").clips, "a linear fade clips");
    assert_eq!(info(&rt, "inside").rect[1], info(&rt, "boxed").rect[1] + 4.0, "the border takes room");
    assert_eq!(info(&rt, "tiled").rect[2], 40.0);
    assert_eq!(info(&rt, "mirrored").rect[2], 40.0);
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    bad(Prop::ClipFadeLinear, Data::Num(4.0));
    bad(Prop::Tile, Data::List(vec![Data::Num(0.0), Data::Num(3.0)]));
    bad(Prop::ImageWrap, Data::map([("rect", Data::List(vec![Data::Num(0.0); 4]))]));
    bad(Prop::ImageWrap, Data::map([("rect", Data::List(vec![Data::Num(1.0); 4])), ("mode", Data::str("clamp"))]));
}

#[test]
fn hover_group_variants_build_and_are_checked() {
    let rt = runtime(
        r#"el(1, "row", 0, { id: "row", w: 80, h: 40, hoverGroupPointer: true, hoverTransitionWithin: ["ease-out:0.1", "instant"], hoverTracksBounds: true }, ["hover"]);
        el(2, "view", 1, { id: "chevron", w: 10, h: 10, groupOpacity: [0, 1], groupFocusWithin: "row", groupTransition: 0.15 }, []);"#,
    );
    assert_eq!(info(&rt, "chevron").rect[2], 10.0);
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    bad(Prop::GroupFocusWithin, Data::str(""));
    bad(Prop::GroupTransition, Data::str("sometimes"));
    bad(Prop::HoverGroupPointer, Data::Num(1.0));
}

#[test]
fn axis_clips_outside_shadows_and_hover_shapes_build_and_are_checked() {
    let rt = runtime(
        r##"el(1, "col", 0, { gap: 4 }, []);
        el(2, "view", 1, { id: "across", w: 60, h: 20, clip: "x" }, []);
        el(3, "view", 1, { id: "faded", w: 60, h: 20, clipFadeX: [8, 16] }, []);
        el(4, "view", 1, { id: "ramp", w: 60, h: 20, clipFadeXLinear: 12 }, []);
        el(5, "view", 1, { id: "lifted", w: 60, h: 20, fill: "#ffffff80", shadow: { y: 4, blur: 12 }, shadowOutside: true }, []);
        el(6, "view", 1, { id: "chip", w: 60, h: 20, radius: 4, hoverScale: 1.05, hoverRadius: 10, hoverGroup: true }, ["hover"]);
        el(7, "view", 6, { id: "dot", w: 10, h: 10, hoverGroupScale: 1.2, hoverGroupRadius: 5 }, []);"##,
    );
    for key in ["across", "faded", "ramp"] {
        assert!(info(&rt, key).clips, "{key} clips");
    }
    assert_eq!(info(&rt, "lifted").rect[2], 60.0);
    assert_eq!(info(&rt, "dot").rect[2], 10.0);
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::Clip, Data::str("y"));
    bad(Prop::Clip, Data::str("z"));
    good(Prop::ClipFadeX, Data::Num(6.0));
    bad(Prop::ClipFadeX, Data::List(vec![Data::Num(6.0); 4]));
    bad(Prop::ShadowOutside, Data::str("yes"));
    bad(Prop::HoverScale, Data::Num(0.0));
    bad(Prop::HoverRadius, Data::Num(-2.0));
    good(Prop::HoverGroupRadius, Data::Num(0.0));
}
