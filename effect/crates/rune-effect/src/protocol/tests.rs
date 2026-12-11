use super::*;

#[test]
fn ids_round_trip_through_names() {
    for (i, p) in Prop::ALL.iter().enumerate() {
        assert_eq!(*p as usize, i);
        assert_eq!(Prop::from_name(p.name()), Some(*p));
        assert_eq!(Prop::from_id(i as u32), Some(*p));
    }
    assert!(Event::ALL.len() <= MAX_EVENTS, "event masks are two exact JavaScript integers");
    assert_eq!(mask_of(2f64.powi(40) + 2.0, 0.0), (1 << 40) | 2);
    assert_eq!(mask_of(1.0, 2.0), 1 | (1 << 54));
    assert_eq!(mask_of(-1.0, f64::NAN), 0);
}

#[test]
fn protocol_ts_is_in_sync() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/ui-rune/src/internal/protocol.ts");
    let want = protocol_ts();
    if std::env::var_os("RUNE_EFFECT_BLESS").is_some() {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, &want).unwrap();
        return;
    }
    // Checkouts may convert line endings (Windows).
    let got = std::fs::read_to_string(&path).unwrap_or_default().replace("\r\n", "\n");
    assert!(got == want, "{} is stale: run `RUNE_EFFECT_BLESS=1 cargo test -p rune-effect protocol`", path.display());
}
