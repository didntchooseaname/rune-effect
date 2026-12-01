use super::*;
use crate::engine::intl::number::from_f64;

fn rtf(tag: &str, style: &str, numeric: &str) -> RelativeFormat {
    RelativeFormat::new(tag, &Data::map([("style", Data::str(style)), ("numeric", Data::str(numeric))])).unwrap()
}

#[test]
fn past_future_and_auto_phrases() {
    let always = rtf("en-US", "long", "always");
    let text = |f: &RelativeFormat, v: f64, unit: &str| f.format(&from_f64(v), unit).unwrap().text();
    assert_eq!(text(&always, -1.0, "day"), "1 day ago");
    assert_eq!(text(&always, 2.0, "week"), "in 2 weeks");
    assert_eq!(text(&always, -0.0, "day"), "0 days ago");
    let auto = rtf("en-US", "long", "auto");
    assert_eq!(text(&auto, -1.0, "day"), "yesterday");
    assert_eq!(text(&auto, -0.0, "day"), "today");
    assert_eq!(text(&auto, 1.0, "quarter"), "next quarter");
    assert_eq!(text(&rtf("de-DE", "short", "always"), 3.0, "month"), "in 3 Monaten");
    assert_eq!(text(&rtf("en-US", "narrow", "always"), 1.23456, "hour"), "in 1.235h");
}

#[test]
fn parts_tag_the_number_and_reject_bad_input() {
    let f = rtf("en-US", "long", "always");
    let parts = f.format(&from_f64(-1234.5), "day").unwrap();
    let kinds: Vec<_> = parts.0.iter().map(|p| p.kind).collect();
    assert_eq!(kinds, ["integer", "group", "integer", "decimal", "fraction", "literal"]);
    assert!(matches!(f.format(&from_f64(1.0), "fortnight"), Err(Error::Range(_))));
    assert!(matches!(f.format(&from_f64(f64::INFINITY), "day"), Err(Error::Range(_))));
}
