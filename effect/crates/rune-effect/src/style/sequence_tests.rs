use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::check;
use crate::tests::runtime;

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

fn beat(at: f64, pose: Vec<(&'static str, Data)>) -> Data {
    let mut fields = vec![("at", Data::Num(at))];
    fields.extend(pose);
    Data::map(fields)
}

fn track(beats: Vec<Data>) -> Data {
    Data::map([("beats", Data::List(beats))])
}

#[test]
fn keyframe_tracks_are_checked_before_rune_takes_them() {
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let two = || vec![beat(0.0, vec![("opacity", Data::Num(0.4))]), beat(0.4, vec![("scale", Data::Num(1.1)), ("easing", Data::str("linear"))])];
    good(Prop::Sequence, track(two()));
    good(Prop::Sequence, Data::map([("beats", Data::List(two())), ("mode", Data::str("repeat")), ("delay", Data::Num(0.2)), ("fps", Data::Num(30.0))]));
    bad(Prop::Sequence, track(vec![beat(0.0, vec![])]));
    bad(Prop::Sequence, track(vec![beat(0.1, vec![]), beat(0.4, vec![])]));
    bad(Prop::Sequence, track(vec![beat(0.0, vec![]), beat(0.4, vec![]), beat(0.2, vec![])]));
    bad(Prop::Sequence, track(vec![beat(0.0, vec![("scale", Data::Num(-1.0))]), beat(0.4, vec![])]));
    bad(Prop::Sequence, track(vec![beat(0.0, vec![("easing", Data::str("bouncy"))]), beat(0.4, vec![])]));
    bad(Prop::Sequence, track(vec![beat(0.0, vec![("translate", Data::Num(3.0))]), beat(0.4, vec![])]));
    bad(Prop::Sequence, Data::map([("beats", Data::List(two())), ("mode", Data::str("forever"))]));
    bad(Prop::Sequence, Data::map([("beats", Data::List(two())), ("delay", Data::Num(-1.0))]));
    bad(Prop::Sequence, track((0..65).map(|i| beat(f64::from(i), vec![])).collect()));
    let cubic = Data::List(vec![Data::Num(0.4), Data::Num(0.0), Data::Num(0.2), Data::Num(1.0)]);
    good(Prop::ShadowSequence, track(vec![beat(0.0, vec![("blur", Data::Num(2.0))]), beat(0.6, vec![("blur", Data::Num(12.0)), ("alpha", Data::Num(0.5)), ("easing", cubic)])]));
    bad(Prop::ShadowSequence, track(vec![beat(0.0, vec![("blur", Data::Num(-2.0))]), beat(0.6, vec![])]));
    let outside = Data::List(vec![Data::Num(1.4), Data::Num(0.0), Data::Num(0.2), Data::Num(1.0)]);
    bad(Prop::ShadowSequence, track(vec![beat(0.0, vec![]), beat(0.6, vec![("easing", outside)])]));
}

#[test]
fn keyframe_tracks_play_on_their_elements() {
    let rt = runtime(
        r#"el(1, "view", 0, { id: "pulse", w: 20, h: 20, sequence: { beats: [{ at: 0, opacity: 0.4, scale: 0.9, rotate: 10 }, { at: 0.4, translate: [0, 4], easing: "ease-out" }], mode: "repeat" } }, []);
        el(2, "view", 0, { id: "ring", w: 20, h: 20, shadow: { blur: 4, color: "accent" }, shadowSequence: { beats: [{ at: 0, blur: 4 }, { at: 0.5, blur: 12, alpha: 0.4, easing: [0.4, 0, 0.2, 1] }], mode: "release", delay: 0.1 } }, []);"#,
    );
    assert!(info(&rt, "pulse").loop_phase.is_some(), "the sequence runs on the loop clock");
    assert_eq!(info(&rt, "ring").rect[2], 20.0);
}
