use rune::{Key, Runtime};
use rune_effect::EffectUi;

use crate::tests::{find, key, runtime, settle, tap, text};

fn menus() -> Runtime<EffectUi> {
    let mut rt = runtime();
    tap(&mut rt, "tabs-tab-menus");
    rt
}

fn rect(rt: &Runtime<EffectUi>, key: &str) -> [f32; 4] {
    find(rt, key).unwrap_or_else(|| panic!("no `{key}`")).rect
}

fn focused(rt: &Runtime<EffectUi>, key: &str) -> bool {
    find(rt, key).is_some_and(|e| e.focused)
}

#[test]
fn a_menu_opens_under_its_trigger_and_picking_closes_it() {
    let mut rt = menus();
    tap(&mut rt, "actions");
    let (trigger, popup) = (rect(&rt, "actions"), rect(&rt, "actions-popup"));
    assert!(popup[1] >= trigger[1] + trigger[3] - 0.5, "below the trigger: {trigger:?} {popup:?}");
    assert!(focused(&rt, "duplicate"), "the first item takes focus");
    assert_eq!(find(&rt, "duplicate").map(|e| e.role), Some("menuitem"));
    tap(&mut rt, "duplicate");
    assert!(find(&rt, "actions-popup").is_none());
    assert_eq!(text(&rt, "menus-status").as_deref(), Some("Picked duplicate"));
}

#[test]
fn a_checkbox_item_stays_open_and_escape_closes_the_menu() {
    let mut rt = menus();
    tap(&mut rt, "actions");
    tap(&mut rt, "pin");
    assert_eq!(text(&rt, "menus-status").as_deref(), Some("Picked pin, pinned"));
    assert!(find(&rt, "actions-popup").is_some(), "a checkbox item keeps the menu open");
    key(&mut rt, Key::Escape);
    assert!(find(&rt, "actions-popup").is_none());
}

#[test]
fn arrow_keys_move_through_items_and_open_and_close_the_submenu() {
    let mut rt = menus();
    tap(&mut rt, "actions");
    key(&mut rt, Key::Down);
    assert!(focused(&rt, "share"), "Down moves to the next item");
    key(&mut rt, Key::Right);
    assert!(find(&rt, "share-popup").is_some(), "Right opens the submenu");
    assert!(focused(&rt, "mail"), "the submenu's first item takes focus");
    let (item, sub) = (rect(&rt, "share"), rect(&rt, "share-popup"));
    assert!(sub[0] >= item[0] + item[2] - 0.5 || sub[0] + sub[2] <= item[0] + 0.5, "beside its item: {item:?} {sub:?}");
    key(&mut rt, Key::Left);
    assert!(find(&rt, "share-popup").is_none(), "Left closes it");
    assert!(focused(&rt, "share"), "focus goes back to its item");
    key(&mut rt, Key::Right);
    tap(&mut rt, "link");
    assert!(find(&rt, "share-popup").is_none() && find(&rt, "actions-popup").is_none(), "picking closes both");
    assert_eq!(text(&rt, "menus-status").as_deref(), Some("Picked link"));
}

#[test]
fn a_context_menu_opens_at_the_pointer() {
    let mut rt = menus();
    let [x, y, w, h] = rect(&rt, "canvas");
    let (px, py) = (x + w * 0.3, y + h * 0.5);
    rt.secondary_down(px, py);
    rt.secondary_up(px, py);
    settle(&mut rt);
    let popup = rect(&rt, "context-popup");
    assert!((popup[0] - px).abs() < 1.0 && (popup[1] - py).abs() < 1.0, "at the pointer: {popup:?} {px} {py}");
    tap(&mut rt, "copy");
    assert!(find(&rt, "context-popup").is_none());
    assert_eq!(text(&rt, "menus-status").as_deref(), Some("Picked copy"));
}

#[test]
fn a_menubar_switches_menus_on_hover_while_one_is_open() {
    let mut rt = menus();
    tap(&mut rt, "bar-file");
    assert!(find(&rt, "file-popup").is_some());
    let (x, y) = rt.find("bar-edit").expect("edit trigger");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert!(find(&rt, "edit-popup").is_some(), "hovering the next trigger opens its menu");
    assert!(find(&rt, "file-popup").is_none(), "and closes the open one");
}

#[test]
fn the_navigation_menu_opens_on_press_switches_on_hover_and_closes_on_a_second_press() {
    let mut rt = menus();
    tap(&mut rt, "nav-products");
    let (trigger, popup) = (rect(&rt, "nav-products"), rect(&rt, "nav-popup"));
    assert!(popup[1] >= trigger[1] + trigger[3] - 0.5, "below its trigger: {trigger:?} {popup:?}");
    assert!(find(&rt, "nav-editor").is_some());
    let (x, y) = rt.find("nav-docs").expect("docs trigger");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert!(find(&rt, "nav-guides").is_some() && find(&rt, "nav-editor").is_none(), "hovering another trigger switches panels");
    tap(&mut rt, "nav-docs");
    assert!(find(&rt, "nav-popup").is_none(), "pressing the open trigger closes it, and resting there doesn't reopen it");
}

#[test]
fn the_preview_card_opens_after_the_pointer_rests_and_closes_when_it_leaves() {
    let mut rt = menus();
    let (x, y) = rt.find("preview-link").expect("link");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert!(find(&rt, "preview-card").is_none(), "not before the delay");
    settle(&mut rt);
    let (link, card) = (rect(&rt, "preview-link"), rect(&rt, "preview-card"));
    assert!(card[1] >= link[1] + link[3] - 0.5, "below the link: {link:?} {card:?}");
    rt.pointer_move(20.0, 500.0);
    settle(&mut rt);
    assert!(find(&rt, "preview-card").is_none(), "closed once the pointer left");
}

#[test]
fn a_press_above_the_drawer_closes_it() {
    let mut rt = menus();
    tap(&mut rt, "drawer-trigger");
    assert!(find(&rt, "drawer-popup").is_some(), "the drawer opened");
    rt.pointer_down(4.0, 4.0);
    rt.pointer_up(4.0, 4.0);
    settle(&mut rt);
    assert!(find(&rt, "drawer-popup").is_none(), "a press on the backdrop closed it");
}

#[test]
fn the_drawer_slides_up_from_the_bottom_and_a_swipe_down_closes_it() {
    let mut rt = menus();
    tap(&mut rt, "drawer-trigger");
    let popup = rect(&rt, "drawer-popup");
    assert!((popup[1] + popup[3] - 520.0).abs() < 1.0, "at the bottom edge: {popup:?}");
    let (x, y) = (popup[0] + popup[2] / 2.0, popup[1] + 20.0);
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y + 40.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y + 40.0);
    settle(&mut rt);
    assert!(find(&rt, "drawer-popup").is_some(), "a short swipe springs back");
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    rt.pointer_move(x, y + 120.0);
    rt.frame(1.0 / 60.0);
    rt.pointer_up(x, y + 120.0);
    settle(&mut rt);
    assert!(find(&rt, "drawer-popup").is_none(), "a long swipe closes it");
    tap(&mut rt, "drawer-trigger");
    key(&mut rt, Key::Escape);
    assert!(find(&rt, "drawer-popup").is_none());
}
