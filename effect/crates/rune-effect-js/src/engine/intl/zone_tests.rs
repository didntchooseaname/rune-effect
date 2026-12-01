use super::*;

fn at(s: &str) -> f64 {
    // Seconds since the epoch for the UTC instants used below.
    let table = [
        ("2024-03-10T06:59:59Z", 1_710_053_999.0),
        ("2024-03-10T07:00:00Z", 1_710_054_000.0),
        ("2024-03-31T00:59:59Z", 1_711_846_799.0),
        ("2024-03-31T01:00:00Z", 1_711_846_800.0),
        ("2024-04-06T14:59:59Z", 1_712_415_599.0),
        ("2024-04-06T15:00:00Z", 1_712_415_600.0),
    ];
    table.iter().find(|(k, _)| *k == s).map(|(_, v)| v * 1000.0).unwrap()
}

#[test]
fn offsets_parse_in_the_three_iso_forms_only() {
    assert_eq!(parse_offset("+05"), Some(5 * 3600));
    assert_eq!(parse_offset("+0530"), Some(5 * 3600 + 1800));
    assert_eq!(parse_offset("-08:00"), Some(-8 * 3600));
    for bad in ["05:30", "+5", "+05:3", "+24:00", "+05:60", "\u{2212}05:00", "+05:30:00"] {
        assert_eq!(parse_offset(bad), None, "{bad}");
    }
    assert_eq!(format_offset(-(5 * 3600 + 1800)), "-05:30");
    assert_eq!(format_offset(0), "+00:00");
}

#[test]
fn names_resolve_case_insensitively_and_utc_aliases_collapse() {
    let zones = Zones::new();
    assert_eq!(zones.resolve("america/new_york").unwrap().id, "America/New_York");
    assert_eq!(zones.resolve("Asia/Calcutta").unwrap().id, "Asia/Calcutta");
    for utc in ["UTC", "utc", "Etc/UTC", "GMT", "Etc/GMT", "Zulu"] {
        assert_eq!(zones.resolve(utc).unwrap().id, "UTC", "{utc}");
    }
    assert_eq!(zones.resolve("+0530").unwrap().id, "+05:30");
    assert!(matches!(zones.resolve("Mars/Olympus"), Err(Error::Range(_))));
    assert!(matches!(zones.resolve("Europe/Pariß"), Err(Error::Range(_))));
}

#[test]
fn offsets_follow_daylight_saving_transitions() {
    let zones = Zones::new();
    let offset = |zone: &str, s: &str| zones.offset(&zones.resolve(zone).unwrap(), at(s)) / 60;
    assert_eq!(offset("America/New_York", "2024-03-10T06:59:59Z"), -300);
    assert_eq!(offset("America/New_York", "2024-03-10T07:00:00Z"), -240);
    assert_eq!(offset("Europe/Paris", "2024-03-31T00:59:59Z"), 60);
    assert_eq!(offset("Europe/Paris", "2024-03-31T01:00:00Z"), 120);
    assert_eq!(offset("Asia/Kolkata", "2024-03-10T07:00:00Z"), 330);
    assert_eq!(offset("Australia/Lord_Howe", "2024-04-06T14:59:59Z"), 660);
    assert_eq!(offset("Australia/Lord_Howe", "2024-04-06T15:00:00Z"), 630);
    assert_eq!(offset("-08:00", "2024-03-10T07:00:00Z"), -480);
}

#[test]
fn offsets_exist_across_the_whole_ecmascript_time_range() {
    let zones = Zones::new();
    let ny = zones.resolve("America/New_York").unwrap();
    // Before 1883 New York used local mean time; far in the future the final rule applies.
    assert_eq!(zones.offset(&ny, -8.64e15), -(4 * 3600 + 56 * 60 + 2));
    assert!([-5 * 3600, -4 * 3600].contains(&zones.offset(&ny, 8.64e15)));
}
