use rune::Anim;
use rune_effect_js::Data;

use super::*;

fn env() -> Env {
    let text = rune::tok::type_::BODY;
    Env { dark: false, reduced_motion: false, increased_contrast: false, palette: crate::style::default_palette(), text, text_scale: 1.0 }
}

#[test]
fn transitions_parse_seconds_easings_and_springs() {
    assert_eq!(anim(&Data::str("instant")), Ok(Anim::INSTANT));
    assert_eq!(anim(&Data::Num(0.0)), Ok(Anim::INSTANT));
    assert!(anim(&Data::Num(0.2)).is_ok());
    assert!(anim(&Data::str("ease-out:0.3")).is_ok());
    assert!(anim(&Data::str("spring:0.4:0.2")).is_ok());
    assert!(anim(&Data::str("spring:0.4:1.2")).is_err(), "bounce stays below 1");
    assert!(anim(&Data::str("wobble:1")).is_err());
    assert!(anim(&Data::Num(-1.0)).is_err());
}

#[test]
fn curves_take_a_rest_threshold_and_a_completion_token() {
    let a = anim(&Data::str("spring:0.4:0.2:rest=0.5:done=7")).expect("a spring");
    assert_eq!(a.token, 7);
    let a = anim(&Data::str("ease-out:0.2:done=3:proportional")).expect("a tween");
    assert_eq!(a.token, 3);
    assert!(anim(&Data::str("ease:0.2:done=0")).is_err());
    assert!(anim(&Data::str("spring:0.4:rest=-1")).is_err());
}

#[test]
fn stops_spread_evenly_or_take_their_positions() {
    let even = Data::List(vec![Data::str("#000000"), Data::str("#ffffff"), Data::str("accent")]);
    assert!(is_stops(&even));
    let at: Vec<f32> = stops(&env(), &even).iter().map(|s| s.0).collect();
    assert_eq!(at, [0.0, 0.5, 1.0]);
    let placed = Data::List(vec![Data::List(vec![Data::Num(0.2), Data::str("#ff0000")])]);
    assert_eq!(stops(&env(), &placed)[0].0, 0.2);
    assert!(!is_stops(&Data::List(vec![Data::Num(1.0)])));
}

#[test]
fn shadows_read_css_fields_and_paint_the_first_on_top() {
    let s = Data::List(vec![
        Data::map([("y", Data::Num(1.0)), ("blur", Data::Num(2.0))]),
        Data::map([("y", Data::Num(8.0)), ("blur", Data::Num(24.0)), ("color", Data::str("#00000040")), ("inset", Data::Bool(false))]),
    ]);
    assert!(is_shadows(&s, false));
    let painted = shadows(&env(), &s);
    assert_eq!(painted.iter().map(|s| s.y).collect::<Vec<_>>(), [8.0, 1.0]);
    assert!(!is_shadow(&Data::map([("depth", Data::Num(1.0))]), false));
}

#[test]
fn a_drop_shadow_is_cast_from_what_the_element_draws() {
    let drop = Data::map([("y", Data::Num(4.0)), ("blur", Data::Num(8.0)), ("drop", Data::Bool(true))]);
    assert!(is_drop(&drop));
    assert!(is_shadows(&drop, true));
    assert!(!is_shadows(&drop, false), "a stuck shadow is a box shadow only");
    let spread = Data::map([("blur", Data::Num(8.0)), ("spread", Data::Num(2.0)), ("drop", Data::Bool(true))]);
    assert!(!is_shadows(&spread, true), "a drop shadow takes no spread");
    let boxed = Data::map([("spread", Data::Num(2.0)), ("drop", Data::Bool(false))]);
    assert!(is_shadows(&boxed, true));
    assert!(!is_drop(&boxed));
}

#[test]
fn offsets_convert_between_utf16_and_bytes() {
    let s = "a\u{e9}\u{1f600}b";
    assert_eq!(utf16_to_byte(s, 2), 3);
    assert_eq!(utf16_to_byte(s, 4), 7);
    assert_eq!(utf16_to_byte(s, 99), s.len());
    assert_eq!(byte_to_utf16(s, 7), 4);
}
