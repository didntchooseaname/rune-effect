use rune::accesskit::{Action, ActionData};

use crate::tests::{js, last, runtime, settle};

const TABLE: &str = r#"
el(1, "col", 0, { id: "table", role: "table", label: "Files", rowCount: 40, colCount: 3, description: "Sorted by name", busy: true }, []);
el(2, "row", 1, { id: "head", role: "row", rowIndex: 1 }, []);
el(3, "view", 2, { id: "name", role: "columnheader", label: "Name", sorted: "ascending", colIndex: 1, colSpan: 2 }, []);
el(4, "row", 1, { id: "row-9", role: "row", rowIndex: 9, posInSet: 9, setSize: 40 }, []);
el(5, "view", 4, { id: "cell", role: "cell", label: "a.txt", rowSpan: 2, testId: "file-cell" }, []);
el(6, "view", 0, { id: "email", role: "textbox", label: "Email", required: true, invalid: true, roleDescription: "address field", keyShortcuts: "Ctrl+E" }, []);
el(7, "view", 0, { id: "status", role: "status", label: "Saved", live: "assertive" }, []);
el(8, "view", 0, { id: "deco", label: "Decoration", a11yHidden: true, w: 10, h: 10 }, []);
el(9, "view", 0, { id: "combo", role: "combobox", label: "City", autoComplete: "list", owns: "cities", valueText: "Paris" }, []);
el(10, "view", 0, { id: "cities", role: "listbox", label: "Cities", multiselectable: true }, []);
el(11, "view", 0, { id: "feed", role: "region", label: "Feed" }, []);
el(12, "view", 11, { id: "post", role: "article", label: "Post", posInSet: 3, setSize: 12 }, []);
"#;

#[test]
fn accessibility_props_reach_the_accessibility_tree() {
    let rt = runtime(TABLE);
    let tree = rt.accessibility_json().to_string();
    for want in [
        "\"rowCount\":40",
        "\"columnCount\":3",
        "Sorted by name",
        "\"rowIndex\":9",
        "\"columnSpan\":2",
        "\"rowSpan\":2",
        "\"position\":9",
        "\"setSize\":12",
        "address field",
        "\"required\"",
        "\"invalid\"",
        "Ctrl+E",
        "\"multiselectable\"",
        "\"owns\"",
        "Paris",
    ] {
        assert!(tree.contains(want), "{want} missing from {tree}");
    }
    assert!(!tree.contains("Decoration"), "hidden from assistive technology");
    let cell = rt.elements().into_iter().find(|e| e.key.as_deref() == Some("cell")).expect("cell");
    assert_eq!(cell.test_id.as_deref(), Some("file-cell"));
}

#[test]
fn custom_actions_send_the_action_event() {
    let mut rt = runtime(
        r#"el(1, "row", 0, { id: "row-1", role: "article", label: "Row one", focusable: true, w: 100, h: 30,
          actions: ["open", { name: "pin", label: "Pin to top" }] }, ["action"]);"#,
    );
    let text = rt.accessibility_json().to_string();
    let id = action_id(&text, "Pin to top").unwrap_or_else(|| panic!("no custom action in {text}"));
    assert!(rt.accessibility_action("row-1", Action::CustomAction, Some(ActionData::CustomAction(id))));
    settle(&mut rt);
    assert_eq!(js(&rt, &last("action", "name")), "pin");
}

#[test]
fn magic_tap_goes_from_the_focused_element_to_the_nearest_handler() {
    let mut rt = runtime(
        r#"el(1, "col", 0, { id: "player", w: 200, h: 100, role: "group", label: "Player" }, ["magictap"]);
        el(2, "view", 1, { id: "play", w: 40, h: 20, role: "button", label: "Play", focusable: true }, []);"#,
    );
    rt.key(rune::KeyEvent { key: rune::Key::Tab, mods: rune::Mods::default() });
    settle(&mut rt);
    assert!(rt.perform_magic_tap(), "the player takes it");
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'magictap').map((e) => e.id).join()"), "1");
}

