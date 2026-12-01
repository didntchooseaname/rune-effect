use rune::{App, Env, Key, KeyEvent, Mods};
use rune_effect::{ClockMode, Options};

fn runtime() -> rune::Runtime<rune_effect::EffectUi> {
    let mut app = super::app();
    app.options = Options { clock: ClockMode::Manual, ..Options::default() };
    let mut rt = App::new(rune_effect::spec(app)).headless_runtime((420.0, 320.0), Env::new(false, 1.0));
    rt.frame(0.0);
    assert_eq!(rt.state.error(), None);
    rt
}

fn text(rt: &rune::Runtime<rune_effect::EffectUi>, key: &str) -> Option<String> {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).and_then(|e| e.text)
}

fn tap(rt: &mut rune::Runtime<rune_effect::EffectUi>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no element `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(0.0);
    rt.frame(1.0 / 60.0);
}

#[test]
fn the_counter_renders_its_model() {
    let rt = runtime();
    assert_eq!(text(&rt, "count").as_deref(), Some("0"));
    assert_eq!(text(&rt, "greeting").as_deref(), Some("Type your name"));
}

#[test]
fn presses_go_through_update_and_back_to_the_view() {
    let mut rt = runtime();
    tap(&mut rt, "inc");
    tap(&mut rt, "inc");
    tap(&mut rt, "inc");
    assert_eq!(text(&rt, "count").as_deref(), Some("3"));
    tap(&mut rt, "dec");
    assert_eq!(text(&rt, "count").as_deref(), Some("2"));
    tap(&mut rt, "reset");
    assert_eq!(text(&rt, "count").as_deref(), Some("0"));
}

#[test]
fn typing_in_the_controlled_input_updates_the_model() {
    let mut rt = runtime();
    tap(&mut rt, "name");
    rt.key(KeyEvent { key: Key::Text("Ada".into()), mods: Mods::default() });
    rt.frame(0.0);
    rt.frame(1.0 / 60.0);
    assert_eq!(text(&rt, "greeting").as_deref(), Some("Hello, Ada!"));
}

#[test]
fn the_tree_is_accessible() {
    let rt = runtime();
    let a11y = rt.accessibility_json();
    let a11y = a11y.to_string();
    assert!(a11y.contains("\"Reset\""), "{a11y}");
}

#[test]
fn unhandled_keys_reach_shortcut_subscriptions() {
    let mut rt = runtime();
    tap(&mut rt, "inc");
    tap(&mut rt, "inc");
    rt.key(KeyEvent { key: Key::Text("=".into()), mods: Mods::default() });
    rt.frame(0.0);
    rt.frame(1.0 / 60.0);
    assert_eq!(text(&rt, "count").as_deref(), Some("3"));
    rt.key(KeyEvent { key: Key::Escape, mods: Mods::default() });
    rt.frame(0.0);
    rt.frame(1.0 / 60.0);
    assert_eq!(text(&rt, "count").as_deref(), Some("0"));
}

#[test]
fn commands_focus_and_measure_through_rune() {
    let mut rt = runtime();
    tap(&mut rt, "edit");
    for _ in 0..4 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.presented_focus_key(), Some("name"));
    assert_eq!(text(&rt, "info").as_deref(), Some("window 420x320, field 220"));
}
