use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::check;
use crate::tests::runtime;

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

#[test]
fn motion_props_build_and_loops_run() {
    let rt = runtime(
        r#"el(1, "view", 0, { id: "spinner", w: 20, h: 20, loop: "spin:1", origin: [0.5, 0.5] }, []);
        el(2, "view", 0, { id: "card", w: 40, h: 20, offset: [0, 4], hoverTransition: ["ease-out:0.2", "instant"], pressTransition: "spring:0.3:0.1",
          spring: "0.35:0.1", bounce: 0.3, matched: "hero", matchedCrop: true, enterDelay: 0.05, timeScale: 1,
          motion: { opacity: 0.2, frame: "spring:0.4", blur: "instant" }, childExit: "fade slide-down:8" }, []);
        el(3, "view", 0, { id: "still", w: 40, h: 20, instant: true, loop: "blink:2:0.3", loopTimes: 1 }, []);"#,
    );
    assert!(info(&rt, "spinner").loop_phase.is_some(), "the spinner loops");
    assert_eq!(info(&rt, "card").rect[2], 40.0);
    assert_eq!(info(&rt, "still").rect[2], 40.0);
}

#[test]
fn motion_values_are_checked() {
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::Loop, Data::str("pulse:1:0.9:1.1"));
    bad(Prop::Loop, Data::str("wobble:1"));
    bad(Prop::Loop, Data::str("spin:-1"));
    good(Prop::HoverTransition, Data::List(vec![Data::Num(0.1), Data::str("instant")]));
    bad(Prop::HoverTransition, Data::str("sometimes"));
    bad(Prop::Spring, Data::str("0.3:2"));
    bad(Prop::Motion, Data::map([("colour", Data::Num(0.2))]));
    good(Prop::Motion, Data::map([("scale", Data::str("spring:0.3:0.2"))]));
    bad(Prop::ChildExit, Data::str("explode"));
    bad(Prop::Bounce, Data::Num(1.0));
    good(Prop::Loop, Data::str("spin:1:essential"));
    bad(Prop::Loop, Data::str("spin:1:essential:essential"));
}

#[test]
fn an_essential_loop_keeps_running_under_reduced_motion() {
    let body = r#"el(1, "view", 0, { id: "busy", w: 20, h: 20, loop: "spin:1:essential" }, []);
        el(2, "view", 0, { id: "calm", w: 20, h: 20, loop: "spin:1" }, []);"#;
    let mut app = crate::App::new("test", (400.0, 400.0), crate::tests::bundle(body));
    app.options = crate::Options { clock: crate::ClockMode::Manual, ..crate::Options::default() };
    let mut rt = rune::App::new(crate::spec(app)).headless_runtime((400.0, 400.0), rune::Env::new(false, 1.0));
    rt.set_system_reduced_motion(true);
    crate::tests::settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    assert!(info(&rt, "busy").loop_phase.is_some(), "it says work is going on");
    assert!(info(&rt, "calm").loop_phase.is_none(), "reduced motion leaves it out");
}

#[test]
fn travel_props_build_and_are_checked() {
    let rt = runtime(
        r#"el(1, "view", 0, { id: "pill", w: 40, h: 20, matched: "seg", matchedInPlace: true, holdLandingWidth: true, widthLeads: true, lead: ["0.3:0.1", "0.4"] }, []);"#,
    );
    assert_eq!(info(&rt, "pill").rect[2], 40.0);
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    bad(Prop::Lead, Data::str("0.3"));
    bad(Prop::Lead, Data::List(vec![Data::str("0.3"), Data::str("fast")]));
    bad(Prop::MatchedInPlace, Data::Num(1.0));
}

#[test]
fn proportional_and_reduced_curves_and_child_exit_motion_are_checked() {
    let rt = runtime(
        r#"el(1, "col", 0, { id: "list", w: 100, childExit: "fade", childExitMotion: "ease-out:0.2:proportional", hoverTransition: "ease:0.15:reduced" }, []);"#,
    );
    assert_eq!(info(&rt, "list").rect[2], 100.0);
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    good(Prop::ChildExitMotion, Data::str("linear:0.3:proportional:reduced"));
    good(Prop::HoverTransition, Data::str("spring:0.3:0.1:reduced"));
    bad(Prop::HoverTransition, Data::str("spring:0.3:proportional"));
    bad(Prop::ChildExitMotion, Data::str("wobble"));
}
