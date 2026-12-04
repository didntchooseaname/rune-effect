use rune::edit::Block;
use rune::{Key, KeyEvent, Mods, TextEdit};

use super::{block_name, format};
use crate::content::tests::{answer, call, count};
use crate::tests::{js, last, runtime, settle};

#[test]
fn format_toggles_marks_and_blocks_and_refuses_unknown_actions() {
    let mut edit = TextEdit::from_html("<p>plain words</p>");
    edit.set_selection(0, 5);
    format(&mut edit, "bold", None).expect("bold");
    assert!(edit.to_html().contains("<b>plain</b>") || edit.to_html().contains("<strong>plain</strong>"), "{}", edit.to_html());
    format(&mut edit, "heading2", None).expect("heading");
    assert_eq!(block_name(edit.current_block()), "heading2");
    format(&mut edit, "link", Some("https://effect.website")).expect("link");
    assert_eq!(edit.active_link(), Some("https://effect.website"));
    assert!(format(&mut edit, "heading9", None).is_err());
    assert!(format(&mut edit, "sparkle", None).is_err());
    format(&mut edit, "paragraph", None).expect("paragraph");
    assert_eq!(edit.current_block(), Block::Paragraph);
}

const EDITOR: &str = r#"el(1, "richText", 0, { id: "doc", w: 300, h: 120, value: "<p>Hello</p>" }, ["input", "select"]);"#;

#[test]
fn a_rich_text_value_is_html_both_ways() {
    let mut rt = runtime(EDITOR);
    assert_eq!(rt.state.edits.get(&1).map(|e| e.text.clone()).as_deref(), Some("Hello"));
    let (x, y) = rt.find("doc").expect("editor");
    rt.pointer_down(x + 100.0, y);
    rt.pointer_up(x + 100.0, y);
    rt.key(KeyEvent { key: Key::Text(" there".into()), mods: Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("input", "text")), "Hello there");
    assert!(js(&rt, &last("input", "value")).contains("Hello there"), "{}", js(&rt, &last("input", "value")));
}

#[test]
fn format_calls_change_the_value_and_report_the_marks() {
    let mut rt = runtime(EDITOR);
    rt.state.edit_mut(1).set_selection(0, 5);
    call(&mut rt, "format", 1, r#"{ action: "bold" }"#);
    assert!(answer(&rt).contains("\"marks\":[\"bold\"]"), "{}", answer(&rt));
    let value = js(&rt, &last("input", "value"));
    assert!(value.contains("<b>Hello</b>") || value.contains("<strong>Hello</strong>"), "{value}");
    assert_ne!(count(&rt, "select"), "0");
    call(&mut rt, "format", -1, r#"{ action: "bold" }"#);
    assert!(js(&rt, "log.filter((e) => e.event === 'failed').length") != "0");
}
