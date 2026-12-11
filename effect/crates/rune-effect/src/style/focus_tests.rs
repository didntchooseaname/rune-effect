use rune::{Key, KeyEvent, Mods, PointerButton};

use crate::tests::{js, last, runtime, settle};

fn focused(rt: &rune::Runtime<crate::EffectUi>) -> Vec<String> {
    rt.elements().into_iter().filter(|e| e.focused).filter_map(|e| e.key).collect()
}

fn key(rt: &mut rune::Runtime<crate::EffectUi>, key: Key) {
    rt.key(KeyEvent { key, mods: Mods::default() });
    settle(rt);
}

fn count(rt: &rune::Runtime<crate::EffectUi>, event: &str) -> String {
    js(rt, &format!("log.filter((e) => e.event === {event:?}).length"))
}

#[test]
fn tab_index_orders_tab_stops() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "a", w: 20, h: 20, focusable: true, tabIndex: 2 }, []);
        el(2, "view", 0, { id: "b", w: 20, h: 20, focusable: true, tabIndex: 1 }, []);"#,
    );
    key(&mut rt, Key::Tab);
    assert_eq!(focused(&rt), ["b"]);
    key(&mut rt, Key::Tab);
    assert_eq!(focused(&rt), ["a"]);
}

#[test]
fn focus_within_reports_focus_entering_and_leaving_a_group() {
    let mut rt = runtime(
        r#"el(1, "col", 0, { id: "group", w: 100, focusWithinRing: { width: 1, offset: -1, color: "accent", flat: true } }, ["focuswithin"]);
        el(2, "view", 1, { id: "inner", w: 20, h: 20, focusable: true, focusRing: { width: 2, color: "accent", radius: 6 } }, []);
        el(3, "view", 0, { id: "outer", w: 20, h: 20, focusable: true, focusRing: false }, []);"#,
    );
    key(&mut rt, Key::Tab);
    assert_eq!(js(&rt, &last("focuswithin", "inside")), "true");
    key(&mut rt, Key::Tab);
    assert_eq!(focused(&rt), ["outer"]);
    assert_eq!(js(&rt, &last("focuswithin", "inside")), "false");
}

#[test]
fn key_capture_hears_keys_before_the_focused_child() {
    let mut rt = runtime(
        r#"el(1, "col", 0, { id: "shell", w: 100, keyCapture: true }, ["keydown"]);
        el(2, "view", 1, { id: "child", w: 20, h: 20, focusable: true }, ["keydown"]);
        r.register((id, event, payload) => { log.push({ id, event, payload }); return id === 1 && payload.key === "Escape" ? 3 : 1 });"#,
    );
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Escape);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'keydown').map((e) => e.id).join(',')"), "1", "the shell took it first");
}

#[test]
fn double_middle_and_pointer_moves_reach_their_handlers() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "pad", w: 100, h: 100, dragThreshold: 6, pressOnDown: false }, ["press", "doublepress", "middlepress", "pointermove"]);"#);
    let (x, y) = rt.find("pad").expect("pad");
    for _ in 0..2 {
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(count(&rt, "doublepress"), "1");
    rt.button_down(x, y, PointerButton::Middle);
    rt.button_up(x, y, PointerButton::Middle);
    settle(&mut rt);
    assert_eq!(count(&rt, "middlepress"), "1");
    rt.pointer_move(x + 10.0, y + 5.0);
    settle(&mut rt);
    let [left, top, _, _] = crate::tests::rect(&rt, "pad");
    assert_eq!(js(&rt, &last("pointermove", "x")), (x + 10.0 - left).to_string());
    assert_eq!(js(&rt, &last("pointermove", "windowY")), (y + 5.0).to_string());
    assert_eq!(js(&rt, &last("pointermove", "y")), (y + 5.0 - top).to_string());
}

#[test]
fn a_default_button_takes_return_from_a_field() {
    let mut rt = runtime(
        r#"el(1, "input", 0, { id: "field", w: 100 }, []);
        el(2, "view", 0, { id: "ok", w: 40, h: 20, role: "button", label: "OK", defaultButton: true }, ["press"]);"#,
    );
    let (x, y) = rt.find("field").expect("field");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    key(&mut rt, Key::Enter);
    assert_eq!(count(&rt, "press"), "1");
}

