use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::Arc;

use rune::{PopupMenuRequest, PowerEvent, Tx, WindowHandle};
use rune_effect_js::Data;

use super::{Inbox, menus, native, windows};
use crate::protocol::answer;
use crate::{EffectUi, HostState};

thread_local! {
    static INBOX: Arc<Inbox> = Arc::default();
    static MAIN: RefCell<Option<WindowHandle>> = const { RefCell::new(None) };
}

/// The UI thread's inbox: hooks without the app's state reach it here.
pub(crate) fn inbox() -> Arc<Inbox> {
    INBOX.with(Arc::clone)
}

pub(crate) fn main_window() -> Option<WindowHandle> {
    MAIN.with_borrow(Clone::clone)
}

/// Adds the hooks that bring app-level events (focus, close requests, power, opened links and
/// files, displays, the menu bar, popup menus drawn in the window) to the app's listeners.
/// `in_window_menus` sends every popup menu to the app to draw instead of the system's.
pub fn install<S: HostState>(app: rune::App<S>, in_window_menus: bool) -> rune::App<S> {
    let handle = app.handle();
    menus::set_menu_with(Box::new(move |args| handle.set_menu(menus::menu_bar::<S>(args))));
    let displays = inbox();
    let app = app
        .on_window(|h| {
            MAIN.with_borrow_mut(|main| {
                if main.as_ref().is_none_or(|m| m.key() == h.key()) {
                    *main = Some(h.clone());
                }
            })
        })
        .on_displays(move |_, list| {
            displays.event("displays", Data::map([("displays", Data::List(list.iter().map(native::display).collect()))]));
        })
        .on_focus(windows::on_focus::<S>)
        .on_close_request(windows::close_request::<S>)
        .on_placement(windows::placement::<S>)
        .on_power(power::<S>)
        .on_open_url(open_url::<S>)
        .on_open_files(open_files::<S>)
        .on_reopen(reopen::<S>);
    if in_window_menus { app.in_window_popup_menus(true).on_popup_menu(popup_request::<S>) } else { app }
}

fn power<S: HostState>(s: &mut S, event: PowerEvent, tx: &mut Tx) {
    let fields = match event {
        PowerEvent::WillSleep => vec![("type", Data::str("sleep"))],
        PowerEvent::DidWake { user } => vec![("type", Data::str("wake")), ("user", Data::Bool(user))],
        PowerEvent::ScreenLocked => vec![("type", Data::str("lock"))],
        PowerEvent::ScreenUnlocked => vec![("type", Data::str("unlock"))],
        _ => return,
    };
    s.effect_ui_mut().system_event("power", Data::map(fields), tx);
}

fn open_url<S: HostState>(s: &mut S, url: &str, tx: &mut Tx) {
    s.effect_ui_mut().system_event("open", Data::map([("urls", Data::List(vec![Data::str(url)]))]), tx);
}

fn open_files<S: HostState>(s: &mut S, paths: &[PathBuf], tx: &mut Tx) {
    let files = paths.iter().map(|p| Data::str(&p.to_string_lossy())).collect();
    s.effect_ui_mut().system_event("open", Data::map([("files", Data::List(files))]), tx);
}

fn reopen<S: HostState>(s: &mut S, visible: bool, tx: &mut Tx) -> bool {
    s.effect_ui_mut().system_event("reopen", Data::map([("visible", Data::Bool(visible))]), tx) & answer::PREVENTED != 0
}

/// A popup menu Rune leaves to the app: the app draws it and answers with `popupResolve`, or
/// it closes at once when nothing takes it.
fn popup_request<S: HostState>(s: &mut S, request: PopupMenuRequest, tx: &mut Tx) {
    let point = request.point();
    let Data::Map(mut fields) = menus::describe(request.menu()) else { return };
    fields.push(("x".into(), Data::Num(point.x.into())));
    fields.push(("y".into(), Data::Num(point.y.into())));
    let taken = s.effect_ui_mut().emit("popupmenu", Data::Map(fields), tx) & answer::PREVENTED != 0;
    if !taken {
        tx.resolve_popup_menu(None);
    }
}

impl EffectUi {
    /// Sends `payload` to the app's `event` listeners now, or once the app listens.
    pub(crate) fn system_event(&mut self, event: &'static str, payload: Data, tx: &mut Tx) -> u32 {
        if self.bridge.global.borrow().is_some() {
            return self.emit(event, payload, tx);
        }
        self.system.event(event, payload);
        0
    }
}
