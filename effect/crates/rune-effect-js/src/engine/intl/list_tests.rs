use super::*;

fn list(tag: &str, kind: &str, style: &str, items: &[&str]) -> Pieces {
    let items: Vec<String> = items.iter().map(|s| (*s).to_owned()).collect();
    ListFormat::new(tag, kind, style).unwrap().format(&items)
}

#[test]
fn conjunctions_disjunctions_and_units() {
    assert_eq!(list("en-US", "conjunction", "long", &["A", "B", "C"]).text(), "A, B, and C");
    assert_eq!(list("en-US", "disjunction", "long", &["A", "B"]).text(), "A or B");
    assert_eq!(list("en-US", "unit", "narrow", &["3 ft", "7 in"]).text(), "3 ft 7 in");
    assert_eq!(list("fr-FR", "conjunction", "long", &["A", "B", "C"]).text(), "A, B et C");
    assert_eq!(list("ja-JP", "conjunction", "long", &["A", "B"]).text(), "A、B");
    assert_eq!(list("en-US", "conjunction", "long", &[]).text(), "");
}

#[test]
fn parts_alternate_elements_and_literals() {
    let parts = list("en-US", "conjunction", "short", &["x", "y", "z"]);
    let kinds: Vec<_> = parts.0.iter().map(|p| (p.kind, p.text.as_str())).collect();
    assert_eq!(kinds, [("element", "x"), ("literal", ", "), ("element", "y"), ("literal", ", & "), ("element", "z")]);
}
