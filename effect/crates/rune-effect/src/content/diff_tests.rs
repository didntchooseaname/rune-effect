use rune_effect_js::Data;
use rune_kit::diff::Side;

use crate::content::Entry;
use crate::content::tests::{answer, call, count, texts};
use crate::protocol::Prop;
use crate::tests::{js, last, runtime, settle};

const EDIT: &str = r#"el(1, "diff", 0, { id: "change", w: 400, h: 200, path: "a.rs", before: "let a = 1;\n", after: "let a = 2;\n", markedLines: [{ side: "new", line: 1 }], lineCursor: true }, ["select", "submit", "rows", "input"]);"#;

#[test]
fn a_diff_with_a_line_cursor_reports_the_rows_it_draws() {
    let mut rt = runtime(EDIT);
    for _ in 0..20 {
        if count(&rt, "rows") != "0" {
            break;
        }
        settle(&mut rt);
    }
    assert_ne!(count(&rt, "rows"), "0", "the visible rows are reported");
    let length: f64 = js(&rt, &last("rows", "length")).parse().expect("a length");
    assert!(length >= 2.0, "a file header and its lines: {length}");
    assert!(texts(&rt).contains("let a = 2;"), "{}", texts(&rt));
    assert!(crate::style::check(Prop::MarkedLines, &Data::List(vec![Data::str("1")])).is_err());
}

#[test]
fn a_file_is_edited_in_place_and_stops_with_its_text() {
    let mut rt = runtime(EDIT);
    call(&mut rt, "editDiff", 1, "{ action: 'start', file: 0, line: 1 }");
    assert_eq!(answer(&rt), r#""let a = 2;\n""#);
    let Some(Entry::Diff(d)) = rt.state.content.entries.get(&1) else { panic!("a diff entry") };
    assert_eq!(d.state.editing(), Some(0));
    call(&mut rt, "editDiff", 1, "{ action: 'stop' }");
    assert_eq!(answer(&rt), r#""let a = 2;\n""#);
    call(&mut rt, "editDiff", 1, "{ action: 'start', file: 3, line: 1 }");
    assert_eq!(count(&rt, "failed"), "1", "a file the diff doesn't have");
    call(&mut rt, "editDiff", 1, "{ action: 'cancel' }");
    assert_eq!(answer(&rt), "null");
}

const CHANGE: &str = r#"el(1, "diff", 0, { id: "change", w: 400, h: 200, path: "a.rs", before: "let a = 1;\n", after: "let a = 2;\n", PROPS }, ["select", "toggle"]);"#;

fn diff(props: &str) -> rune::Runtime<crate::EffectUi> {
    runtime(&CHANGE.replace("PROPS", props))
}

fn marks(rt: &rune::Runtime<crate::EffectUi>, side: Side) -> Vec<(std::ops::Range<usize>, bool)> {
    let Some(Entry::Diff(d)) = rt.state.content.entries.get(&1) else { panic!("a diff entry") };
    d.marks.get(&(0, side, 1)).map(|m| m.iter().map(|m| (m.range.clone(), m.current)).collect()).unwrap_or_default()
}

#[test]
fn highlight_text_marks_every_match_on_both_sides_in_order() {
    let rt = diff(r#"highlightText: { text: "LET", current: 1 }"#);
    // The removed line comes first, so the second match is on the new side.
    assert_eq!(marks(&rt, Side::Old), vec![(0..3, false)]);
    assert_eq!(marks(&rt, Side::New), vec![(0..3, true)]);
    assert!(texts(&rt).contains("let a = 2;"), "{}", texts(&rt));
}

#[test]
fn highlights_mark_ranges_of_one_line_in_string_indices() {
    let rt = diff(r##"highlights: [{ side: "new", line: 1, start: 8, end: 9, current: true, color: "#ff000080" }, { side: "old", line: 9, start: 0, end: 1 }]"##);
    assert_eq!(marks(&rt, Side::New), vec![(8..9, true)]);
    assert!(marks(&rt, Side::Old).is_empty(), "a line the file doesn't have marks nothing");
}

#[test]
fn diff_colors_and_wrapping_draw_the_change() {
    let rt = diff(
        r##"softWrap: true, diffColors: { bg: "#101010", text: "#eeeeee", added: { line: "#003300", gutter: "#004400", word: "#006600" }, accent: { bg: "accent", icon: "white" } }"##,
    );
    let drawn = texts(&rt);
    assert!(drawn.contains("let a = 1;") && drawn.contains("let a = 2;"), "{drawn}");
}
