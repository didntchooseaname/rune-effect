use super::*;

fn dec(s: &str) -> Decimal {
    match from_str(s).unwrap() {
        Num::Finite(d) => d,
        other => panic!("{other:?}"),
    }
}

fn digits(fields: &[(&'static str, f64)], extra: &[(&'static str, &str)]) -> Digits {
    let mut all: Vec<(&'static str, Data)> = fields.iter().map(|(k, v)| (*k, Data::Num(*v))).collect();
    all.extend(extra.iter().map(|(k, v)| (*k, Data::str(v))));
    Digits::from_options(&Data::map(all))
}

fn fmt(tag: &str, fields: &[(&'static str, &str)], x: f64) -> String {
    let o = Data::map(fields.iter().map(|(k, v)| (*k, v.parse().map_or_else(|_| Data::str(v), Data::Num))));
    NumberFormat::new(tag, &o).unwrap().format(&from_f64(x)).unwrap().text()
}

#[test]
fn numbers_convert_with_their_shortest_digits() {
    assert_eq!(from_f64(0.1), Num::Finite(dec("0.1")));
    assert_eq!(from_f64(1e21), Num::Finite(dec("1000000000000000000000")));
    assert_eq!(from_f64(f64::NAN), Num::NaN);
    assert_eq!(from_f64(f64::NEG_INFINITY), Num::Infinity(true));
    let Num::Finite(z) = from_f64(-0.0) else { panic!() };
    assert_eq!(z.sign, Sign::Negative);
    assert_eq!(dec("1.5e3").to_string(), "1500");
    assert_eq!(dec("-25e-2").to_string(), "-0.25");
    assert!(from_str("1e40000").is_err());
}

#[test]
fn rounding_follows_ecma_402_digit_options() {
    let fraction = digits(&[("minimumFractionDigits", 0.0), ("maximumFractionDigits", 2.0)], &[]);
    assert_eq!(fraction.round(&dec("1.005")).to_string(), "1.01");
    assert_eq!(fraction.round(&dec("2.5")).to_string(), "2.5");
    let even = digits(&[("maximumFractionDigits", 0.0)], &[("roundingMode", "halfEven")]);
    assert_eq!(even.round(&dec("2.5")).to_string(), "2");
    let floor = digits(&[("maximumFractionDigits", 1.0)], &[("roundingMode", "floor")]);
    assert_eq!(floor.round(&dec("-1.21")).to_string(), "-1.3");
    let sig =
        digits(&[("minimumSignificantDigits", 3.0), ("maximumSignificantDigits", 3.0)], &[("roundingType", "significantDigits")]);
    assert_eq!(sig.round(&dec("0.000123456")).to_string(), "0.000123");
    assert_eq!(sig.round(&dec("9.999")).to_string(), "10.0");
    assert_eq!(sig.round(&dec("0")).to_string(), "0.00");
    let more = digits(
        &[("maximumFractionDigits", 2.0), ("minimumSignificantDigits", 1.0), ("maximumSignificantDigits", 2.0)],
        &[("roundingType", "morePrecision")],
    );
    assert_eq!(more.round(&dec("1.2345")).to_string(), "1.23");
    let less = digits(
        &[("maximumFractionDigits", 2.0), ("minimumSignificantDigits", 1.0), ("maximumSignificantDigits", 2.0)],
        &[("roundingType", "lessPrecision")],
    );
    assert_eq!(less.round(&dec("1.2345")).to_string(), "1.2");
    let step = digits(&[("minimumFractionDigits", 2.0), ("maximumFractionDigits", 2.0), ("roundingIncrement", 25.0)], &[]);
    assert_eq!(step.round(&dec("1.13")).to_string(), "1.25");
    let pad =
        digits(&[("minimumIntegerDigits", 3.0), ("minimumFractionDigits", 2.0)], &[("trailingZeroDisplay", "stripIfInteger")]);
    assert_eq!(pad.round(&dec("7")).to_string(), "007");
    assert_eq!(pad.round(&dec("7.5")).to_string(), "007.50");
}

#[test]
fn styles_format_with_locale_affixes() {
    assert_eq!(fmt("en-US", &[], 1234.5678), "1,234.568");
    let cents = [("minimumFractionDigits", "2"), ("maximumFractionDigits", "2")];
    assert_eq!(fmt("de-DE", &[("style", "currency"), ("currency", "EUR"), cents[0], cents[1]], -1234.5), "-1.234,50\u{a0}€");
    assert_eq!(
        fmt("en-US", &[("style", "currency"), ("currency", "USD"), ("currencyDisplay", "code"), cents[0], cents[1]], 1.0),
        "USD\u{a0}1.00"
    );
    assert_eq!(
        fmt("en-US", &[("style", "currency"), ("currency", "USD"), ("currencySign", "accounting"), cents[0], cents[1]], -5.0),
        "($5.00)"
    );
    assert_eq!(fmt("fr-FR", &[("style", "percent"), ("maximumFractionDigits", "0")], 0.256), "26\u{a0}%");
    assert_eq!(fmt("en-US", &[("style", "percent"), ("signDisplay", "always")], 0.5), "+50%");
    assert_eq!(
        fmt(
            "en-US",
            &[
                ("notation", "compact"),
                ("roundingType", "morePrecision"),
                ("maximumFractionDigits", "0"),
                ("maximumSignificantDigits", "2")
            ],
            1234.0
        ),
        "1.2K"
    );
    assert_eq!(
        fmt(
            "en-US",
            &[
                ("notation", "compact"),
                ("roundingType", "morePrecision"),
                ("maximumFractionDigits", "0"),
                ("maximumSignificantDigits", "2")
            ],
            999_999.0
        ),
        "1M"
    );
    assert_eq!(fmt("en-US", &[("signDisplay", "exceptZero")], -0.0), "0");
    assert_eq!(fmt("en-US", &[("signDisplay", "always")], f64::NAN), "+NaN");
    assert_eq!(fmt("ar-EG", &[], -1.5), "\u{61c}-\u{661}\u{66b}\u{665}");
    assert!(matches!(NumberFormat::new("en-US", &Data::map([("style", Data::str("unit"))])), Err(Error::Type(_))));
    let parsec = Data::map([("style", Data::str("unit")), ("unit", Data::str("parsec"))]);
    assert!(matches!(NumberFormat::new("en-US", &parsec), Err(Error::Range(_))));
}

#[test]
fn parts_classify_affixes() {
    let o = Data::map([("style", Data::str("currency")), ("currency", Data::str("EUR"))]);
    let parts = NumberFormat::new("fr-FR", &o).unwrap().format(&from_f64(-1234.5)).unwrap();
    let kinds: Vec<_> = parts.0.iter().map(|p| p.kind).collect();
    assert_eq!(kinds, ["minusSign", "integer", "group", "integer", "decimal", "fraction", "literal", "currency"]);
    let o = Data::map([
        ("notation", Data::str("compact")),
        ("compactDisplay", Data::str("long")),
        ("roundingType", Data::str("morePrecision")),
        ("maximumFractionDigits", Data::Num(0.0)),
        ("maximumSignificantDigits", Data::Num(2.0)),
    ]);
    let parts = NumberFormat::new("en-US", &o).unwrap().format(&from_f64(1_200_000.0)).unwrap();
    assert_eq!(parts.0.last().map(|p| (p.kind, p.text.as_str())), Some(("compact", "million")));
}

#[test]
fn currency_digits_and_numbering_systems() {
    assert_eq!(currency_digits("USD").unwrap(), 2);
    assert_eq!(currency_digits("JPY").unwrap(), 0);
    assert_eq!(currency_digits("BHD").unwrap(), 3);
    assert!(currency_digits("US").is_err());
    assert_eq!(numbering_of("abc ١٢"), "arab");
    assert_eq!(numbering_of("no digits"), "latn");
    assert_eq!(numbering_for(&"ar-EG".parse().unwrap(), None), "arab");
    assert_eq!(numbering_for(&"en-US-u-nu-thai".parse().unwrap(), None), "thai");
}
