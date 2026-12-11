use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use rune::machine::{Attempt, Seq};
use rune::{Env, Runtime};
use rune_effect_js::Data;

use super::dialogs::{self, Event as DialogEvent, State as DialogState};
use super::{Failure, Inbox, Native};
use crate::protocol::Call;
use crate::tests::{bundle, js, settle};
use crate::{ClockMode, EffectUi, Options};

#[derive(Default)]
pub(super) struct Fake {
    log: RefCell<Vec<String>>,
    inbox: RefCell<Option<Arc<Inbox>>>,
}

impl Native for Fake {
    fn start(&self, inbox: &Arc<Inbox>) {
        *self.inbox.borrow_mut() = Some(inbox.clone());
    }
    fn tray(&self, id: &str, spec: &Data, _: &Arc<Inbox>) -> Result<(), Failure> {
        self.log.borrow_mut().push(format!("tray {id} {}", super::text(spec, "title").unwrap_or_default()));
        Ok(())
    }
    fn tray_remove(&self, id: &str) {
        self.log.borrow_mut().push(format!("trayRemove {id}"));
    }
    fn notify(&self, spec: &Data) -> Result<(), Failure> {
        match super::text(spec, "title") {
            Some("refuse") => Err(Failure::Denied("not allowed".into())),
            title => {
                self.log.borrow_mut().push(format!("notify {}", title.unwrap_or_default()));
                Ok(())
            }
        }
    }
    fn notify_remove(&self, ids: &[String]) {
        self.log.borrow_mut().push(format!("notifyRemove {}", ids.join(",")));
    }
    fn notify_permission(&self, _: bool, token: u32, inbox: &Arc<Inbox>) {
        inbox.reply(token, Ok(Data::str("allowed")));
    }
    fn login_item(&self, enabled: Option<bool>, token: u32, inbox: &Arc<Inbox>) {
        let status = if enabled == Some(true) { "enabled" } else { "disabled" };
        inbox.reply(token, Ok(Data::str(status)));
    }
    fn message_dialog(&self, _: &Data) -> Result<Data, Failure> {
        Err(Failure::Unsupported("headless".into()))
    }
    fn displays(&self) -> Vec<Data> {
        vec![Data::map([("name", Data::str("fake")), ("scale", Data::Num(2.0))])]
    }
    fn shortcut(&self, id: &str, spec: &Data, token: u32, inbox: &Arc<Inbox>) {
        let accelerator = super::text(spec, "accelerator").unwrap_or_default();
        self.log.borrow_mut().push(format!("shortcut {id} {accelerator}"));
        let outcome = if accelerator == "taken" { Err(Failure::Denied("held elsewhere".into())) } else { Ok(Data::Nil) };
        inbox.reply(token, outcome);
    }
    fn shortcut_remove(&self, id: &str) {
        self.log.borrow_mut().push(format!("shortcutRemove {id}"));
    }
    fn desktop_setting(&self, id: &str, _namespace: &str, key: &str, inbox: &Arc<Inbox>) -> Result<(), Failure> {
        self.log.borrow_mut().push(format!("desktopSetting {id} {key}"));
        inbox.event("desktopsetting", Data::map([("id", Data::str(id)), ("value", Data::Num(1.25))]));
        Ok(())
    }
    fn desktop_setting_stop(&self, id: &str) {
        self.log.borrow_mut().push(format!("desktopSettingStop {id}"));
    }
    fn jump_list(&self, spec: &Data) -> Result<(), Failure> {
        self.log.borrow_mut().push(format!("jumpList {}", super::list(spec, "tasks").len()));
        Ok(())
    }
    fn app_icon(&self, spec: &Data) -> Result<(), Failure> {
        super::desktop::app_icon(spec)?;
        self.log.borrow_mut().push("appIcon".into());
        Ok(())
    }
    fn search_index(&self, items: &[Data]) -> Result<(), Failure> {
        let ids: Vec<&str> = items.iter().filter_map(|i| super::text(i, "id")).collect();
        self.log.borrow_mut().push(format!("searchIndex {}", ids.join(",")));
        Ok(())
    }
    fn search_remove(&self, spec: &Data) -> Result<(), Failure> {
        self.log.borrow_mut().push(format!("searchRemove {}", super::text(spec, "domain").unwrap_or_default()));
        Ok(())
    }
}

