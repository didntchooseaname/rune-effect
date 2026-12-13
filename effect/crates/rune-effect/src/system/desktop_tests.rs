use std::time::Duration;

use rune::{EdrHeadroom, FrameLanded, Runtime};
use rune_effect_js::Data;

use super::tests::{eval, runtime, runtime_with};
use crate::EffectUi;
use crate::tests::{js, settle};

fn heard(rt: &Runtime<EffectUi>, event: &str) -> String {
    js(rt, &format!("heard.filter((h) => h.startsWith('{event}:')).join(' ')"))
}

fn answers(rt: &Runtime<EffectUi>) -> String {
    js(rt, "answers.join(' ')")
}

#[test]
fn the_clipboard_is_watched_on_request_and_its_revision_reads_without_its_content() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("clipboardWatch", { on: true }); ask("clipboardRevision", {}); ask("clipboardWatch", { on: false })"#);
    let answers = answers(&rt);
    assert!(answers.contains("clipboardWatch:{}") && answers.contains(r#"clipboardRevision:{"ok":{"#), "{answers}");
    assert!(!answers.contains("error"), "{answers}");
}

#[test]
fn a_magic_tap_no_element_took_reaches_the_app_which_may_claim_it() {
    let (mut rt, _) = runtime(
        "globalThis.claim = false;\n\
         r.listen((event, payload) => { heard.push(event + ':' + JSON.stringify(payload)); return event === 'magictap' && claim ? 2 : 0 });",
    );
    assert!(!rt.perform_magic_tap(), "unclaimed, iOS runs its own action");
    settle(&mut rt);
    assert_eq!(heard(&rt, "magictap"), "magictap:{}");
    eval(&mut rt, "claim = true");
    assert!(rt.perform_magic_tap(), "claimed by the app");
}

#[test]
fn an_app_badge_needs_a_dock_and_a_sleep_hold_lets_go_by_its_id() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("appBadge", { count: 3 }); ask("keepSystemAwake", { id: "export", on: false })"#);
    let answers = answers(&rt);
    assert!(answers.contains("keepSystemAwake:{}"), "{answers}");
    if !cfg!(any(target_os = "macos", target_os = "ios")) {
        assert!(answers.contains(r#"appBadge:{"error":"unsupported""#), "{answers}");
    }
}

#[test]
fn font_coverage_answers_from_another_thread() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("fontCoverage", { family: "No Such Family 7f3a", text: "abc" })"#);
    // The first lookup may scan the installed fonts.
    for _ in 0..2000 {
        if js(&rt, "answers[0]") != "undefined" {
            break;
        }
        std::thread::sleep(Duration::from_millis(5));
        settle(&mut rt);
    }
    assert_eq!(js(&rt, "answers[0]"), "fontCoverage:{}");
}

#[test]
fn the_keyboard_event_says_what_the_keyboard_leaves_visible() {
    let (mut rt, _) = runtime("");
    rt.set_keyboard_inset(120.0);
    rt.set_visible_viewport(Some([0.0, 0.0, 400.0, 180.0]));
    settle(&mut rt);
    let last = js(&rt, "heard.filter((h) => h.startsWith('keyboard:')).at(-1)");
    assert!(last.contains(r#""inset":120"#) && last.contains(r#""visible":{"x":0,"y":0,"width":400,"height":180}"#), "{last}");
    assert!(last.contains(r#""unoccludedWidth":400"#) && last.contains(r#""resizesViewport":false"#), "{last}");
}

#[test]
fn edr_headroom_reaches_the_app_only_while_it_listens() {
    let (mut rt, _) = runtime("");
    rt.set_edr_headroom(EdrHeadroom::new(2.0, 4.0, None));
    settle(&mut rt);
    assert_eq!(heard(&rt, "edrheadroom"), "");
    eval(&mut rt, r#"ask("edrHeadroom", { on: true })"#);
    settle(&mut rt);
    assert_eq!(heard(&rt, "edrheadroom"), r#"edrheadroom:{"current":2,"potential":4}"#);
    rt.set_edr_headroom(EdrHeadroom::new(3.0, 4.0, Some(2.0)));
    settle(&mut rt);
    assert!(heard(&rt, "edrheadroom").ends_with(r#"edrheadroom:{"current":3,"potential":4,"reference":2}"#));
    eval(&mut rt, r#"ask("edrHeadroom", { on: false })"#);
    rt.set_edr_headroom(EdrHeadroom::new(1.5, 4.0, None));
    settle(&mut rt);
    assert!(!heard(&rt, "edrheadroom").contains("1.5"));
}

#[test]
fn a_landed_frame_is_a_window_event() {
    let (mut rt, _) = runtime("");
    let landed = FrameLanded { frame: [10.0, 20.0, 320.0, 240.0], superseded: true };
    rt.update(|s, tx| super::hooks::frame_landed(s, landed, tx));
    settle(&mut rt);
    let heard = heard(&rt, "window");
    assert!(heard.contains(r#""type":"framelanded","x":10,"y":20,"width":320,"height":240,"superseded":true"#), "{heard}");
}

#[test]
fn window_opacity_frames_drags_and_cursors_are_checked_and_answered() {
    let frame = Data::map([("x", Data::Num(0.0)), ("y", Data::Num(0.0)), ("width", Data::Num(300.0)), ("height", Data::Num(200.0))]);
    let ok = Data::map([("opacity", Data::Num(0.5)), ("frame", frame), ("spring", Data::str("0.3:0.2"))]);
    assert_eq!(super::windows::check(&ok), Ok(()));
    assert_eq!(super::windows::check(&Data::map([("spring", Data::str("instant"))])), Ok(()));
    assert!(super::windows::check(&Data::map([("spring", Data::str("fast"))])).is_err());
    assert!(super::windows::check(&Data::map([("opacity", Data::str("half"))])).is_err());
    let (mut rt, _) = runtime("");
    eval(
        &mut rt,
        r#"ask("windowUpdate", { opacity: 0.5, frame: { x: 0, y: 0, width: 300, height: 200 }, spring: "instant" });
        ask("windowDrag", {});
        ask("windowDrag", { edge: "southEast" });
        ask("windowDrag", { edge: "up" });
        ask("windowCursor", { cursor: "wait" });
        ask("windowCursor", {});
        ask("windowCursor", { cursor: "spinner" });"#,
    );
    let answers = answers(&rt);
    assert!(answers.contains("windowUpdate:{}"), "{answers}");
    assert_eq!(answers.matches("windowDrag:{}").count(), 2, "{answers}");
    assert_eq!(answers.matches("windowCursor:{}").count(), 2, "{answers}");
    assert!(answers.contains(r#"windowDrag:{"error":"failed""#), "{answers}");
    assert!(answers.contains(r#"windowCursor:{"error":"failed","message":"no cursor `spinner`"}"#), "{answers}");
}

#[test]
fn files_dropped_on_a_tray_item_come_as_paths() {
    let dropped = rune::TrayEvent::FilesDropped(vec!["notes/a.txt".into(), "b.png".into()]);
    let files = Data::List(vec![Data::str("notes/a.txt"), Data::str("b.png")]);
    let want = Data::map([("tray", Data::str("status")), ("type", Data::str("files")), ("files", files)]);
    assert_eq!(super::native::tray_event("status", dropped), Some(want));
}

#[test]
fn the_app_hears_when_rune_closes_the_popup_menu_it_draws() {
    let body = r#"r.listen((event, payload) => { heard.push(event + ':' + JSON.stringify(payload)); return event === "popupmenu" ? 2 : 0 });"#;
    let (mut rt, _) = runtime_with(body, true);
    rt.window_focus(true);
    let open = r#"ask("popupMenu", { items: [{ id: "a", label: "A" }], x: 10, y: 10 })"#;
    eval(&mut rt, open);
    assert!(heard(&rt, "popupmenu").contains(r#""id":"a""#), "{}", heard(&rt, "popupmenu"));
    eval(&mut rt, r#"ask("popupResolve", { id: "a" })"#);
    assert_eq!(heard(&rt, "popupmenuclosed"), "", "an answered menu isn't closed by Rune");
    eval(&mut rt, open);
    rt.window_focus(false);
    settle(&mut rt);
    assert_eq!(heard(&rt, "popupmenuclosed"), "popupmenuclosed:{}");
    let answers = answers(&rt);
    assert!(answers.contains(r#"popupMenu:{"ok":"a"}"#) && answers.contains("popupMenu:{}"), "{answers}");
}

#[test]
fn attention_asks_at_a_level_and_stops() {
    let (mut rt, _) = runtime("");
    eval(
        &mut rt,
        r#"ask("windowAttention", { on: true, level: "critical" });
        ask("windowAttention", { on: false });
        ask("windowAttention", { on: true, level: "loud" });"#,
    );
    let answers = answers(&rt);
    if cfg!(any(target_os = "windows", target_os = "macos", target_os = "linux")) {
        assert_eq!(answers.matches("windowAttention:{}").count(), 2, "{answers}");
        assert!(answers.contains(r#"windowAttention:{"error":"failed""#) && answers.contains("no attention level `loud`"), "{answers}");
    } else {
        assert_eq!(answers.matches(r#"windowAttention:{"error":"unsupported""#).count(), 3, "{answers}");
    }
}

#[test]
fn idle_time_answers_without_failing_and_leaving_a_page_is_for_browsers() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("systemIdle", {}); ask("confirmLeave", { on: true })"#);
    let answers = answers(&rt);
    assert!(answers.contains("systemIdle:{"), "{answers}");
    assert!(!answers.contains(r#"systemIdle:{"error""#), "{answers}");
    assert!(answers.contains(r#"confirmLeave:{"error":"unsupported""#), "{answers}");
}

#[test]
fn the_app_hears_it_is_quitting() {
    let (mut rt, _) = runtime("");
    rt.update(super::hooks::quit);
    settle(&mut rt);
    assert_eq!(heard(&rt, "quit"), "quit:{}");
}

#[test]
fn system_info_says_what_draws_the_window_once_settled() {
    let (mut rt, _) = runtime("");
    let last = |rt: &Runtime<EffectUi>| js(rt, "heard.filter((h) => h.startsWith('system:')).at(-1)");
    assert!(!last(&rt).contains("renderTier"), "{}", last(&rt));
    rt.set_render_tier(Some(rune::RenderTier::SoftwareGpu));
    settle(&mut rt);
    assert!(last(&rt).contains(r#""renderTier":"softwareGpu""#), "{}", last(&rt));
}

#[test]
fn a_web_link_goes_on_the_clipboard_in_its_own_format() {
    let (mut rt, _) = runtime("");
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    eval(&mut rt, r#"ask("clipboardWrite", { url: "https://example.com/docs", urlTitle: "Docs" })"#);
    eval(&mut rt, r#"ask("clipboardRead", {}); ask("clipboardWrite", { url: "javascript:alert(1)" })"#);
    let answers = answers(&rt);
    assert!(answers.contains("clipboardWrite:{}"), "{answers}");
    assert!(answers.contains(r#""url":"https://example.com/docs","urlTitle":"Docs""#), "{answers}");
    assert!(answers.contains(r#"clipboardWrite:{"error":"failed""#), "{answers}");
}

#[test]
fn a_drag_carries_a_web_link_with_its_title() {
    use crate::protocol::Prop;
    let titled = Data::map([("url", Data::str("https://example.com")), ("title", Data::str("Example"))]);
    assert_eq!(crate::style::check(Prop::DragUrl, &Data::str("https://example.com")), Ok(()));
    assert_eq!(crate::style::check(Prop::DragUrl, &titled), Ok(()));
    assert!(crate::style::check(Prop::DragUrl, &Data::Num(1.0)).is_err());
    assert!(crate::style::check(Prop::DragUrl, &Data::map([("title", Data::str("no link"))])).is_err());
    let link = ("https://example.com".to_owned(), Some("Example".to_owned()));
    let item = super::clipboard::drag_item(&[], Some(&link));
    assert_eq!((item.url_str(), item.url_title()), (Some("https://example.com"), Some("Example")));
    let script = ("javascript:alert(1)".to_owned(), None);
    assert_eq!(super::clipboard::drag_item(&[], Some(&script)).url_str(), None);
}
