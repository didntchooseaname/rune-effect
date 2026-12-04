use rune::accesskit::{Action, ActionData};
use rune::{Key, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

fn surface() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-surface");
    rt
}

/// Scrolls the gallery until `id` is inside the window, and returns its rect.
fn reveal(rt: &mut Runtime<EffectUi>, id: &str) -> [f32; 4] {
    for _ in 0..40 {
        let r = find(rt, id).unwrap_or_else(|| panic!("no `{id}`")).rect;
        if r[1] >= 0.0 && r[1] + r[3] <= 500.0 {
            return r;
        }
        rt.wheel(300.0, 260.0, if r[1] < 0.0 { 60.0 } else { -60.0 });
        settle(rt);
    }
    panic!("`{id}` never came into view")
}

fn typed(rt: &mut Runtime<EffectUi>, s: &str) {
    key(rt, Key::Text(s.into()));
}

#[test]
fn the_notes_textarea_takes_lines_and_grows() {
    let mut rt = surface();
    reveal(&mut rt, "notes-rows");
    let rows = find(&rt, "notes-rows").expect("the textarea's viewport").rect[3];
    tap(&mut rt, "notes");
    typed(&mut rt, "milk");
    key(&mut rt, Key::Enter);
    typed(&mut rt, "eggs");
    key(&mut rt, Key::Enter);
    typed(&mut rt, "bread");
    assert_eq!(text(&rt, "notes-count").as_deref(), Some("3 lines, 15 of 500"));
    assert!(find(&rt, "notes-rows").expect("viewport").rect[3] > rows, "it grew with its lines");
}

#[test]
fn the_password_field_stays_secure_and_its_tooltip_shows_keys() {
    let mut rt = surface();
    reveal(&mut rt, "password");
    tap(&mut rt, "password");
    assert!(rt.has_secure_focus());
    typed(&mut rt, "hunter2");
    tap(&mut rt, "reveal");
    assert_eq!(find(&rt, "reveal").and_then(|e| e.label).as_deref(), Some("Hide password"));
    assert!(find(&rt, "reveal").and_then(|e| e.help).is_some_and(|h| h.starts_with("Show the password")));
}

#[test]
fn icons_shapes_and_paint_build() {
    let rt = surface();
    for id in ["icon-check", "icon-star", "icon-badge"] {
        assert_eq!(find(&rt, id).expect(id).rect[2..], [20.0, 20.0], "{id}");
    }
    assert!(find(&rt, "spinner").and_then(|e| e.loop_phase).is_some(), "the spinner turns");
    assert_eq!(find(&rt, "chart").map(|e| e.role), Some("image"));
    assert_eq!(find(&rt, "glass-card").map(|e| e.backdrop_blur), Some(16.0));
    let blurred = find(&rt, "blur-card").expect("blur");
    assert_eq!((blurred.blur, blurred.layer_opacity), (2.0, 0.6));
    let grid = find(&rt, "paint-grid").expect("grid").rect;
    let (a, b) = (find(&rt, "gradient-card").expect("a").rect, find(&rt, "conic-card").expect("b").rect);
    assert_eq!(a[1], b[1], "one row");
    assert_eq!(b[0], a[0] + a[2] + 10.0, "a column gap apart");
    assert!(a[2] * 3.0 + 20.0 <= grid[2] + 0.5);
    let tree = rt.accessibility_json().to_string();
    assert!(tree.contains("Sales over eight weeks") && tree.contains("Verified"), "{tree}");
}

#[test]
fn a_span_link_presses_and_the_middle_of_a_path_is_cut() {
    let mut rt = surface();
    let line = reveal(&mut rt, "link-line");
    let at = (line[0] + 20.0, line[1] + line[3] / 2.0);
    rt.pointer_down(at.0, at.1);
    rt.pointer_up(at.0, at.1);
    settle(&mut rt);
    assert_eq!(text(&rt, "link-count").as_deref(), Some("The link was pressed 1 times"));
    let middle = find(&rt, "middle").expect("middle");
    assert!(middle.truncate || middle.text_cut, "a long path is cut short");
}

#[test]
fn the_pad_reports_moves_and_double_presses() {
    let mut rt = surface();
    let pad = reveal(&mut rt, "pad");
    rt.pointer_move(pad[0] + 30.0, pad[1] + 20.0);
    settle(&mut rt);
    assert_eq!(text(&rt, "pad-state").as_deref(), Some("30, 20"));
    let (x, y) = (pad[0] + 30.0, pad[1] + 20.0);
    for _ in 0..2 {
        rt.pointer_down(x, y);
        rt.pointer_up(x, y);
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(text(&rt, "doubles").as_deref(), Some("Double presses: 1"));
}

#[test]
fn a_custom_action_reaches_the_row() {
    let mut rt = surface();
    let tree = rt.accessibility_json().to_string();
    let at = tree.find("\"description\":\"Pin to top\"").expect("the pin action");
    let object = &tree[tree[..at].rfind('{').expect("open")..at + tree[at..].find('}').expect("close")];
    let id: i32 = object[object.find("\"id\":").expect("id") + 5..].split([',', '}']).next().and_then(|n| n.parse().ok()).expect("a number");
    assert!(rt.accessibility_action("action-row", Action::CustomAction, Some(ActionData::CustomAction(id))));
    settle(&mut rt);
    assert_eq!(text(&rt, "action-state").as_deref(), Some("Last action: pin"));
}

#[test]
fn the_sticky_header_stays_while_its_rows_scroll() {
    let mut rt = surface();
    let list = reveal(&mut rt, "sticky-list");
    let (x, y) = (list[0] + list[2] / 2.0, list[1] + list[3] / 2.0);
    let top = find(&rt, "sticky-head").expect("head").rect[1];
    rt.wheel(x, y, -80.0);
    settle(&mut rt);
    let head = find(&rt, "sticky-head").expect("head");
    assert_eq!(head.rect[1], top, "it stuck");
    assert!(head.stuck > 0.0);
}
