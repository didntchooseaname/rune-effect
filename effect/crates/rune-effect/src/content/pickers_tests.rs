use crate::content::tests::{count, texts};
use crate::tests::{js, last, runtime, settle};

fn press_text(rt: &mut rune::Runtime<crate::EffectUi>, text: &str) {
    let at = rt.elements().into_iter().find(|e| e.text.as_deref() == Some(text) || e.label.as_deref() == Some(text)).unwrap_or_else(|| panic!("{text} in {}", texts(rt))).rect;
    let (x, y) = (at[0] + at[2] / 2.0, at[1] + at[3] / 2.0);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

#[test]
fn a_number_pad_reports_each_key_and_its_action() {
    let mut rt = runtime(r#"el(1, "numberPad", 0, { id: "pin", w: 300, keys: ["decimal", "backspace"], title: "Done", label: "PIN" }, ["input", "submit"]);"#);
    press_text(&mut rt, "7");
    assert_eq!(js(&rt, &last("input", "key")), "7");
    press_text(&mut rt, "Done");
    assert_eq!(js(&rt, &last("input", "key")), "action");
    assert_eq!(count(&rt, "submit"), "1");
}

#[test]
fn a_wheel_picker_draws_its_options_and_reports_the_one_chosen() {
    let mut rt = runtime(
        r#"el(1, "wheelPicker", 0, { id: "size", w: 160, label: "Size", value: "s",
             items: [{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }] }, ["input"]);"#,
    );
    let drawn = texts(&rt);
    assert!(drawn.contains("Small") && drawn.contains("Medium"), "{drawn}");
    let row = crate::tests::rect(&rt, "size-row-1");
    let (x, y) = (row[0] + row[2] / 2.0, row[1] + row[3] / 2.0);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    for _ in 0..30 {
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(js(&rt, &last("input", "value")), "m", "{}", texts(&rt));
    assert_eq!(js(&rt, &last("input", "index")), "1");
}