#[test]
fn modal_options_tune_how_a_modal_dismisses() {
    for (extra, want) in [("", "1"), (", modalClickOutside: false", "0")] {
        let mut rt = runtime(&format!(
            r#"el(1, "view", 0, {{ id: "page", w: 200, h: 100 }}, []);
            el(2, "col", 0, {{ id: "sheet", w: 100, h: 50, layer: true, at: [250, 250], modal: true, modalWheelOutside: true, modalSecondaryRepost: true{extra} }}, ["dismiss"]);"#
        ));
        let (x, y) = rt.find("page").expect("page");
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        settle(&mut rt);
        assert_eq!(count(&rt, "dismiss"), want, "{extra}");
    }
}

#[test]
fn modal_options_are_checked() {
    use crate::protocol::Prop;
    use rune_effect_js::Data;
    let good = |p: Prop, v: Data| assert_eq!(crate::style::check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(crate::style::check(p, &v).is_err(), "{} took {v:?}", p.name());
    good(Prop::ModalScope, Data::str("pane"));
    bad(Prop::ModalScope, Data::Num(1.0));
    good(Prop::WheelDismissBelow, Data::Bool(true));
    bad(Prop::ModalClickOutside, Data::str("no"));
}

#[test]
fn tab_and_press_focus_options_build() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "refresh", w: 40, h: 20, focusable: true, tabAlways: true, focusOnPress: true, controlClickPresses: true }, ["press"]);
        el(2, "view", 0, { id: "off", w: 40, h: 20, role: "checkbox", disabled: true, noDisabledCursor: true }, []);"#,
    );
    let (x, y) = rt.find("refresh").expect("refresh");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(count(&rt, "press"), "1");
    assert_eq!(focused(&rt), ["refresh"], "a press focuses it");
}

#[test]
fn focus_follows_false_moves_focus_among_tabs_without_pressing_them() {
    for (manual, presses) in [("", "1"), (", focusFollows: false", "0")] {
        let mut rt = runtime(&format!(
            r#"el(1, "row", 0, {{ id: "tabs", role: "tablist", focusGroup: true{manual} }}, []);
            el(2, "view", 1, {{ id: "a", w: 40, h: 20, role: "tab", label: "A", focusable: true }}, ["press"]);
            el(3, "view", 1, {{ id: "b", w: 40, h: 20, role: "tab", label: "B", focusable: true }}, ["press"]);"#
        ));
        key(&mut rt, Key::Tab);
        assert_eq!(focused(&rt), ["a"]);
        key(&mut rt, Key::Right);
        assert_eq!(focused(&rt), ["b"]);
        assert_eq!(count(&rt, "press"), presses, "{manual}");
    }
    let mut rt = runtime(
        r#"el(1, "row", 0, { id: "tabs", role: "tablist", focusGroup: true, focusFollows: false }, []);
        el(2, "view", 1, { id: "a", w: 40, h: 20, role: "tab", label: "A", focusable: true }, ["press"]);"#,
    );
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Enter);
    assert_eq!(count(&rt, "press"), "1", "Return activates the focused tab");
}

#[test]
fn f6_enters_a_landmark_on_its_entry_control() {
    for (entry, want) in [("", "tools"), (", landmarkEntry: true", "compose")] {
        let mut rt = runtime(&format!(
            r#"el(1, "col", 0, {{ id: "pane", role: "main", label: "Messages", w: 200, h: 100 }}, []);
            el(2, "view", 1, {{ id: "tools", w: 40, h: 20, role: "button", label: "Tools", focusable: true }}, []);
            el(3, "view", 1, {{ id: "compose", w: 40, h: 20, role: "button", label: "Compose", focusable: true{entry} }}, []);"#
        ));
        key(&mut rt, Key::Function(6));
        assert_eq!(focused(&rt), [want], "{entry}");
    }
    assert!(crate::style::check(crate::protocol::Prop::LandmarkEntry, &rune_effect_js::Data::str("yes")).is_err());
}
