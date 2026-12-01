use super::super::number::{NumberFormat, from_f64};
use crate::Data;

fn unit(tag: &str, unit: &str, width: &str) -> NumberFormat {
    let o = Data::map([
        ("style", Data::str("unit")),
        ("unit", Data::str(unit)),
        ("unitDisplay", Data::str(width)),
        ("maximumFractionDigits", Data::Num(3.0)),
    ]);
    NumberFormat::new(tag, &o).unwrap()
}

fn text(f: &NumberFormat, x: f64) -> String {
    f.format(&from_f64(x)).unwrap().text()
}

fn parts(f: &NumberFormat, x: f64) -> Vec<(&'static str, String)> {
    f.format(&from_f64(x)).unwrap().0.into_iter().map(|p| (p.kind, p.text)).collect()
}

#[test]
fn units_write_the_locale_names_by_width() {
    assert_eq!(text(&unit("en-US", "kilogram", "short"), 1234.5), "1,234.5 kg");
    assert_eq!(text(&unit("en-US", "kilogram", "narrow"), 1.0), "1kg");
    assert_eq!(text(&unit("en-US", "foot", "long"), 1.0), "1 foot");
    assert_eq!(text(&unit("en-US", "foot", "long"), 2.0), "2 feet");
    assert_eq!(text(&unit("de-DE", "liter", "narrow"), -2.5), "-2,5 l");
    assert_eq!(text(&unit("fr-FR", "kilogram", "long"), 2.5), "2,5\u{a0}kilogrammes");
    assert_eq!(text(&unit("fr-FR", "kilogram", "long"), 1.0), "1\u{a0}kilogramme");
    assert_eq!(text(&unit("fr-FR", "foot", "short"), 3.0), "3\u{202f}pi");
    assert_eq!(text(&unit("en-US", "month", "long"), 2.0), "2 months");
    assert_eq!(text(&unit("ar-EG", "meter", "short"), 12.0), "١٢ مترًا");
}

#[test]
fn unit_parts_split_the_number_from_the_name() {
    let kg = unit("en-US", "kilogram", "short");
    assert_eq!(parts(&kg, -1234.5), [
        ("minusSign", "-".into()),
        ("integer", "1".into()),
        ("group", ",".into()),
        ("integer", "234".into()),
        ("decimal", ".".into()),
        ("fraction", "5".into()),
        ("literal", " ".into()),
        ("unit", "kg".into()),
    ]);
    assert_eq!(parts(&unit("en-US", "percent", "short"), 12.0), [("integer", "12".into()), ("unit", "%".into())]);
}

#[test]
fn units_without_data_are_refused() {
    let o = |u: &str, w: &str| {
        Data::map([("style", Data::str("unit")), ("unit", Data::str(u)), ("unitDisplay", Data::str(w))])
    };
    assert!(NumberFormat::new("en-US", &o("celsius", "short")).is_err());
    assert!(NumberFormat::new("en-US", &o("kilometer-per-hour", "short")).is_err());
    assert!(NumberFormat::new("en-US", &o("percent", "long")).is_err());
}
