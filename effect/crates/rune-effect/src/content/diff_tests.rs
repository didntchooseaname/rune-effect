use rune_kit::diff::Side;

use crate::content::Entry;
use crate::content::tests::texts;
use crate::tests::runtime;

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
