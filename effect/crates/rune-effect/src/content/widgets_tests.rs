use crate::content::tests::texts;
use crate::tests::{js, last, rect, runtime, settle};

#[test]
fn badges_take_semantic_variants_icons_and_the_mono_face() {
    let rt = runtime(
        r#"el(1, "badge", 0, { id: "failed", text: "Failed", variant: "danger", mono: true, icon: "<path d='M4 4h16v16H4z'/>" }, []);
           el(2, "badge", 0, { id: "passed", text: "Passed", variant: "success" }, []);
           el(3, "badge", 0, { id: "slow", text: "Slow", variant: "warning" }, []);"#,
    );
    let drawn = texts(&rt);
    for want in ["Failed", "Passed", "Slow"] {
        assert!(drawn.contains(want), "{want} in {drawn}");
    }
}

#[test]
fn content_follows_the_size_of_the_apps_text() {
    let body = r#"el(1, "badge", 0, { id: "passed", text: "Passed", variant: "success" }, []);"#;
    let height = |size: f32| {
        let mut app = crate::App::new("test", (400.0, 400.0), crate::tests::bundle(body));
        let text = rune::TextStyle::new(size, 400.0);
        app.options = crate::Options { clock: crate::ClockMode::Manual, text, ..crate::Options::default() };
        let mut rt = rune::App::new(crate::spec(app)).headless_runtime((400.0, 400.0), rune::Env::new(false, 1.0));
        settle(&mut rt);
        rect(&rt, "passed")[3]
    };
    let (body_size, twice) = (height(13.0), height(26.0));
    assert!(twice > body_size * 1.6, "a badge twice as tall: {body_size} then {twice}");
}

#[test]
fn loaders_spinners_and_progress_rings_take_their_new_props() {
    let rt = runtime(
        r#"el(1, "loader", 0, { id: "load", w: 24, playing: false, fps: 30, period: 1.5, color: "accent", essential: true }, []);
           el(2, "spinner", 0, { id: "spin", w: 20, color: "accent", essential: true }, []);
           el(3, "progressCircle", 0, { id: "ring", progress: 0.4, label: "Upload", valueText: "Two of five" }, []);"#,
    );
    let a11y = rt.accessibility_json().to_string();
    assert!(a11y.contains("Two of five"), "{a11y}");
    let essential = crate::style::check(crate::protocol::Prop::Essential, &rune_effect_js::Data::str("yes"));
    assert!(essential.is_err(), "essential is a boolean");
}

#[test]
fn a_skeleton_takes_its_size_and_stacks_lines() {
    let rt = runtime(
        r#"el(1, "skeleton", 0, { id: "block", w: 120, h: 18 }, []);
           el(2, "skeleton", 0, { id: "para", w: 200, lines: 3, color: "accent" }, []);"#,
    );
    let block = rect(&rt, "block");
    assert!((block[2] - 120.0).abs() < 0.5 && (block[3] - 18.0).abs() < 0.5, "{block:?}");
    assert!(rect(&rt, "para")[3] > block[3], "three lines stand taller than one");
}

#[test]
fn a_callout_draws_its_text_and_children_and_reports_closing() {
    let mut rt = runtime(
        r#"el(1, "callout", 0, { id: "note", w: 320, title: "Unsaved changes", description: "Save before closing.", variant: "warning" }, ["dismiss"]);
           el(2, "text", 1, { id: "more" }, []);
           r.createText(3, "Inside the callout"); r.insert(2, 3, -1);
           el(4, "callout", 0, { id: "plain", w: 320, title: "No icon", icon: false }, []);"#,
    );
    let drawn = texts(&rt);
    for want in ["Unsaved changes", "Save before closing.", "Inside the callout", "No icon"] {
        assert!(drawn.contains(want), "{want} in {drawn}");
    }
    let (x, y) = rt.find("close").expect("a close button");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("dismiss", "reason")), "close");
}

#[test]
fn a_description_list_draws_labels_and_values() {
    let rt = runtime(
        r#"el(1, "descriptionList", 0, { id: "facts", w: 300, label: "Build", items: [{ label: "Version", value: "1.4.2", mono: true }, { label: "Status", value: "Passed" }] }, []);
           el(2, "descriptionList", 0, { id: "stacked", w: 300, orientation: "vertical", items: [{ label: "Owner", value: "Ada" }] }, []);"#,
    );
    let drawn = texts(&rt);
    for want in ["Version", "1.4.2", "Status", "Passed", "Owner", "Ada"] {
        assert!(drawn.contains(want), "{want} in {drawn}");
    }
}

#[test]
fn a_narrow_split_pane_floats_its_second_child_and_reports_dismissal() {
    let mut rt = runtime(
        r##"el(1, "splitPane", 0, { id: "split", w: 300, h: 100, ratio: 0.7, minSizes: [100, 60], minApplies: "changes", overlayBelow: 400, overlayScrim: "#00000040" }, ["setvalue", "dismiss"]);
           el(2, "col", 1, { id: "left", grow: 1 }, []);
           el(3, "col", 1, { id: "right", grow: 1 }, []);"##,
    );
    settle(&mut rt);
    let [split, left] = [rect(&rt, "split"), rect(&rt, "left")];
    assert!(left[2] > split[2] - 2.0, "the first child fills the pane: {left:?} in {split:?}");
    rt.pointer_down(split[0] + 20.0, split[1] + 50.0);
    rt.pointer_up(split[0] + 20.0, split[1] + 50.0);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("dismiss", "reason")), "overlay");
}
