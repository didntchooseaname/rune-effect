use std::cell::RefCell;
use std::rc::Rc;
use std::sync::Arc;

use rune::{Env, Runtime};
use rune_effect::{ClockMode, Data, EffectUi, Failure, Inbox, Native};

/// Records what the app asks of the platform, and lets a test speak for the tray and the
/// notification centre.
#[derive(Default)]
struct Platform {
    asked: RefCell<Vec<String>>,
    inbox: RefCell<Option<Arc<Inbox>>>,
}

impl Native for Platform {
    fn start(&self, inbox: &Arc<Inbox>) {
        *self.inbox.borrow_mut() = Some(inbox.clone());
    }
    fn tray(&self, id: &str, _: &Data, _: &Arc<Inbox>) -> Result<(), Failure> {
        self.asked.borrow_mut().push(format!("tray {id}"));
        Ok(())
    }
    fn tray_remove(&self, _: &str) {}
    fn notify(&self, spec: &Data) -> Result<(), Failure> {
        let title = spec.get("title").and_then(Data::as_str).unwrap_or_default();
        self.asked.borrow_mut().push(format!("notify {title}"));
        Ok(())
    }
    fn notify_remove(&self, _: &[String]) {}
    fn notify_permission(&self, _: bool, token: u32, inbox: &Arc<Inbox>) {
        inbox.reply(token, Ok(Data::str("allowed")));
    }
    fn login_item(&self, _: Option<bool>, token: u32, inbox: &Arc<Inbox>) {
        inbox.reply(token, Err(Failure::Unsupported("test".into())));
    }
    fn message_dialog(&self, _: &Data) -> Result<Data, Failure> {
        Ok(Data::Nil)
    }
    fn displays(&self) -> Vec<Data> {
        Vec::new()
    }
}

fn runtime() -> (Runtime<EffectUi>, Rc<Platform>) {
    let platform = Rc::new(Platform::default());
    let mut app = super::app();
    app.options.clock = ClockMode::Manual;
    app.options.native = Some(platform.clone() as Rc<dyn Native>);
    let mut rt = rune_effect::app(app).headless_runtime((460.0, 300.0), Env::new(false, 1.0));
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    (rt, platform)
}

fn settle(rt: &mut Runtime<EffectUi>) {
    rt.frame(0.0);
    for _ in 0..12 {
        rt.frame(1.0 / 60.0);
    }
}

fn text(rt: &Runtime<EffectUi>, key: &str) -> Option<String> {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).and_then(|e| e.text)
}

fn tap(rt: &mut Runtime<EffectUi>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no element `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

#[test]
fn the_inspector_opens_in_a_second_window_and_closes_from_inside_it() {
    let (mut rt, _) = runtime();
    assert!(rt.shared_window_keys().is_empty());
    tap(&mut rt, "inspect");
    assert_eq!(rt.shared_window_keys(), ["inspector"]);
    assert_eq!(text(&rt, "inspector-text"), None, "the main window doesn't draw it");
    let shown = rt.with_window("inspector", |w| {
        settle(w);
        let shown = text(w, "inspector-text");
        tap(w, "inspector-close");
        shown
    });
    assert_eq!(shown.flatten().as_deref(), Some("Notifications sent: 0"));
    settle(&mut rt);
    assert!(rt.shared_window_keys().is_empty());
    assert_eq!(text(&rt, "status").as_deref(), Some("Inspector closed"));
}

#[test]
fn closing_the_inspector_window_updates_the_model() {
    let (mut rt, _) = runtime();
    tap(&mut rt, "inspect");
    assert!(rt.request_close_window("inspector"));
    settle(&mut rt);
    assert_eq!(text(&rt, "status").as_deref(), Some("Inspector closed"));
}

#[test]
fn the_tray_item_shows_and_its_menu_and_notifications_reach_the_app() {
    let (mut rt, platform) = runtime();
    assert_eq!(*platform.asked.borrow(), ["tray desktop"]);
    tap(&mut rt, "notify");
    assert_eq!(platform.asked.borrow().last().map(String::as_str), Some("notify Hello from Effect UI"));
    assert_eq!(text(&rt, "status").as_deref(), Some("Notified"));
    let inbox = platform.inbox.borrow().clone().expect("started");
    inbox.event("tray", Data::map([("tray", Data::str("desktop")), ("type", Data::str("menu")), ("item", Data::str("hello"))]));
    settle(&mut rt);
    assert_eq!(text(&rt, "status").as_deref(), Some("Picked hello"));
    inbox.event("notification", Data::map([("id", Data::str("desktop")), ("action", Data::str("inspector"))]));
    settle(&mut rt);
    assert_eq!(rt.shared_window_keys(), ["inspector"]);
}
