use rune::{Key, KeyEvent, Mods, PhysicalInput, PhysicalKeyCode, Runtime};

use crate::tests::{js, last, runtime, settle};
use crate::EffectUi;

fn f5(rt: &mut Runtime<EffectUi>, repeat: bool) {
    let mods = Mods::default();
    let press = PhysicalInput::Key { key: PhysicalKeyCode::F5, mods, pressed: true, repeat, text: None, consumed_mods: Mods::default() };
    rt.physical_key_input(press, KeyEvent { key: Key::Function(5), mods }, None);
    settle(rt);
}

#[test]
fn window_keys_say_whether_they_repeat_and_whether_a_field_has_focus() {
    let mut rt = runtime(
        r#"globalThis.keys = [];
        r.listen((event, payload) => { if (event === "keydown") keys.push(payload); return 0 });
        el(1, "input", 0, { id: "field", w: 200, h: 30 }, ["input"]);"#,
    );
    f5(&mut rt, false);
    f5(&mut rt, true);
    let (x, y) = rt.find("field").expect("field");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    f5(&mut rt, false);
    let seen = js(&rt, "keys.map((k) => k.key + ':' + k.repeat + ':' + k.editable).join(' ')");
    assert_eq!(seen, "F5:false:false F5:true:false F5:false:true");
}

#[test]
fn element_keys_name_their_physical_key_and_hear_releases() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "box", w: 50, h: 50, focusable: true }, ["keydown", "keyup"]); r.focus(1);"#);
    f5(&mut rt, false);
    assert_eq!(js(&rt, &last("keydown", "code")), "F5");
    assert_eq!(js(&rt, &last("keydown", "fallback")), "undefined");
    rt.key_up(KeyEvent { key: Key::Function(5), mods: Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("keyup", "key")), "F5");
    assert_eq!(js(&rt, &last("keyup", "repeat")), "false");
}

#[test]
fn element_keys_say_whether_they_repeat() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "box", w: 50, h: 50, focusable: true }, ["keydown"]); r.focus(1);"#);
    f5(&mut rt, true);
    assert_eq!(js(&rt, &last("keydown", "key")), "F5");
    assert_eq!(js(&rt, &last("keydown", "repeat")), "true");
    assert_eq!(js(&rt, &last("keydown", "editable")), "false");
}
