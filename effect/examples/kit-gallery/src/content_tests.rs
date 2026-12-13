use rune::{Key, KeyEvent, Mods, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, runtime, settle, tap, text};

fn content() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-content");
    rt
}

/// Wheels the page until `key` is inside the window.
fn reveal(rt: &mut Runtime<EffectUi>, key: &str) -> [f32; 4] {
    for _ in 0..80 {
        let r = find(rt, key).unwrap_or_else(|| panic!("no `{key}`")).rect;
        if r[1] >= 0.0 && r[1] + r[3] <= 500.0 {
            return r;
        }
        rt.wheel(300.0, 40.0, if r[1] < 0.0 { 80.0 } else { -80.0 });
        settle(rt);
    }
    panic!("`{key}` never came into view");
}

fn drawn(rt: &Runtime<EffectUi>) -> String {
    rt.elements().into_iter().filter_map(|e| e.text.or(e.label)).collect::<Vec<_>>().join("|")
}

fn type_into(rt: &mut Runtime<EffectUi>, key: &str, typed: &str) {
    let r = reveal(rt, key);
    rt.pointer_down(r[0] + r[2] - 6.0, r[1] + r[3] / 2.0);
    rt.pointer_up(r[0] + r[2] - 6.0, r[1] + r[3] / 2.0);
    settle(rt);
    rt.key(KeyEvent { key: Key::Text(typed.into()), mods: Mods::default() });
    settle(rt);
}

#[test]
fn the_content_page_draws_markdown_code_diagrams_and_widgets() {
    let mut rt = content();
    let all = drawn(&rt);
    for want in ["Release notes", "Streaming text", "fn total(xs: &[u32]) -> u32 {", "Message", "Files by crate", "New", "rune-kit"] {
        assert!(all.contains(want), "`{want}` in {all}");
    }
    reveal(&mut rt, "summary-body");
    assert_eq!(text(&rt, "summary-body").as_deref(), Some("Children sit under the title."));
}

#[test]
fn the_code_editor_and_search_report_to_the_model() {
    let mut rt = content();
    type_into(&mut rt, "search", "rune");
    assert_eq!(text(&rt, "search-count").as_deref(), Some("3 matches"));
    let before = text(&rt, "editor-status").unwrap_or_default();
    let r = reveal(&mut rt, "editor");
    let field = rt.elements().into_iter().find(|e| e.role == "textbox" && e.focusable && e.rect[1] >= r[1] && e.rect[1] < r[1] + r[3]).expect("field").rect;
    rt.pointer_down(field[0] + 20.0, field[1] + 6.0);
    rt.pointer_up(field[0] + 20.0, field[1] + 6.0);
    settle(&mut rt);
    rt.key(KeyEvent { key: Key::Text("x".into()), mods: Mods::default() });
    settle(&mut rt);
    let after = text(&rt, "editor-status").unwrap_or_default();
    assert_ne!(before, after, "typing reaches the model");
    assert!(after.starts_with("64 characters"), "{after}");
}

#[test]
fn the_table_sorts_by_a_header_press() {
    let mut rt = content();
    let table = reveal(&mut rt, "crates");
    // The bar chart above names the same crates: look inside the table only.
    let inside = move |e: &rune::ElementInfo| e.rect[1] >= table[1] && e.rect[1] < table[1] + table[3];
    let y_of = |rt: &Runtime<EffectUi>, name: &str| {
        rt.elements().into_iter().find(|e| e.text.as_deref() == Some(name) && inside(e)).map(|e| e.rect[1]).expect(name)
    };
    assert!(y_of(&rt, "rune-kit") < y_of(&rt, "rune-edit"), "in the app's order");
    // The Markdown article has a `Crate` column too.
    let header = rt.elements().into_iter().find(|e| e.text.as_deref() == Some("Crate") && inside(e)).expect("header").rect;
    rt.pointer_down(header[0] + 4.0, header[1] + 4.0);
    rt.pointer_up(header[0] + 4.0, header[1] + 4.0);
    settle(&mut rt);
    assert!(y_of(&rt, "rune-edit") < y_of(&rt, "rune-kit"), "sorted by name");
}

#[test]
fn the_rich_text_toolbar_bolds_the_selection() {
    let mut rt = content();
    let r = reveal(&mut rt, "notes-editor");
    rt.pointer_down(r[0] + 2.0, r[1] + r[3] / 2.0);
    rt.pointer_up(r[0] + 2.0, r[1] + r[3] / 2.0);
    settle(&mut rt);
    rt.key(KeyEvent { key: Key::Home, mods: Mods::default() });
    for _ in 0..6 {
        rt.key(KeyEvent { key: Key::Right, mods: Mods { shift: true, ..Mods::default() } });
    }
    settle(&mut rt);
    tap(&mut rt, "notes-action-bold");
    let html = text(&rt, "notes-html").unwrap_or_default();
    assert!(html.starts_with("<p><b>Select</b>") || html.starts_with("<p><strong>Select</strong>"), "{html}");
}

#[test]
fn the_media_player_says_what_it_does_with_a_missing_clip() {
    let mut rt = content();
    reveal(&mut rt, "clip-status");
    for _ in 0..2_000 {
        if text(&rt, "clip-status").is_some_and(|s| !s.starts_with("loading")) {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(2));
        rt.frame(1.0 / 60.0);
    }
    let status = text(&rt, "clip-status").unwrap_or_default();
    assert!(status.starts_with("Can't play: ") || status.starts_with("ready"), "{status}");
}
