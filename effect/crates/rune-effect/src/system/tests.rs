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
struct Fake {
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

fn runtime(body: &str) -> (Runtime<EffectUi>, Rc<Fake>) {
    runtime_with(body, false)
}

fn runtime_with(body: &str, in_window_menus: bool) -> (Runtime<EffectUi>, Rc<Fake>) {
    let fake = Rc::new(Fake::default());
    let mut app = crate::App::new("test", (400.0, 300.0), bundle(&format!("{}{body}", calls())));
    let native = Some(fake.clone() as Rc<dyn Native>);
    app.options = Options { clock: ClockMode::Manual, native, in_window_menus, ..Options::default() };
    let mut rt = crate::app(app).headless_runtime((400.0, 300.0), Env::new(false, 1.0));
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    (rt, fake)
}

fn eval(rt: &mut Runtime<EffectUi>, src: &str) {
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(src)).expect("evaluates");
    settle(rt);
}

/// Waits for `expr` to stop being `undefined`, for answers that come from another thread.
fn until(rt: &mut Runtime<EffectUi>, expr: &str) -> String {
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
    assert_eq!(until(&mut rt, "answers[2]"), "credentialDelete:{}");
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
    let attention = if cfg!(target_os = "windows") { "windowAttention:{}" } else { r#"windowAttention:{"error":"unsupported""# };
    assert!(answers.contains(attention), "{answers}");
}
