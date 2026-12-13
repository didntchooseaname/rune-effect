use rune::Runtime;
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

/// An element that shows, not one playing its exit transition.
fn shown(rt: &Runtime<EffectUi>, key: &str) -> bool {
    find(rt, key).is_some_and(|e| !e.exiting)
}

fn wait(rt: &mut Runtime<EffectUi>, secs: f64) {
    for _ in 0..(secs * 60.0) as usize {
        rt.frame(1.0 / 60.0);
    }
}

#[test]
fn toasts_show_close_and_time_out() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    tap(&mut rt, "toast-save");
    assert!(shown(&rt, "toast-saved-0"));
    assert!(rt.accessibility_json().to_string().contains("Draft 1 is on this device."));
    tap(&mut rt, "toast-fail");
    assert!(shown(&rt, "toast-failed"));
    tap(&mut rt, "toast-failed-close");
    assert!(!shown(&rt, "toast-failed"), "the close part dismisses it");
    tap(&mut rt, "toast-save");
    assert!(shown(&rt, "toast-saved-1"), "the viewport above the page lets presses through");
    wait(&mut rt, 2.5);
    assert!(!shown(&rt, "toast-saved-0") && !shown(&rt, "toast-saved-1"), "both timed out");
}

#[test]
fn a_hovered_toast_waits() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    tap(&mut rt, "toast-save");
    let (x, y) = rt.find("toast-saved-0").expect("toast");
    rt.pointer_move(x, y);
    settle(&mut rt);
    wait(&mut rt, 3.0);
    assert!(shown(&rt, "toast-saved-0"), "hovering pauses the timeout");
    rt.pointer_move(5.0, 5.0);
    settle(&mut rt);
    wait(&mut rt, 2.5);
    assert!(!shown(&rt, "toast-saved-0"));
}

/// Wheels the page until `key` is inside the window.
fn reveal(rt: &mut Runtime<EffectUi>, key: &str) -> [f32; 4] {
    for _ in 0..40 {
        let r = find(rt, key).unwrap_or_else(|| panic!("no `{key}`")).rect;
        if r[1] >= 0.0 && r[1] + r[3] <= 500.0 {
            return r;
        }
        rt.wheel(300.0, 40.0, if r[1] < 0.0 { 80.0 } else { -80.0 });
        settle(rt);
    }
    panic!("`{key}` never came into view");
}

#[test]
fn avatars_show_the_image_once_it_decodes_and_fall_back_otherwise() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    for _ in 0..2_000 {
        if !shown(&rt, "avatar-photo-fallback") && find(&rt, "avatar-missing-fallback").is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(2));
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert!(!shown(&rt, "avatar-photo-fallback"), "the decoded photo replaced the initials");
    assert!(find(&rt, "avatar-photo-image").is_some_and(|e| e.opacity > 0.5));
    assert_eq!(text(&rt, "avatar-missing-fallback").as_deref(), Some("BK"));
    assert_eq!(text(&rt, "avatar-none-fallback").as_deref(), Some("CM"));
    assert!(find(&rt, "avatar-none-image").is_none());
}

#[test]
fn the_file_drop_takes_accepted_files_and_reports_the_rest() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    let r = reveal(&mut rt, "dropzone");
    let at = Some((r[0] + r[2] / 2.0, r[1] + r[3] / 2.0));
    rt.drag_files(vec!["/tmp/photo.png".into()], at);
    settle(&mut rt);
    assert_eq!(text(&rt, "dropzone-note").as_deref(), Some("Release to add"));
    rt.drop_files(vec!["/tmp/photo.png".into(), "/tmp/notes.md".into(), "/tmp/tool.exe".into()], at);
    settle(&mut rt);
    assert_eq!(text(&rt, "dropzone-files").as_deref(), Some("photo.png, notes.md"));
    assert_eq!(text(&rt, "dropzone-note").as_deref(), Some("Skipped tool.exe (invalid-type)"));
}