#[test]
fn rune_finds_and_clicks_elements_by_role_and_computed_name() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "save", w: 60, h: 30, role: "button", label: "Save" }, ["press"]);
        el(2, "view", 0, { id: "trash", w: 30, h: 30, role: "button", help: "Delete" }, ["press"]);
        el(3, "text", 0, { id: "title", role: "heading", level: 1 }, []);
        r.createText(4, "Inbox"); r.insert(3, 4, -1);"#,
    );
    let key = |found: Result<rune::ElementInfo, _>| found.ok().and_then(|e| e.key);
    assert_eq!(key(rt.find_by_role("button", "Save")).as_deref(), Some("save"));
    assert_eq!(key(rt.find_by_role("heading", "Inbox")).as_deref(), Some("title"));
    let trash = rt.elements().into_iter().find(|e| e.key.as_deref() == Some("trash")).expect("trash");
    assert_eq!(trash.accessible_name.as_deref(), Some("Delete"), "a tooltip names an unlabelled button");
    rt.click_by_role("button", "Delete");
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'press').map((e) => e.id).join()"), "2");
}

/// The id of the custom action described `description`, from the tree's JSON.
fn action_id(json: &str, description: &str) -> Option<i32> {
    let at = json.find(&format!("\"description\":\"{description}\""))?;
    let (start, end) = (json[..at].rfind('{')?, at + json[at..].find('}')?);
    let object = &json[start..end];
    let id = &object[object.find("\"id\":")? + 5..];
    id.split([',', '}']).next()?.parse().ok()
}

#[test]
fn a_tooltip_shows_its_keys_and_only_when_truncated_if_asked() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "save", w: 60, h: 30, help: "Save", helpKeys: ["mod", "S"], helpSide: "bottom", helpDelay: 0 }, []);
        el(2, "text", 0, { id: "short", w: 300, help: "Short", helpWhenTruncated: true, truncate: true }, []);
        r.createText(3, "fits"); r.insert(2, 3, -1);"#,
    );
    let help = rt.elements().into_iter().find(|e| e.key.as_deref() == Some("save")).and_then(|e| e.help);
    assert!(help.is_some_and(|h| h.starts_with("Save")), "the tooltip text and its keys");
    let (x, y) = rt.find("save").expect("save");
    rt.pointer_move(x, y);
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
    assert!(rt.help_tooltip().is_some_and(|(t, _)| t.starts_with("Save")), "shown without a delay");
}

#[test]
fn help_rows_stack_under_the_first_with_their_own_keys() {
    use crate::protocol::Prop;
    use rune_effect_js::Data;
    let rt = runtime(
        r#"el(1, "view", 0, { id: "send", w: 60, h: 30, help: "Save", helpKeys: ["Enter"], helpRows: ["Send", { text: "Send later", keys: ["mod", "Enter"] }] }, []);"#,
    );
    let help = rt.elements().into_iter().find(|e| e.key.as_deref() == Some("send")).and_then(|e| e.help).unwrap_or_default();
    assert!(help.starts_with("Save") && help.contains("Send later"), "{help:?}");
    let bad = |v: Data| assert!(crate::style::check(Prop::HelpRows, &v).is_err(), "took {v:?}");
    bad(Data::str("Send"));
    bad(Data::List(vec![Data::map([("keys", Data::List(Vec::new()))])]));
}

#[test]
fn accessibility_overrides_build_and_are_checked() {
    use rune_effect_js::Data;

    use crate::protocol::Prop;
    use crate::style::check;

    let rt = runtime(
        r#"el(1, "col", 0, { id: "pane", w: 200, h: 100, role: "region", label: "Pane", a11yClip: true, a11yScrollY: [40, 0, 400], a11yOmitBounds: true }, []);
        el(2, "view", 1, { id: "tab", w: 40, h: 20, role: "tab", label: "First", a11ySelected: true, a11yFocused: true }, []);
        el(3, "col", 0, { id: "sheet", w: 100, h: 40, role: "dialog", label: "Sheet", a11yModal: true }, []);"#,
    );
    assert!(rt.accessibility_json().to_string().contains("Sheet"));
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    bad(Prop::A11yScrollY, Data::List(vec![Data::Num(0.0), Data::Num(10.0), Data::Num(5.0)]));
    bad(Prop::A11yScrollY, Data::Num(1.0));
    bad(Prop::A11ySelected, Data::str("yes"));
}
