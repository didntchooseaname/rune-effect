use crate::content::tests::{answer, call, count};
use crate::tests::{js, last, runtime};

#[test]
fn an_image_header_gives_its_size_without_decoding() {
    let mut rt = runtime("");
    // A PNG's signature and IHDR chunk: 2 by 3 pixels.
    let png = "new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0, 185, 234, 222, 129])";
    call(&mut rt, "probeImage", -1, &format!("{{ bytes: {png} }}"));
    let info = answer(&rt);
    assert!(info.contains(r#""width":2"#) && info.contains(r#""height":3"#) && info.contains(r#""uprightWidth":2"#), "{info}");
}

#[test]
fn probing_what_is_not_an_image_fails() {
    let mut rt = runtime("");
    call(&mut rt, "probeImage", -1, "{ bytes: new Uint8Array([1, 2, 3]) }");
    assert!(answer(&rt).starts_with("failed: "));
    let mut rt = runtime("");
    call(&mut rt, "probeImage", -1, r#"{ path: "/nonexistent/photo.png" }"#);
    assert!(answer(&rt).starts_with("failed: "));
}

#[test]
fn carets_are_set_cleared_and_added_in_a_field() {
    let mut rt = runtime(r#"el(1, "textarea", 0, { id: "notes", w: 200, value: "one\ntwo\nthree" }, []);"#);
    call(&mut rt, "carets", 1, r#"{ action: "set", carets: [0, [4, 7]] }"#);
    assert_eq!(answer(&rt), "[[0,0],[4,7]]");
    call(&mut rt, "carets", 1, r#"{ action: "clear" }"#);
    assert_eq!(answer(&rt), "[[0,0]]");
    call(&mut rt, "carets", 1, r#"{ action: "add", at: 8 }"#);
    let carets = answer(&rt);
    assert!(carets.starts_with("[[0,0]") && carets.ends_with("[8,8]]"), "{carets}");
    call(&mut rt, "carets", 1, r#"{ action: "spin" }"#);
    assert_ne!(count(&rt, "failed"), "0", "an unknown action fails");
}

#[test]
fn a_pill_goes_into_rich_text_as_one_chip() {
    let mut rt = runtime(r#"el(1, "richText", 0, { id: "doc", w: 300, h: 120, value: "<p>Hi @ad</p>", pillStyle: { fill: "accent", color: "white" } }, ["input", "press"]);"#);
    call(&mut rt, "format", 1, r#"{ action: "pill", value: "user:ada", label: "Ada", range: [3, 6] }"#);
    let value = js(&rt, &last("input", "value"));
    assert!(value.contains("data-pill=\"user:ada\"") && value.contains(">Ada<"), "{value}");
    assert_eq!(js(&rt, &last("input", "text")), "Hi Ada");
    call(&mut rt, "format", 1, r#"{ action: "pill" }"#);
    assert_ne!(count(&rt, "failed"), "0", "a pill needs an id");
}

#[cfg(feature = "markdown")]
#[test]
fn markdown_search_finds_rendered_text_and_marks_it() {
    let mut rt = runtime(
        r##"el(1, "markdown", 0, { id: "md", w: 300, source: "Hello **world**, the world", highlightText: { text: "world", current: 1 },
          highlights: [{ start: 0, end: 5, color: "#ffff0080" }] }, []);"##,
    );
    call(&mut rt, "findMarkdown", -1, r#"{ source: "Hello **world**, the world", query: "WORLD" }"#);
    assert_eq!(answer(&rt), "[[[8,13]],[[21,26]]]");
    for key in ["md-match-0", "md-match-1", "md-match-2"] {
        assert!(rt.find(key).is_some(), "no {key}");
    }
    call(&mut rt, "findMarkdown", -1, r#"{ source: "Hello **world**", query: "WORLD", case: "sensitive" }"#);
    assert_eq!(answer(&rt), "[]");
}

#[cfg(feature = "mermaid")]
#[test]
fn a_mermaid_diagram_exports_as_svg() {
    let mut rt = runtime("");
    call(&mut rt, "mermaidSvg", -1, r#"{ source: "graph TD\n  A --> B", bare: true }"#);
    let svg = answer(&rt);
    assert!(svg.contains("<svg") && svg.contains("</svg>"), "{svg}");
    call(&mut rt, "mermaidSvg", -1, r#"{ source: "not a diagram at all" }"#);
    assert_ne!(count(&rt, "failed"), "0", "a source nothing draws from fails");
}

#[cfg(feature = "spell")]
#[test]
fn spelling_languages_can_be_chosen() {
    let mut rt = runtime("");
    call(&mut rt, "spellSetLanguages", -1, r#"{ languages: ["en-US"] }"#);
    assert_eq!(answer(&rt), "null");
    call(&mut rt, "spellSetLanguages", -1, r#"{ languages: [] }"#);
    call(&mut rt, "spellWebDictionaries", -1, r#"{ languages: ["en-US"] }"#);
    assert_ne!(count(&rt, "failed"), "0", "natively the system's dictionaries are used");
}
