use rune::{Key, KeyEvent, Mods};

use crate::content::tests::{count, texts};
use crate::tests::{js, last, runtime, settle};

#[test]
fn code_draws_highlighted_lines_with_numbers() {
    let rt = runtime(r#"el(1, "code", 0, { id: "snippet", w: 300, source: "fn main() {\n    run();\n}", language: "rust", lineNumbers: true }, []);"#);
    let drawn = texts(&rt);
    assert!(drawn.contains("fn main() {") && drawn.contains("1\n2\n3"), "{drawn}");
}

#[test]
fn code_numbers_lines_from_its_first_line_and_wraps_anywhere() {
    let rt = runtime(
        r#"el(1, "code", 0, { id: "snippet", w: 120, source: "let a = 1;\nlet b = 2;\nlet c = 3;", lineNumbers: true, firstLine: 9, activeLine: 10,
             softWrap: "anywhere", highlightText: { text: "let", current: 1 }, highlights: [{ start: 4, end: 5, color: "accent" }] }, []);"#,
    );
    let drawn = texts(&rt);
    assert!(drawn.contains("9\n") && drawn.contains("11"), "{drawn}");
    assert!(drawn.contains("let b = 2;"), "{drawn}");
}

const EDITOR: &str = r#"el(1, "codeEditor", 0, { id: "src", w: 300, h: 120, value: "let a = 1", language: "ts", label: "Source" }, ["input", "select", "submit"]);"#;

#[test]
fn a_code_editor_is_controlled_and_reports_value_and_selection() {
    let mut rt = runtime(EDITOR);
    assert_eq!(rt.state.edits.get(&1).map(|e| e.text.clone()).as_deref(), Some("let a = 1"));
    rt.state.edit_mut(1).focused = true;
    let field = rt.elements().into_iter().find(|e| e.role == "textbox" && e.focusable).expect("field").rect;
    rt.pointer_down(field[0] + field[2] - 4.0, field[1] + 8.0);
    rt.pointer_up(field[0] + field[2] - 4.0, field[1] + 8.0);
    rt.key(KeyEvent { key: Key::Text("2".into()), mods: Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("input", "value")), "let a = 12");
    assert_eq!(js(&rt, &last("input", "focus")), "10");
    rt.key(KeyEvent { key: Key::Left, mods: Mods::default() });
    settle(&mut rt);
    assert_ne!(count(&rt, "select"), "0");
    let caret: usize = js(&rt, &last("select", "focus")).parse().expect("a caret");
    assert!(caret < 10, "the caret moved left: {caret}");
}

#[test]
fn the_selection_prop_moves_the_caret_in_string_indices() {
    let mut rt = runtime(&EDITOR.replace("value: \"let a = 1\"", "value: \"é😀x\", selection: [1, 3]"));
    settle(&mut rt);
    let edit = rt.state.edits.get(&1).expect("edit");
    // é is two bytes, the emoji four (two UTF-16 units).
    assert_eq!((edit.anchor, edit.focus), (2, 6));
}

