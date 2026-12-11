use rune::{Key, KeyEvent, Mods};
use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::tests::{js, last, runtime, settle};

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

fn tap(rt: &mut rune::Runtime<crate::EffectUi>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

fn press(rt: &mut rune::Runtime<crate::EffectUi>, key: Key) {
    rt.key(KeyEvent { key, mods: Mods::default() });
    settle(rt);
}

fn typed(rt: &mut rune::Runtime<crate::EffectUi>, s: &str) {
    press(rt, Key::Text(s.into()));
}

#[test]
fn a_textarea_breaks_lines_where_an_input_submits() {
    let mut rt = runtime(
        r#"el(1, "textarea", 0, { id: "notes", w: 200, minRows: 3 }, ["input"]);
        el(2, "input", 0, { id: "name", w: 200 }, ["input", "submit"]);"#,
    );
    let line = info(&rt, "name").rect[3];
    assert!(info(&rt, "notes").rect[3] >= line * 2.5, "three rows tall");
    tap(&mut rt, "notes");
    typed(&mut rt, "a");
    press(&mut rt, Key::Enter);
    typed(&mut rt, "b");
    assert_eq!(js(&rt, &last("input", "value")), "a\nb");
    tap(&mut rt, "name");
    typed(&mut rt, "x");
    press(&mut rt, Key::Enter);
    assert_eq!(js(&rt, &last("submit", "value")), "x");
    assert_eq!(js(&rt, "log.filter((e) => e.id === 2 && e.event === 'input').at(-1).payload.value"), "x", "no line break in an input");
}

#[test]
fn a_textarea_with_max_rows_grows_then_scrolls() {
    let mut rt = runtime(r#"el(1, "textarea", 0, { id: "notes", w: 200, minRows: 1, maxRows: 3 }, ["input"]);"#);
    let one = info(&rt, "notes-rows").rect[3];
    tap(&mut rt, "notes");
    for _ in 0..6 {
        typed(&mut rt, "line");
        press(&mut rt, Key::Enter);
    }
    let grown = info(&rt, "notes-rows").rect[3];
    assert!(grown > one * 2.5 && grown < one * 3.5, "three lines tall at most: {one} then {grown}");
}

#[test]
fn max_length_cuts_what_is_typed() {
    let mut rt = runtime(r#"el(1, "input", 0, { id: "code", w: 200, maxLength: 3, inputMode: "numeric", autofill: "one-time-code" }, ["input"]);"#);
    tap(&mut rt, "code");
    typed(&mut rt, "123456");
    assert_eq!(js(&rt, &last("input", "value")), "123");
}

#[test]
fn a_secure_field_masks_until_revealed() {
    let mut rt = runtime(
        r#"el(1, "input", 0, { id: "pw", w: 200, secure: true, autofill: "current-password" }, ["input"]);
        r.register((id, event, payload) => { log.push({ id, event, payload }); if (event === "input" && payload.value === "ok") { r.prop(1, P.revealed, true); r.commit() } return 1 });"#,
    );
    tap(&mut rt, "pw");
    assert!(rt.has_secure_focus(), "a password field has focus");
    typed(&mut rt, "ok");
    assert_eq!(js(&rt, &last("input", "value")), "ok");
    assert!(rt.has_secure_focus(), "still secure once revealed");
}

#[test]
fn selection_sets_the_range_in_utf16_and_select_reports_moves() {
    let mut rt = runtime(r#"el(1, "input", 0, { id: "field", w: 200, value: "héllo" }, ["select"]);"#);
    tap(&mut rt, "field");
    let select = format!("globalThis.__rune.prop(1, {}, [0, 2]); globalThis.__rune.commit()", Prop::Selection as u32);
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(select)).expect("selects");
    settle(&mut rt);
    let edit = rt.state.edits.get(&1).expect("edit");
    assert_eq!(edit.range(), (0, 3), "UTF-16 offsets land after the accented letter");
    press(&mut rt, Key::Right);
    assert_eq!(js(&rt, &last("select", "start")), "2");
    assert_eq!(js(&rt, &last("select", "end")), "2");
}

#[test]
fn paste_reaches_the_field_unless_prevented() {
    let mut rt = runtime(
        r#"el(1, "input", 0, { id: "field", w: 200 }, ["input", "paste"]);
        r.register((id, event, payload) => { log.push({ id, event, payload }); return event === "paste" && payload.text === "no" ? 3 : 1 });"#,
    );
    tap(&mut rt, "field");
    rt.paste("yes");
    settle(&mut rt);
    assert_eq!(js(&rt, &last("paste", "text")), "yes");
    assert_eq!(js(&rt, &last("input", "value")), "yes");
    rt.paste("no");
    settle(&mut rt);
    assert_eq!(js(&rt, &last("input", "value")), "yes", "the app took it");
}

#[test]
fn spellcheck_skips_ranges_counted_in_utf16() {
    let text = "\u{e9} wrnog m8i-8xlarge";
    let pair = |a: f64, b: f64| Data::List(vec![Data::Num(a), Data::Num(b)]);
    let skipped = super::no_wrap(text, &Data::List(vec![pair(8.0, 19.0)]));
    assert_eq!(skipped.iter().map(|r| (r.start, r.end)).collect::<Vec<_>>(), vec![(9, text.len())], "\u{e9} is one UTF-16 unit and two bytes");
    let rt = runtime(r#"el(1, "input", 0, { id: "cmd", w: 200, value: "run m8i-8xlarge", spellcheck: true, spellcheckSkip: [[4, 15]] }, []);"#);
    assert_eq!(rt.state.error(), None);
    assert!(crate::style::check(Prop::SpellcheckSkip, &Data::List(vec![pair(4.0, 2.0)])).is_err(), "an end before its start");
    assert!(crate::style::check(Prop::SpellcheckSkip, &pair(0.0, 4.0)).is_err(), "a list of ranges");
}

#[test]
fn select_all_on_focus_selects_the_text_a_tab_lands_on() {
    let mut rt = runtime(r#"el(1, "input", 0, { id: "field", w: 200, value: "hello", selectAllOnFocus: true }, []);"#);
    press(&mut rt, Key::Tab);
    assert_eq!(rt.state.edits.get(&1).expect("edit").range(), (0, 5));
}

#[test]
fn return_inserts_newline_picks_what_return_does_in_a_textarea() {
    let mut rt = runtime(
        r#"el(1, "textarea", 0, { id: "doc", w: 200, returnInsertsNewline: true }, ["input", "submit"]);
        el(2, "textarea", 0, { id: "chat", w: 200, returnInsertsNewline: false }, ["input", "submit"]);"#,
    );
    let primary = Mods { cmd: true, ..Mods::default() };
    tap(&mut rt, "doc");
    typed(&mut rt, "a");
    press(&mut rt, Key::Enter);
    typed(&mut rt, "b");
    assert_eq!(js(&rt, &last("input", "value")), "a\nb");
    rt.key(KeyEvent { key: Key::Enter, mods: primary });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("submit", "value")), "a\nb", "primary and Return submit");
    tap(&mut rt, "chat");
    typed(&mut rt, "c");
    press(&mut rt, Key::Enter);
    assert_eq!(js(&rt, &last("submit", "value")), "c", "Return submits");
    rt.key(KeyEvent { key: Key::Enter, mods: Mods { shift: true, ..Mods::default() } });
    settle(&mut rt);
    typed(&mut rt, "d");
    assert_eq!(js(&rt, &last("input", "value")), "c\nd", "Shift and Return break the line");
}

#[test]
fn inputpress_hears_a_press_on_a_field_before_it_moves_the_caret() {
    let mut rt = runtime(
        r#"el(1, "input", 0, { id: "field", w: 200, value: "hello" }, ["inputpress", "focus"]);
        globalThis.claim = true;
        r.register((id, event, payload) => { log.push({ id, event, payload }); return event === "inputpress" && claim ? 3 : 1 });"#,
    );
    tap(&mut rt, "field");
    assert_eq!(js(&rt, &last("inputpress", "clicks")), "1");
    assert!(js(&rt, &last("inputpress", "offset")).parse::<f64>().is_ok(), "a caret offset");
    assert_eq!(js(&rt, &last("inputpress", "mod")), "false");
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'focus').length"), "0", "the app took the press");
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>("claim = false")).expect("evaluates");
    tap(&mut rt, "field");
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'focus').length"), "1");
}
