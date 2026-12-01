use super::*;

#[test]
fn tags_canonicalize_case_aliases_and_keyword_order() {
    let tags = |list: &[&str]| canonicalize(&list.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>());
    assert_eq!(
        tags(&["EN-us", "zh-hant-tw", "iw", "de-u-co-phonebk-ca-gregory", "en-US"]).unwrap(),
        ["en-US", "zh-Hant-TW", "he", "de-u-ca-gregory-co-phonebk"]
    );
    for bad in ["en_US", "", "x-private", "en-", "123"] {
        assert!(matches!(parse(bad), Err(Error::Range(_))), "{bad}");
    }
}

#[test]
fn resolution_picks_the_first_known_language_or_the_default() {
    let list = |l: &[&str]| l.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
    let (base, _) = resolve(&list(&["xx", "fr-FR-u-nu-arab"]), "en-US");
    assert_eq!(base.to_string(), "fr-FR");
    let (base, _) = resolve(&list(&["zz-ZZ"]), "de-DE");
    assert_eq!(base.to_string(), "de-DE");
    let (base, loc) = resolve(&list(&["ja-JP-u-ca-japanese-kn"]), "en-US");
    assert_eq!(base.to_string(), "ja-JP");
    assert_eq!(keyword(&loc, "ca").as_deref(), Some("japanese"));
    assert_eq!(keyword(&loc, "kn").as_deref(), Some("true"));
    assert_eq!(keyword(&loc, "nu"), None);
}

#[test]
fn locale_options_override_subtags_and_keywords() {
    let mut loc = parse("en-US").unwrap();
    let options = Data::map([("region", Data::str("GB")), ("hourCycle", Data::str("h23")), ("numeric", Data::Bool(true))]);
    apply(&mut loc, &options).unwrap();
    assert_eq!(loc.to_string(), "en-GB-u-hc-h23-kn");
    let fields = describe(&loc);
    assert_eq!(fields.get("baseName"), Some(&Data::str("en-GB")));
    assert_eq!(fields.get("hourCycle"), Some(&Data::str("h23")));
    assert_eq!(fields.get("numeric"), Some(&Data::Bool(true)));
    assert!(apply(&mut loc, &Data::map([("script", Data::str("L4tn"))])).is_err());
    assert!(apply(&mut loc, &Data::map([("calendar", Data::str("x"))])).is_err());
}

#[test]
fn week_info_uses_iso_weekday_numbers() {
    let info = |tag: &str| week_info(&parse(tag).unwrap());
    let us = info("en-US");
    assert_eq!(us.get("firstDay"), Some(&Data::Num(7.0)));
    assert_eq!(us.get("weekend"), Some(&Data::List(vec![Data::Num(6.0), Data::Num(7.0)])));
    assert_eq!(info("fr-FR").get("firstDay"), Some(&Data::Num(1.0)));
    let eg = info("ar-EG");
    assert_eq!(eg.get("firstDay"), Some(&Data::Num(6.0)));
    assert_eq!(eg.get("weekend"), Some(&Data::List(vec![Data::Num(5.0), Data::Num(6.0)])));
    assert_eq!(info("en-US-u-fw-mon").get("firstDay"), Some(&Data::Num(1.0)));
}

#[test]
fn supported_values_are_sorted_lists() {
    let zones = supported_values("timeZone").unwrap();
    assert!(zones.windows(2).all(|w| w[0] < w[1]));
    assert!(zones.iter().any(|z| z == "America/New_York") && zones.iter().any(|z| z == "UTC"));
    assert_eq!(supported_values("calendar").unwrap(), ["gregory", "iso8601"]);
    assert!(supported_values("numberingSystem").unwrap().iter().any(|n| n == "arab"));
    assert!(matches!(supported_values("weekday"), Err(Error::Range(_))));
}
