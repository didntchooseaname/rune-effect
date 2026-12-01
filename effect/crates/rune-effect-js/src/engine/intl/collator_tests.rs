use std::cmp::Ordering::{Equal, Greater, Less};

use super::*;

fn collator(tag: &str, fields: &[(&'static str, Data)]) -> Collation {
    Collation::new(tag, &Data::map(fields.iter().cloned())).unwrap()
}

fn sorted(c: &Collation, words: &[&str]) -> Vec<String> {
    let mut v: Vec<String> = words.iter().map(|s| (*s).to_owned()).collect();
    v.sort_by(|a, b| c.compare(a, b));
    v
}

#[test]
fn sensitivity_levels() {
    let variant = collator("en", &[]);
    assert_eq!(variant.compare("a", "A"), Less);
    assert_eq!(variant.compare("a", "á"), Less);
    let base = collator("en", &[("sensitivity", Data::str("base"))]);
    assert_eq!(base.compare("a", "A"), Equal);
    assert_eq!(base.compare("a", "á"), Equal);
    let accent = collator("en", &[("sensitivity", Data::str("accent"))]);
    assert_eq!(accent.compare("a", "A"), Equal);
    assert_eq!(accent.compare("a", "á"), Less);
    let case = collator("en", &[("sensitivity", Data::str("case"))]);
    assert_eq!(case.compare("a", "A"), Less);
    assert_eq!(case.compare("a", "á"), Equal);
}

#[test]
fn numeric_case_first_and_punctuation() {
    let numeric = collator("en", &[("numeric", Data::Bool(true))]);
    assert_eq!(sorted(&numeric, &["file10", "file2", "file1"]), ["file1", "file2", "file10"]);
    assert_eq!(collator("en", &[]).compare("file10", "file2"), Less);
    let upper = collator("en", &[("caseFirst", Data::str("upper"))]);
    assert_eq!(upper.compare("A", "a"), Less);
    let punct = collator("en", &[("ignorePunctuation", Data::Bool(true))]);
    assert_eq!(punct.compare("co-op", "coop"), Equal);
}

#[test]
fn tailorings_follow_the_locale() {
    // Swedish sorts ä after z; German sorts it with a.
    assert_eq!(collator("sv", &[]).compare("ä", "z"), Greater);
    assert_eq!(collator("de", &[]).compare("ä", "z"), Less);
    assert!(Collation::new("de", &Data::map([("collation", Data::str("x"))])).is_err());
}
