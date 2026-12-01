use super::*;

const WINTER: f64 = 1_704_449_107_123.0; // 2024-01-05T10:05:07.123Z

fn options(fields: &[(&'static str, &str)]) -> Data {
    Data::map(fields.iter().map(|(k, v)| {
        let v = match *k {
            "fractionalSecondDigits" => Data::Num(v.parse().unwrap()),
            "hour12" => Data::Bool(*v == "true"),
            _ => Data::str(v),
        };
        (*k, v)
    }))
}

fn format(tag: &str, fields: &[(&'static str, &str)], ms: f64) -> String {
    let zones = Zones::new();
    DateFormat::new(&zones, tag, &options(fields), "UTC").unwrap().format(&zones, ms).unwrap().text()
}

fn kinds(p: &Pieces) -> Vec<&'static str> {
    p.0.iter().map(|p| p.kind).collect()
}

#[test]
fn patterns_tokenize_and_render_back() {
    let p = "h:mm a 'o''clock' EEEE";
    let toks = Tok::parse(p);
    assert_eq!(toks[0], Tok::Field('h', 1));
    assert_eq!(toks[5], Tok::Lit(" 'o''clock' ".into()));
    assert_eq!(Tok::render(&toks), p);
}

#[test]
fn widths_change_within_numeric_or_text_kinds_only() {
    let o = options(&[("year", "numeric"), ("month", "long"), ("day", "2-digit")]);
    assert_eq!(adjust("y年M月d日", &o, false, None, true), "y年M月dd日");
    let o = options(&[("month", "short"), ("weekday", "long")]);
    assert_eq!(adjust("EEE, MMMM d", &o, false, None, true), "EEEE, MMM d");
    let o = options(&[("hour", "2-digit"), ("minute", "2-digit")]);
    assert_eq!(adjust("h:mm a", &o, false, Some(Hc::H11), false), "KK:mm a");
    let o = options(&[("hour", "numeric"), ("minute", "2-digit")]);
    assert_eq!(adjust("HH:mm", &o, false, Some(Hc::H24), false), "k:mm");
    assert_eq!(adjust("HH:mm", &o, false, Some(Hc::H23), true), "H:mm");
    assert_eq!(adjust("HH:mm", &o, true, Some(Hc::H23), false), "HH:mm");
}

#[test]
fn effects_offset_format_matches_node() {
    let effect = [
        ("day", "numeric"),
        ("month", "numeric"),
        ("year", "numeric"),
        ("era", "short"),
        ("hour", "numeric"),
        ("minute", "numeric"),
        ("second", "numeric"),
        ("timeZoneName", "longOffset"),
        ("fractionalSecondDigits", "3"),
        ("hourCycle", "h23"),
        ("timeZone", "America/New_York"),
    ];
    let zones = Zones::new();
    let f = DateFormat::new(&zones, "en-US", &options(&effect), "UTC").unwrap();
    let parts = f.format(&zones, WINTER).unwrap();
    assert_eq!(parts.text(), "1/5/2024 AD, 05:05:07.123 GMT-05:00");
    assert_eq!(
        kinds(&parts),
        [
            "month",
            "literal",
            "day",
            "literal",
            "year",
            "literal",
            "era",
            "literal",
            "hour",
            "literal",
            "minute",
            "literal",
            "second",
            "literal",
            "fractionalSecond",
            "literal",
            "timeZoneName"
        ]
    );
    assert_eq!(f.resolved.get("hourCycle"), Some(&Data::str("h23")));
    assert_eq!(f.resolved.get("timeZone"), Some(&Data::str("America/New_York")));
    let utc = DateFormat::new(&zones, "en-US", &options(&[("timeZoneName", "longOffset"), ("hour", "numeric")]), "UTC").unwrap();
    assert_eq!(utc.format(&zones, WINTER).unwrap().text(), "10 AM GMT+00:00");
}

#[test]
fn zone_names_switch_with_daylight_saving() {
    let ny = [("hour", "numeric"), ("minute", "2-digit"), ("timeZoneName", "short"), ("timeZone", "America/New_York")];
    assert_eq!(format("en-US", &ny, 1_710_053_999_000.0), "1:59 AM EST");
    assert_eq!(format("en-US", &ny, 1_710_054_000_000.0), "3:00 AM EDT");
    let paris = [("timeStyle", "full"), ("timeZone", "Europe/Paris")];
    assert_eq!(format("fr-FR", &paris, 1_711_846_800_000.0), "03:00:00 heure d’été d’Europe centrale");
    let kolkata = [("hour", "numeric"), ("minute", "2-digit"), ("timeZoneName", "shortOffset"), ("timeZone", "Asia/Kolkata")];
    assert_eq!(format("en-US", &kolkata, WINTER), "3:35 PM GMT+5:30");
}

#[test]
fn styles_and_components_across_locales() {
    assert_eq!(format("en-US", &[("dateStyle", "full")], WINTER), "Friday, January 5, 2024");
    assert_eq!(format("fr-FR", &[("dateStyle", "long"), ("timeStyle", "short")], WINTER), "5 janvier 2024 à 10:05");
    assert_eq!(format("de-DE", &[("year", "numeric"), ("month", "short"), ("day", "numeric")], WINTER), "5. Jan. 2024");
    assert_eq!(
        format("ja-JP", &[("weekday", "long"), ("year", "numeric"), ("month", "long"), ("day", "numeric")], WINTER),
        "2024年1月5日金曜日"
    );
    assert_eq!(
        format("ar-EG", &[("dateStyle", "short")], WINTER),
        "\u{665}\u{200f}/\u{661}\u{200f}/\u{662}\u{660}\u{662}\u{664}"
    );
    assert_eq!(format("en-US", &[("hour", "numeric"), ("hour12", "false")], WINTER), "10");
    assert_eq!(format("ja-JP", &[("hour", "numeric"), ("minute", "2-digit"), ("hourCycle", "h11")], WINTER), "午前10:05");
}

#[test]
fn ranges_collapse_shared_fields() {
    let zones = Zones::new();
    let f =
        DateFormat::new(&zones, "en-US", &options(&[("year", "numeric"), ("month", "long"), ("day", "numeric")]), "UTC").unwrap();
    assert_eq!(f.format_range(&zones, WINTER, WINTER + 3_600_000.0).unwrap().text(), "January 5, 2024");
    assert_eq!(
        f.format_range(&zones, WINTER, WINTER + 2.0 * MS_PER_DAY).unwrap().text(),
        "January 5\u{2009}\u{2013}\u{2009}7, 2024"
    );
    let parts = f.format_range(&zones, WINTER, WINTER + 40.0 * MS_PER_DAY).unwrap();
    assert_eq!(parts.text(), "January 5\u{2009}\u{2013}\u{2009}February 14, 2024");
    let sources: Vec<_> = parts.0.iter().map(|p| p.source.unwrap()).collect();
    assert_eq!(
        sources,
        ["startRange", "startRange", "startRange", "shared", "endRange", "endRange", "endRange", "shared", "shared"]
    );
    let t = DateFormat::new(&zones, "en-US", &options(&[("hour", "numeric"), ("minute", "2-digit")]), "UTC").unwrap();
    assert_eq!(t.format_range(&zones, WINTER, WINTER + 3_600_000.0).unwrap().text(), "10:05\u{2009}\u{2013}\u{2009}11:05 AM");
}

#[test]
fn invalid_input_is_a_range_error() {
    let zones = Zones::new();
    let f = DateFormat::new(&zones, "en-US", &Data::Nil, "UTC").unwrap();
    for bad in [f64::NAN, f64::INFINITY, 8.64e15 + 1.0] {
        assert!(matches!(f.format(&zones, bad), Err(Error::Range(_))));
    }
    assert!(f.format(&zones, -8.64e15).is_ok());
    assert!(matches!(DateFormat::new(&zones, "en-US", &options(&[("timeZone", "Nowhere/City")]), "UTC"), Err(Error::Range(_))));
    assert!(matches!(DateFormat::new(&zones, "en-US", &options(&[("dayPeriod", "short")]), "UTC"), Err(Error::Range(_))));
}