#[test]
fn a_diff_draws_both_sides_of_a_change() {
    let rt = runtime(r#"el(1, "diff", 0, { id: "change", w: 400, h: 200, path: "a.rs", before: "let a = 1;\n", after: "let a = 2;\n" }, ["select"]);"#);
    let drawn = texts(&rt);
    assert!(drawn.contains("let a = 1;") && drawn.contains("let a = 2;"), "{drawn}");
}

#[cfg(feature = "markdown")]
mod markdown {
    use super::*;
    use crate::content::tests::{answer, call};

    const DOC: &str = r#"el(1, "markdown", 0, { id: "doc", w: 400, source: "Hello **world** and [Effect](https://effect.website)\n\n- [ ] task" }, ["link", "toggle"]);"#;

    #[test]
    fn markdown_draws_its_source_and_reports_links_and_tasks() {
        let mut rt = runtime(DOC);
        let drawn = texts(&rt);
        assert!(drawn.contains("Hello world and Effect"), "{drawn}");
        // A link opens unless the handler prevents it; this one answers handled only.
        let line = rt.elements().into_iter().find(|e| e.text.as_deref().is_some_and(|t| t.contains("Effect"))).expect("line").rect;
        let width = line[2];
        let mut hit = false;
        for i in 0..40 {
            let x = line[0] + width * (i as f32) / 40.0;
            rt.pointer_down(x, line[1] + line[3] / 2.0);
            rt.pointer_up(x, line[1] + line[3] / 2.0);
            settle(&mut rt);
            if count(&rt, "link") != "0" {
                hit = true;
                break;
            }
        }
        assert!(hit, "a press on the link reports it");
        assert_eq!(js(&rt, &last("link", "href")), "https://effect.website");
        let _ = answer;
    }

    #[test]
    fn streaming_growth_keeps_earlier_blocks() {
        let mut rt = runtime(r#"el(1, "markdown", 0, { id: "doc", w: 400, source: "First paragraph.\n\n```rust\nfn ma", streaming: true }, []);"#);
        assert!(texts(&rt).contains("fn ma"), "an open fence draws as code");
        let grow = format!(
            "__rune.prop(1, {}, 'First paragraph.\\n\\n```rust\\nfn main() {{}}\\n```\\n\\nDone.'); __rune.commit()",
            crate::protocol::Prop::Source as u32
        );
        rt.state.engine().enter(|ctx| ctx.eval::<(), _>(grow)).expect("grows");
        settle(&mut rt);
        let drawn = texts(&rt);
        assert!(drawn.contains("fn main() {}") && drawn.contains("Done."), "{drawn}");
    }

    fn links(rt: &rune::Runtime<crate::EffectUi>) -> Vec<String> {
        rt.elements().into_iter().filter(|e| e.role == "link").filter_map(|e| e.key).collect()
    }

    #[test]
    fn text_links_find_prefixed_words_and_labelled_texts() {
        let rt = runtime(
            r##"el(1, "markdown", 0, { id: "doc", w: 400, source: "Fixed in #42 by ACME, not in `#7`.", textLinks: [{ prefix: "#", target: "issue:" }, { text: "ACME", target: "org:acme", label: "Acme Corp" }] }, ["link"]);"##,
        );
        assert_eq!(links(&rt), ["issue:42", "org:acme"]);
        assert!(texts(&rt).contains("Acme Corp"), "{}", texts(&rt));
    }

    #[test]
    fn link_targets_keep_only_the_destinations_named() {
        let rt = runtime(
            r#"el(1, "markdown", 0, { id: "doc", w: 400, source: "[site](https://example.com) and [hosts](file:///etc/hosts)", linkTargets: ["https:"] }, ["link"]);"#,
        );
        assert_eq!(links(&rt), ["https://example.com"]);
        assert!(texts(&rt).contains("site and hosts"), "{}", texts(&rt));
    }

    #[test]
    fn a_dialect_draws_raw_html_as_text_and_finds_in_it() {
        let source = "Press <kbd>q</kbd> to quit";
        let mut rt = runtime(&format!(r#"el(1, "markdown", 0, {{ id: "doc", w: 400, source: {source:?}, dialect: {{ htmlAsText: true, autolink: false }} }}, []);"#));
        assert!(texts(&rt).contains("<kbd>q</kbd>"), "{}", texts(&rt));
        call(&mut rt, "findMarkdown", -1, &format!("{{ source: {source:?}, query: 'kbd', dialect: {{ htmlAsText: true }} }}"));
        assert_eq!(answer(&rt), "[[[7,10]],[[14,17]]]");
    }

    #[test]
    fn a_note_draws_callouts() {
        let rt = runtime(r#"el(1, "note", 0, { id: "note", w: 400, source: "> [!note]\n> Saved locally." }, []);"#);
        assert!(texts(&rt).contains("Saved locally."), "{}", texts(&rt));
    }
}

#[cfg(feature = "mermaid")]
#[test]
fn mermaid_draws_a_flowchart_and_reports_a_source_that_draws_nothing() {
    let mut rt = runtime(
        r#"el(1, "mermaid", 0, { id: "flow", w: 400, source: "flowchart LR\n  A[Start] --> B[End]" }, ["error"]);
           el(2, "mermaid", 0, { id: "bad", w: 400, source: "notADiagram" }, ["error"]);"#,
    );
    settle(&mut rt);
    let drawn = texts(&rt);
    assert!(drawn.contains("Start") && drawn.contains("End"), "{drawn}");
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'error' && e.id === 2).length"), "1");
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'error' && e.id === 1).length"), "0");
}
