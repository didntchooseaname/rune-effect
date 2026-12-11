use rune::{Key, KeyEvent, Mods};
use rune_effect_js::Data;

use super::keymap;
use crate::protocol::Call;
use crate::tests::{js, last, runtime, settle};

fn key(rt: &mut rune::Runtime<crate::EffectUi>, key: Key) {
    rt.key(KeyEvent { key, mods: Mods::default() });
    settle(rt);
}

fn eval(rt: &mut rune::Runtime<crate::EffectUi>, src: &str) {
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(src.to_owned())).expect("evaluates");
    settle(rt);
}

fn binding(keys: &str, action: Option<&str>) -> Data {
    let mut fields = vec![("keys", Data::str(keys))];
    if let Some(a) = action {
        fields.push(("action", Data::str(a)));
    }
    Data::map(fields)
}

#[test]
fn bindings_parse_or_say_what_is_wrong() {
    let ok = Data::map([("bindings", Data::List(vec![binding("mod+k mod+s, f2", Some("save")), binding("f3", None)]))]);
    assert!(keymap(&ok).is_ok());
    let bad = Data::map([("bindings", Data::List(vec![binding("f2,, f3", Some("save"))]))]);
    assert!(keymap(&bad).is_err());
    let scoped = Data::map([("keys", Data::str("f2")), ("action", Data::str("save")), ("scope", Data::str("global"))]);
    assert!(keymap(&Data::map([("bindings", Data::List(vec![scoped]))])).is_err());
}

#[test]
fn a_keymap_sends_its_action_to_the_element_that_takes_it() {
    let body = format!(
        r#"el(1, "col", 0, {{ id: "panel", w: 100, keyActions: ["refresh"] }}, ["action"]);
        el(2, "view", 1, {{ id: "button", w: 40, h: 20, focusable: true, keyContext: "list" }}, []);
        r.call({keymap}, {{ bindings: [{{ keys: "f5", action: "refresh", when: "list" }}, {{ keys: "f6", action: "other" }}] }})
          .then((a) => {{ globalThis.answer = a }});"#,
        keymap = Call::Keymap as u32
    );
    let mut rt = runtime(&body);
    settle(&mut rt);
    assert_eq!(js(&rt, "typeof answer?.ok?.labels?.refresh"), "string");
    key(&mut rt, Key::Tab);
    key(&mut rt, Key::Function(5));
    assert_eq!(js(&rt, &last("action", "name")), "refresh");
    assert_eq!(js(&rt, &last("action", "keymap")), "true");
    eval(&mut rt, &format!("globalThis.__rune.call({}, {{ action: \"refresh\" }})", Call::KeymapDispatch as u32));
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'action').length"), "2");
}

#[test]
fn a_keymap_for_a_window_that_is_not_open_fails() {
    let body = format!(
        r#"r.call({keymap}, {{ bindings: [], window: "nowhere" }}).then((a) => {{ globalThis.answer = a }});"#,
        keymap = Call::Keymap as u32
    );
    let mut rt = runtime(&body);
    settle(&mut rt);
    assert_eq!(js(&rt, "answer?.error"), "failed");
}