#[test]
fn the_virtual_list_draws_only_rows_near_the_view() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    let r = reveal(&mut rt, "list-viewport");
    assert_eq!(text(&rt, "list-range").as_deref(), Some("Showing 1 to 6 of 10000"));
    assert!(find(&rt, "list-0").is_some() && find(&rt, "list-40").is_none());
    for _ in 0..10 {
        rt.wheel(r[0] + 20.0, r[1] + 20.0, -100.0);
        settle(&mut rt);
    }
    let range = text(&rt, "list-range").unwrap_or_default();
    assert!(!range.starts_with("Showing 1 to"), "the window moved: {range}");
    assert!(find(&rt, "list-0").is_none(), "rows far above are dropped");
    tap(&mut rt, "list-jump");
    settle(&mut rt);
    assert_eq!(text(&rt, "list-range").as_deref(), Some("Showing 5001 to 5006 of 10000"));
    assert!(find(&rt, "list-5000").is_some_and(|e| (e.rect[1] - r[1]).abs() < 2.0), "row 5001 sits at the top");
}

#[test]
fn the_sortable_list_moves_rows_by_keyboard_and_by_drag() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    reveal(&mut rt, "chore-Trash");
    tap(&mut rt, "chore-Dishes-handle");
    assert_eq!(text(&rt, "chores-status").as_deref(), Some("Dishes: picked up 1 of 4"));
    key(&mut rt, rune::Key::Escape);
    assert_eq!(text(&rt, "chores-status").as_deref(), Some("Dishes: back at 1 of 4"));
    key(&mut rt, rune::Key::Text(" ".into()));
    assert_eq!(text(&rt, "chores-status").as_deref(), Some("Dishes: picked up 1 of 4"), "Space picks it up again");
    key(&mut rt, rune::Key::Down);
    key(&mut rt, rune::Key::Down);
    assert_eq!(text(&rt, "chores-status").as_deref(), Some("Dishes: moving to 3 of 4"));
    key(&mut rt, rune::Key::Enter);
    assert_eq!(text(&rt, "chores-order").as_deref(), Some("Laundry, Plants, Dishes, Trash"));
    assert!(find(&rt, "chore-Dishes-handle").is_some_and(|e| e.focused), "the moved row's handle keeps focus");
    let r = reveal(&mut rt, "chore-Trash");
    let (x, y) = (r[0] + r[2] - 20.0, r[1] + r[3] / 2.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y - 40.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y - 68.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y - 68.0);
    settle(&mut rt);
    assert_eq!(text(&rt, "chores-order").as_deref(), Some("Laundry, Trash, Plants, Dishes"));
}

#[test]
fn the_virtual_grid_windows_both_axes() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    let r = reveal(&mut rt, "grid-viewport");
    assert!(find(&rt, "cell-0-0").is_some());
    assert!(find(&rt, "cell-0-20").is_none(), "far columns aren't drawn");
    assert!(find(&rt, "cell-200-0").is_none(), "far rows aren't drawn");
    for _ in 0..10 {
        rt.wheel(r[0] + 20.0, r[1] + 20.0, -100.0);
        settle(&mut rt);
    }
    assert!(find(&rt, "cell-0-0").is_none(), "rows scrolled past are dropped");
    let shown = rt.elements().into_iter().filter(|e| e.key.as_deref().is_some_and(|k| k.starts_with("cell-"))).count();
    assert!(shown > 0 && shown < 1000, "a window of cells: {shown}");
}

#[test]
fn the_scroll_area_thumb_follows_the_wheel_and_drags_the_viewport() {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-data");
    assert_eq!(text(&rt, "inbox-edges").as_deref(), Some("More below"));
    let thumb = find(&rt, "inbox-thumb").expect("thumb").rect;
    let (x, y) = rt.find("inbox-viewport").expect("viewport");
    rt.wheel(x, y, -60.0);
    settle(&mut rt);
    assert_eq!(text(&rt, "inbox-edges").as_deref(), Some("More above and below"));
    let moved = find(&rt, "inbox-thumb").expect("thumb").rect;
    assert!(moved[1] > thumb[1], "the thumb moved down: {thumb:?} {moved:?}");
    let track = find(&rt, "inbox-track").expect("track").rect;
    let (tx, ty) = (moved[0] + moved[2] / 2.0, moved[1] + moved[3] / 2.0);
    rt.pointer_down(tx, ty);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(tx, track[1] + track[3] + 40.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(tx, track[1] + track[3] + 40.0);
    settle(&mut rt);
    assert_eq!(text(&rt, "inbox-edges").as_deref(), Some("More above"), "dragged to the end");
}