fn calls() -> String {
    let fields: Vec<String> = Call::ALL.iter().enumerate().map(|(i, c)| format!("{:?}: {i}", c.name())).collect();
    format!(
        "const C = {{ {} }};\n\
         globalThis.answers = [];\n\
         globalThis.ask = (op, args) => r.call(C[op], args).then((a) => answers.push(op + ':' + JSON.stringify(a)));\n\
         globalThis.call = (op, args) => r.call(C[op], args);\n\
         globalThis.heard = [];\n\
         r.listen((event, payload) => {{ heard.push(event + ':' + JSON.stringify(payload)); return 0 }});\n",
        fields.join(", ")
    )
}

pub(super) fn runtime(body: &str) -> (Runtime<EffectUi>, Rc<Fake>) {
    runtime_with(body, false)
}

pub(super) fn runtime_with(body: &str, in_window_menus: bool) -> (Runtime<EffectUi>, Rc<Fake>) {
    let fake = Rc::new(Fake::default());
    let mut app = crate::App::new("test", (400.0, 300.0), bundle(&format!("{}{body}", calls())));
    let native = Some(fake.clone() as Rc<dyn Native>);
    app.options = Options { clock: ClockMode::Manual, native, in_window_menus, ..Options::default() };
    let mut rt = crate::app(app).headless_runtime((400.0, 300.0), Env::new(false, 1.0));
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    (rt, fake)
}

pub(super) fn eval(rt: &mut Runtime<EffectUi>, src: &str) {
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(src)).expect("evaluates");
    settle(rt);
}

/// Waits for `expr` to stop being `undefined`, for answers that come from another thread.
pub(super) fn until(rt: &mut Runtime<EffectUi>, expr: &str) -> String {
    for _ in 0..400 {
        let got = js(rt, expr);
        if got != "undefined" {
            return got;
        }
        std::thread::sleep(Duration::from_millis(5));
        settle(rt);
    }
    panic!("`{expr}` never came");
}

const INSPECTOR: &str = r#"
el(1, "window", 0, { id: "inspector", window: { title: "Inspector", width: 300, height: 200 } }, ["window"]);
el(2, "text", 1, { id: "inside" }, []);
r.createText(3, "in the inspector");
r.insert(2, 3, -1);
el(4, "text", 0, { id: "outside" }, []);
"#;

fn keys(rt: &Runtime<EffectUi>) -> Vec<String> {
    rt.shared_window_keys().into_iter().map(str::to_owned).collect()
}

fn drawn(rt: &Runtime<EffectUi>, key: &str) -> bool {
    rt.elements().iter().any(|e| e.key.as_deref() == Some(key))
}

#[test]
fn a_window_element_draws_its_children_in_a_window_of_its_own() {
    let (mut rt, _) = runtime(INSPECTOR);
    assert_eq!(keys(&rt), ["inspector"]);
    assert!(drawn(&rt, "outside") && !drawn(&rt, "inside"), "the main window leaves the window element out");
    let inside = rt.with_window("inspector", |w| {
        settle(w);
        drawn(w, "inside")
    });
    assert_eq!(inside, Some(true));
    settle(&mut rt);
    let events = js(&rt, "log.filter((e) => e.event === 'window').map((e) => e.payload.type + '@' + e.payload.window).join()");
    assert!(events.contains("resize@inspector"), "{events}");
}

#[test]
fn removing_the_element_closes_its_window() {
    let (mut rt, _) = runtime(INSPECTOR);
    eval(&mut rt, "__rune.remove(1); __rune.commit()");
    assert!(keys(&rt).is_empty());
}

#[test]
fn a_close_request_asks_the_element_which_can_keep_the_window_open() {
    let body = format!(
        "{INSPECTOR}\nglobalThis.keep = true;\n\
         r.register((id, event, payload) => {{ log.push({{ id, event, payload }}); return event === 'window' && payload.type === 'closerequest' && keep ? 2 : 1 }});"
    );
    let (mut rt, _) = runtime(&body);
    assert!(!rt.request_close_window("inspector"));
    assert_eq!(keys(&rt), ["inspector"]);
    eval(&mut rt, "keep = false");
    assert!(rt.request_close_window("inspector"));
    settle(&mut rt);
    let types = js(&rt, "log.filter((e) => e.event === 'window').map((e) => e.payload.type).join()");
    assert!(types.contains("closerequest") && types.ends_with("close"), "{types}");
}

