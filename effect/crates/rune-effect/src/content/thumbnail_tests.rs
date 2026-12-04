use crate::content::tests::count;
use crate::tests::{js, last, rect, runtime};

#[test]
fn a_thumbnail_that_cannot_decode_reports_why() {
    let mut rt = runtime(
        r#"el(1, "thumbnail", 0, { id: "frame", w: 80, h: 45, src: "missing-clip.mp4", time: 1.5, precision: "keyframe", maxSize: 160, fit: "cover" }, ["load", "error"]);"#,
    );
    for _ in 0..400 {
        if js(&rt, &last("error", "message")) != "undefined" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    assert_ne!(js(&rt, &last("error", "message")), "undefined", "a missing clip fails");
    assert_eq!(count(&rt, "load"), "0");
    assert_eq!(rect(&rt, "frame")[2..], [80.0, 45.0]);
}

#[test]
fn thumbnail_props_are_checked() {
    use crate::protocol::Prop;
    use rune_effect_js::Data;
    assert!(crate::style::check(Prop::Precision, &Data::str("fast")).is_err());
    assert!(crate::style::check(Prop::Time, &Data::Num(-1.0)).is_err());
    assert_eq!(crate::style::check(Prop::MaxSize, &Data::Num(640.0)), Ok(()));
}
