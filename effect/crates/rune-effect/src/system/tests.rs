use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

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
}

fn calls() -> String {
    let fields: Vec<String> = Call::ALL.iter().enumerate().map(|(i, c)| format!("{:?}: {i}", c.name())).collect();
    format!(
        "const C = {{ {} }};\n\
         globalThis.answers = [];\n\
         globalThis.ask = (op, args) => r.call(C[op], args).then((a) => answers.push(op + ':' + JSON.stringify(a)));\n\
         globalThis.heard = [];\n\
         r.listen((event, payload) => {{ heard.push(event + ':' + JSON.stringify(payload)); return 0 }});\n",
        fields.join(", ")
    )
}

fn runtime(body: &str) -> (Runtime<EffectUi>, Rc<Fake>) {
    let fake = Rc::new(Fake::default());
    let mut app = crate::App::new("test", (400.0, 300.0), bundle(&format!("{}{body}", calls())));
    app.options = Options { clock: ClockMode::Manual, native: Some(fake.clone() as Rc<dyn Native>), ..Options::default() };
    let mut rt = crate::app(app).headless_runtime((400.0, 300.0), Env::new(false, 1.0));
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    (rt, fake)
}

fn eval(rt: &mut Runtime<EffectUi>, src: &str) {
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(src)).expect("evaluates");
    settle(rt);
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