#[test]
fn window_calls_name_open_windows_and_fail_for_others() {
    let (mut rt, _) = runtime(INSPECTOR);
    eval(&mut rt, r#"ask("windowUpdate", { window: "inspector", title: "Renamed", alwaysOnTop: true }); ask("windowFocus", { window: "nowhere" })"#);
    let answers = js(&rt, "answers.join(' ')");
    assert!(answers.contains(r#"windowUpdate:{}"#), "{answers}");
    assert!(answers.contains(r#"windowFocus:{"error":"failed""#), "{answers}");
}

#[test]
fn platform_services_answer_through_the_native_layer() {
    let (mut rt, fake) = runtime("");
    eval(
        &mut rt,
        r#"ask("tray", { id: "status", title: "Sync" });
        ask("notify", { id: "n1", title: "Done" });
        ask("notify", { id: "n2", title: "refuse" });
        ask("notifyPermission", { request: true });
        ask("loginItem", { enabled: true });
        ask("displays", {});
        ask("messageDialog", { message: "hi" });"#,
    );
    settle(&mut rt);
    assert_eq!(*fake.log.borrow(), ["tray status Sync", "notify Done"]);
    let answers = js(&rt, "answers.join(' ')");
    for want in [
        r#"notify:{"error":"denied","message":"not allowed"}"#,
        r#"notifyPermission:{"ok":"allowed"}"#,
        r#"loginItem:{"ok":"enabled"}"#,
        r#"displays:{"ok":[{"name":"fake","scale":2}]}"#,
        r#"messageDialog:{"error":"unsupported""#,
    ] {
        assert!(answers.contains(want), "{want} in {answers}");
    }
}

#[test]
fn platform_events_reach_the_app_on_the_next_poll() {
    let (mut rt, fake) = runtime("");
    let inbox = fake.inbox.borrow().clone().expect("started");
    inbox.event("tray", Data::map([("tray", Data::str("status")), ("type", Data::str("activate"))]));
    inbox.event("notification", Data::map([("id", Data::str("n1")), ("action", Data::str("open"))]));
    settle(&mut rt);
    let heard = js(&rt, "heard.filter((h) => !h.startsWith('resize') && !h.startsWith('appearance') && !h.startsWith('reducedmotion') && !h.startsWith('keyboard') && !h.startsWith('system') && !h.startsWith('window')).join(' ')");
    assert_eq!(heard, r#"tray:{"tray":"status","type":"activate"} notification:{"id":"n1","action":"open"}"#);
}

#[test]
fn the_app_hears_system_settings_and_can_ask_for_them() {
    let (mut rt, _) = runtime("");
    assert!(js(&rt, "heard.find((h) => h.startsWith('system:'))").contains(r#""textScale":1"#));
    eval(&mut rt, r#"ask("systemInfo", {})"#);
    assert!(js(&rt, "answers[0]").starts_with(r#"systemInfo:{"ok":{"dark":false"#));
}

#[test]
fn an_unknown_call_is_unsupported_and_waits_for_nothing() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, "__rune.call(999, {}).then((a) => answers.push(JSON.stringify(a)))");
    assert!(js(&rt, "answers[0]").starts_with(r#"{"error":"unsupported""#));
}

#[test]
fn rich_clipboard_content_goes_out_and_comes_back() {
    let (mut rt, _) = runtime("");
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    eval(&mut rt, r#"ask("clipboardWrite", { text: "plain", html: "<b>bold</b>" })"#);
    eval(&mut rt, r#"ask("clipboardRead", {})"#);
    let answers = js(&rt, "answers.join(' ')");
    assert!(answers.contains(r#"clipboardWrite:{}"#), "{answers}");
    assert!(answers.contains(r#""text":"plain""#), "{answers}");
}

#[test]
fn a_closed_window_ignores_changes_and_removal() {
    use super::windows::{Event, Op, State, step};
    let mut state = State::Closed;
    for event in [Event::Changed(vec![Op::Center]), Event::UserClosed, Event::Removed] {
        assert!(step(&mut state, event).is_empty());
    }
}

#[test]
fn file_dialogs_show_one_at_a_time_and_ignore_stale_answers() {
    let (mut seq, mut state) = (Seq::default(), DialogState::Idle);
    let first = dialogs::step(&mut seq, &mut state, DialogEvent::Asked { waiting: true });
    let Some(dialogs::Effect::Show(a)) = first.into_iter().next() else { panic!("shows the first") };
    assert!(dialogs::step(&mut seq, &mut state, DialogEvent::Asked { waiting: true }).is_empty(), "the second waits");
    assert!(dialogs::step(&mut seq, &mut state, DialogEvent::Answered { attempt: Attempt(a.0 + 7), waiting: true }).is_empty());
    let next = dialogs::step(&mut seq, &mut state, DialogEvent::Answered { attempt: a, waiting: true });
    let Some(dialogs::Effect::Show(b)) = next.into_iter().next() else { panic!("shows the next") };
    assert_ne!(a, b);
    assert!(dialogs::step(&mut seq, &mut state, DialogEvent::Answered { attempt: b, waiting: false }).is_empty());
    assert_eq!(state, DialogState::Idle);
}

#[test]
fn window_options_are_checked() {
    let ok = Data::map([("title", Data::str("A")), ("width", Data::Num(10.0)), ("backdrop", Data::str("mica"))]);
    assert_eq!(super::windows::check(&ok), Ok(()));
    assert!(super::windows::check(&Data::map([("width", Data::Num(-1.0))])).is_err());
    assert!(super::windows::check(&Data::map([("backdrop", Data::str("glass"))])).is_err());
    assert!(super::windows::check(&Data::map([("shape", Data::str("round"))])).is_err());
}

#[test]
fn global_shortcuts_go_through_the_native_layer() {
    let (mut rt, fake) = runtime("");
    eval(
        &mut rt,
        r#"ask("shortcutRegister", { id: "talk", accelerator: "ctrl+shift+t", hold: true });
        ask("shortcutRegister", { id: "busy", accelerator: "taken" });
        ask("shortcutRemove", { id: "talk" });
        ask("shortcutOwner", { accelerator: "ctrl+k" });"#,
    );
    settle(&mut rt);
    assert_eq!(*fake.log.borrow(), ["shortcut talk ctrl+shift+t", "shortcut busy taken", "shortcutRemove talk"]);
    let answers = js(&rt, "answers.join(' ')");
    for want in [
        r#"shortcutRegister:{}"#,
        r#"shortcutRegister:{"error":"denied","message":"held elsewhere"}"#,
        r#"shortcutRemove:{}"#,
        r#"shortcutOwner:{"error":"unsupported""#,
    ] {
        assert!(answers.contains(want), "{want} in {answers}");
    }
    let inbox = fake.inbox.borrow().clone().expect("started");
    inbox.event("shortcut", Data::map([("id", Data::str("talk")), ("phase", Data::str("pressed"))]));
    settle(&mut rt);
    let heard = js(&rt, "heard.join(' ')");
    assert!(heard.contains(r#"shortcut:{"id":"talk","phase":"pressed"}"#), "{heard}");
}

#[test]
fn desktop_services_go_through_the_native_layer() {
    let (mut rt, fake) = runtime("");
    eval(
        &mut rt,
        r#"ask("jumpList", { tasks: [{ title: "New window", argument: "--new" }], categories: [] });
        ask("appIcon", { bundle: true });
        ask("appIcon", {});
        ask("searchIndex", { items: [{ id: "a", title: "Alpha", keywords: ["first"] }] });
        ask("searchRemove", { domain: "notes" });
        ask("desktopSetting", { id: "scale", namespace: "org.gnome.desktop.interface", key: "text-scaling-factor" });
        ask("desktopSettingStop", { id: "scale" });"#,
    );
    settle(&mut rt);
    let want = [
        "jumpList 1",
        "appIcon",
        "searchIndex a",
        "searchRemove notes",
        "desktopSetting scale text-scaling-factor",
        "desktopSettingStop scale",
    ];
    assert_eq!(*fake.log.borrow(), want);
    let answers = js(&rt, "answers.join(' ')");
    assert!(answers.contains(r#"appIcon:{"error":"failed""#), "{answers}");
    let heard = js(&rt, "heard.join(' ')");
    assert!(heard.contains(r#"desktopsetting:{"id":"scale","value":1.25}"#), "{heard}");
}

#[test]
fn credentials_go_to_the_store_and_come_back() {
    let (mut rt, _) = runtime("");
    let service = r#"service: "test.rune-effect.credentials""#;
    eval(&mut rt, &format!(r#"ask("credentialWrite", {{ {service}, account: "me", secret: "s3cret" }})"#));
    assert_eq!(until(&mut rt, "answers[0]"), "credentialWrite:{}");
    eval(&mut rt, &format!(r#"ask("credentialRead", {{ {service} }})"#));
    let read = until(&mut rt, "answers[1]");
    assert!(read.contains(r#""account":"me""#) && read.contains(r#""text":"s3cret""#), "{read}");
    eval(&mut rt, &format!(r#"ask("credentialDelete", {{ {service} }})"#));
    assert_eq!(until(&mut rt, "answers[2]"), r#"credentialDelete:{"ok":true}"#, "it held one");
    eval(&mut rt, &format!(r#"ask("credentialRead", {{ {service} }})"#));
    assert_eq!(until(&mut rt, "answers[3]"), "credentialRead:{}", "nothing is left");
}

#[test]
fn printing_checks_the_document_and_makes_pdfs() {
    let (mut rt, _) = runtime("");
    eval(
        &mut rt,
        r#"ask("print", { html: "<p>Hello</p>", jobName: "Note", paper: "a4", margin: 24 });
        ask("print", { pdf: new Uint8Array([1, 2, 3]) });
        call("printPdf", { pages: [{ width: 1, height: 1, rgba: new Uint8Array([255, 0, 0, 255]) }] })
          .then((a) => { globalThis.pdf = String.fromCharCode(...a.ok.slice(0, 5)) });"#,
    );
    let answers = js(&rt, "answers.join(' ')");
    assert!(answers.contains(r#"print:{"error":"unsupported""#), "headless runs print nothing: {answers}");
    assert!(answers.contains(r#"print:{"error":"failed""#), "not a PDF: {answers}");
    assert_eq!(js(&rt, "pdf"), "%PDF-");
}

#[test]
fn haptics_are_asked_for_even_where_nothing_plays_them() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("haptic", { kind: "selection" }); ask("haptic", { kind: "thud" })"#);
    assert_eq!(rt.take_haptics(), [rune::Haptic::Selection]);
    let answers = js(&rt, "answers.join(' ')");
    let played = if cfg!(target_os = "macos") { "haptic:{}" } else { r#"haptic:{"error":"unsupported""# };
    assert!(answers.contains(played) && answers.contains(r#"haptic:{"error":"failed""#), "{answers}");
}

#[test]
fn a_text_field_menu_goes_to_the_app_which_answers_it() {
    let body = r#"el(1, "input", 0, { id: "name", w: 200, h: 30, value: "hello" }, ["input"]);
        globalThis.menus = [];
        r.listen((event, payload) => { if (event === "fieldmenu") { menus.push(payload); return 2 } return 0 });"#;
    let (mut rt, _) = runtime_with(body, true);
    let (x, y) = rt.find("name").expect("the field");
    rt.secondary_down(x, y);
    rt.secondary_up(x, y);
    settle(&mut rt);
    let menu = js(&rt, "JSON.stringify(menus[0])");
    assert!(menu.contains(r#""field":"name""#) && menu.contains(r#""id":"copy""#), "{menu}");
    eval(&mut rt, r#"ask("fieldMenuResolve", {})"#);
    assert!(js(&rt, "answers.join(' ')").contains("fieldMenuResolve:{}"));
}

#[test]
fn clipboard_formats_secrets_and_the_primary_selection() {
    let (mut rt, _) = runtime("");
    let clipboard = rune::clipboard::memory();
    rt.use_clipboard(&clipboard);
    clipboard.set_primary_text("picked");
    eval(&mut rt, r#"ask("clipboardWrite", { text: "plain", formats: { "application/x-test": new Uint8Array([1, 2, 3]) } })"#);
    eval(&mut rt, r#"ask("clipboardFormats", {}); ask("clipboardReadFormat", { mime: "application/x-test" }); ask("primaryRead", {})"#);
    eval(&mut rt, r#"ask("clipboardWrite", { text: "hunter2", secret: 30000 }); ask("clipboardClearSecret", {})"#);
    let answers = js(&rt, "answers.join(' ')");
    let primary = if cfg!(target_os = "linux") { r#"primaryRead:{"ok":"picked"}"# } else { r#"primaryRead:{"error":"unsupported""# };
    for want in [
        "clipboardWrite:{}",
        "application/x-test",
        r#"clipboardReadFormat:{"ok":{"0":1,"1":2,"2":3}}"#,
        primary,
        "clipboardClearSecret:{}",
    ] {
        assert!(answers.contains(want), "{want} in {answers}");
    }
}

#[test]
fn window_options_carry_the_document_and_the_shape() {
    let ok = Data::map([
        ("representedFile", Data::str("notes.md")),
        ("documentEdited", Data::Bool(true)),
        ("aspectRatio", Data::List(vec![Data::Num(16.0), Data::Num(9.0)])),
        ("excludeFromCapture", Data::Bool(true)),
        ("clickThrough", Data::Bool(false)),
    ]);
    assert_eq!(super::windows::check(&ok), Ok(()));
    let flat = Data::map([("aspectRatio", Data::List(vec![Data::Num(0.0), Data::Num(9.0)]))]);
    assert!(super::windows::check(&flat).is_err());
    let (mut rt, _) = runtime(INSPECTOR);
    eval(
        &mut rt,
        r#"ask("windowUpdate", { window: "inspector", documentEdited: true, aspectRatio: [4, 3] });
        ask("windowAttention", { on: true });"#,
    );
    let answers = js(&rt, "answers.join(' ')");
    assert!(answers.contains("windowUpdate:{}"), "{answers}");
    let asks = cfg!(any(target_os = "windows", target_os = "macos", target_os = "linux"));
    let attention = if asks { "windowAttention:{}" } else { r#"windowAttention:{"error":"unsupported""# };
    assert!(answers.contains(attention), "{answers}");
}

#[test]
fn window_options_open_as_tabs_off_the_taskbar_and_in_a_frame() {
    let frame = |width: f64| Data::map([("x", Data::Num(10.0)), ("y", Data::Num(20.0)), ("width", Data::Num(width)), ("height", Data::Num(200.0))]);
    let ok = Data::map([
        ("skipTaskbar", Data::Bool(true)),
        ("tabbingIdentifier", Data::str("docs")),
        ("tabbingMode", Data::str("preferred")),
        ("outerFrame", frame(300.0)),
    ]);
    assert_eq!(super::windows::check(&ok), Ok(()));
    assert!(super::windows::check(&Data::map([("tabbingMode", Data::str("sometimes"))])).is_err());
    assert!(super::windows::check(&Data::map([("outerFrame", frame(-1.0))])).is_err());
}

#[test]
fn window_zoom_tabs_and_the_pointer_go_to_the_named_window() {
    let (mut rt, _) = runtime(INSPECTOR);
    eval(
        &mut rt,
        r#"ask("windowZoom", { window: "inspector" });
        ask("windowTabs", { window: "inspector", action: "merge" });
        ask("windowPointer", { window: "inspector" });
        ask("windowPointer", { window: "inspector", x: 4, y: 4 });
        ask("windowZoom", { window: "nowhere" });"#,
    );
    let answers = js(&rt, "answers.join(' ')");
    let tabs = if cfg!(target_os = "macos") { "windowTabs:" } else { r#"windowTabs:{"error":"unsupported""# };
    for want in [
        "windowZoom:{}",
        tabs,
        r#"windowPointer:{"error":"failed""#,
        r#"windowPointer:{"error":"unsupported""#,
        r#"windowZoom:{"error":"failed""#,
    ] {
        assert!(answers.contains(want), "{want} in {answers}");
    }
}

#[test]
fn tray_hosts_search_replacement_and_pushes_answer_where_the_platform_has_none() {
    let (mut rt, _) = runtime("");
    eval(
        &mut rt,
        r#"ask("trayHost", { id: "status" });
        ask("searchReplace", { domain: "notes", items: [{ id: "a", title: "Alpha" }] });
        ask("remoteNotifications", {});
        ask("remoteNotificationDone", { id: 7, result: "newData" });"#,
    );
    settle(&mut rt);
    let answers = js(&rt, "answers.join(' ')");
    for want in [
        r#"trayHost:{"error":"unsupported""#,
        r#"searchReplace:{"error":"unsupported""#,
        r#"remoteNotifications:{"error":"unsupported""#,
        "remoteNotificationDone:{}",
    ] {
        assert!(answers.contains(want), "{want} in {answers}");
    }
}

#[test]
fn a_presence_prompt_answers_how_it_ended() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("userPresence", { reason: "Show the password", cancel: "Not now" })"#);
    rt.resolve_user_presence(Err(rune::UserPresenceError::Cancelled)).expect("a prompt is open");
    assert_eq!(until(&mut rt, "answers[0]"), r#"userPresence:{"ok":"cancelled"}"#);
}

#[test]
fn presence_results_map_to_outcomes_and_failures() {
    use rune::UserPresenceError as E;
    let presence = super::keychain::presence;
    assert_eq!(presence(Ok(())), Ok(Data::str("verified")));
    assert_eq!(presence(Err(E::NotEnrolled)), Ok(Data::str("notEnrolled")));
    assert_eq!(presence(Err(E::LockedOut)), Ok(Data::str("lockedOut")));
    assert!(matches!(presence(Err(E::Unavailable)), Err(Failure::Unsupported(_))));
    assert!(matches!(presence(Err(E::Failed("busy".into()))), Err(Failure::Failed(_))));
}

#[test]
fn picked_photos_come_back_as_bytes() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("pickPhotos", { filter: "images", limit: 0 })"#);
    let photo = rune::FileHandle::from_bytes("beach.jpg", vec![1u8, 2, 3]).with_mime("image/jpeg");
    rt.resolve_file_dialog_handles(Some(vec![photo])).expect("the picker is open");
    let answer = until(&mut rt, "answers[0]");
    assert_eq!(answer, r#"pickPhotos:{"ok":[{"name":"beach.jpg","mime":"image/jpeg","bytes":{"0":1,"1":2,"2":3}}]}"#);
}

#[test]
fn a_save_dialog_says_which_format_was_chosen() {
    let (mut rt, _) = runtime("");
    eval(
        &mut rt,
        r#"ask("saveFile", { withFilter: true, fileName: "notes", filters: [{ name: "Text", extensions: ["txt"] }, { name: "Markdown", extensions: ["md"] }] })"#,
    );
    let choice = rune::SaveFileChoice { path: "notes.md".into(), filter_index: Some(1) };
    rt.resolve_save_file_dialog(Some(choice)).expect("the dialog is open");
    assert_eq!(until(&mut rt, "answers[0]"), r#"saveFile:{"ok":{"path":"notes.md","filter":1}}"#);
}

#[test]
fn runtime_diagnostics_reach_the_app_while_it_listens() {
    use rune::{DiagnosticCode, DiagnosticSeverity, DiagnosticSubsystem};
    let emit = |message: &str| {
        rune::diagnostic::emit(DiagnosticSubsystem::Gpu, DiagnosticSeverity::Degraded, DiagnosticCode::GpuSurfaceReplaceRetry, None, message);
    };
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("diagnostics", { on: true })"#);
    emit("the surface came back");
    settle(&mut rt);
    eval(&mut rt, r#"ask("diagnostics", { on: false })"#);
    emit("nobody listens now");
    settle(&mut rt);
    let heard = js(&rt, "heard.filter((h) => h.startsWith('diagnostic:')).join(' ')");
    assert!(heard.contains(r#""code":"gpu_surface_replace_retry""#) && heard.contains("the surface came back"), "{heard}");
    assert!(!heard.contains("nobody listens now"), "{heard}");
}

#[test]
fn tray_events_say_when_the_menu_opens_and_the_host_changes() {
    let event = |e| super::native::tray_event("status", e);
    let tray = ("tray", Data::str("status"));
    let opened = Data::map([tray.clone(), ("type", Data::str("menuopened"))]);
    assert_eq!(event(rune::TrayEvent::MenuOpened), Some(opened));
    let host = Data::map([tray.clone(), ("type", Data::str("host")), ("shown", Data::Bool(false))]);
    assert_eq!(event(rune::TrayEvent::HostChanged(false)), Some(host));
    let item = Data::map([tray, ("type", Data::str("menu")), ("item", Data::str("quit"))]);
    assert_eq!(event(rune::TrayEvent::Menu("quit".into())), Some(item));
}

#[test]
#[allow(clippy::field_reassign_with_default)]
fn a_service_hands_over_its_text_urls_files_and_image() {
    let mut input = rune::ServiceInput::default();
    input.text = Some("hello".into());
    input.urls = vec!["https://example.com".into()];
    input.files = vec!["notes.md".into()];
    input.image = Some(vec![1, 2]);
    let data = super::hooks::service("Summarize", &input);
    assert_eq!(data.get("message"), Some(&Data::str("Summarize")));
    assert_eq!(data.get("text"), Some(&Data::str("hello")));
    assert_eq!(data.get("urls"), Some(&Data::List(vec![Data::str("https://example.com")])));
    assert_eq!(data.get("files"), Some(&Data::List(vec![Data::str("notes.md")])));
    assert_eq!(data.get("image"), Some(&Data::Bytes(vec![1u8, 2].into())));
    assert_eq!(data.get("userData"), Some(&Data::Nil));
}

#[test]
fn a_device_token_comes_as_hex() {
    assert_eq!(super::remote::token_data(Ok(vec![0x0a, 0xff, 0x01])), Data::map([("token", Data::str("0aff01"))]));
    assert_eq!(super::remote::token_data(Err("offline".into())), Data::map([("error", Data::str("offline"))]));
}

#[test]
fn a_hinge_is_a_separating_display_feature() {
    use rune::{DisplayFeature, DisplayFeatureKind, DisplayFeatureOrientation, DisplayFeatureState};
    let bounds = [300.0, 0.0, 20.0, 800.0];
    let hinge = DisplayFeature::new(bounds, DisplayFeatureKind::Hinge, DisplayFeatureOrientation::Vertical, DisplayFeatureState::Flat);
    let data = super::state::feature(&hinge);
    assert_eq!(data.get("kind"), Some(&Data::str("hinge")));
    assert_eq!(data.get("orientation"), Some(&Data::str("vertical")));
    assert_eq!(data.get("width"), Some(&Data::Num(20.0)));
    assert_eq!(data.get("occluding"), Some(&Data::Bool(true)));
    assert_eq!(data.get("separating"), Some(&Data::Bool(true)));
}

#[test]
fn window_view_options_are_checked_and_follow_updates() {
    let ok = Data::map([
        ("pauseAnimatedImages", Data::Bool(true)),
        ("keyboardFocusOnly", Data::Bool(true)),
        ("noFocusRescue", Data::Bool(false)),
        ("disabledCursor", Data::str("not-allowed")),
    ]);
    assert_eq!(super::windows::check(&ok), Ok(()));
    assert!(super::windows::check(&Data::map([("disabledCursor", Data::str("sideways"))])).is_err());
    assert!(super::windows::check(&Data::map([("keyboardFocusOnly", Data::str("yes"))])).is_err());

    let (mut rt, _) = runtime(r#"el(1, "view", 0, { id: "off", w: 80, h: 30, role: "button", disabled: true }, ["press"]);"#);
    let (x, y) = rt.find("off").expect("off");
    rt.pointer_move(x, y);
    settle(&mut rt);
    let before = rt.cursor();
    assert_ne!(before, rune::Cursor::NotAllowed);
    eval(&mut rt, r#"ask("windowUpdate", { disabledCursor: "not-allowed", keyboardFocusOnly: true, pauseAnimatedImages: true })"#);
    rt.pointer_move(x + 1.0, y);
    settle(&mut rt);
    assert_eq!(rt.cursor(), rune::Cursor::NotAllowed);
    eval(&mut rt, r#"ask("windowUpdate", { disabledCursor: null })"#);
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert_eq!(rt.cursor(), before);
    assert_eq!(js(&rt, "answers.join(' ')"), "windowUpdate:{} windowUpdate:{}");
}
