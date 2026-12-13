use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::Arc;

use rune::{
    AppHandle, ColorScheme, FieldMenuRequest, FrameLanded, LaunchArgs, PopupMenuRequest, PowerEvent, QuitResponse, ServiceInput,
    Shortcut, ShortcutError, ShortcutId, ShortcutPhase, Tx, WindowHandle,
};
use rune_effect_js::Data;

use super::shortcuts::{Spec, Trigger};
use super::{Inbox, menus, native, remote, windows};
use crate::protocol::answer;
use crate::{EffectUi, HostState};

/// Reports a global shortcut's presses and releases.
pub(crate) type Fire = Arc<dyn Fn(ShortcutPhase) + Send + Sync>;

/// What the app's `AppHandle` does for services that aren't the app's state type's business.
pub(crate) trait AppOps {
    fn register(&self, spec: &Spec, id: &str, fire: Fire) -> Result<ShortcutId, ShortcutError>;
    fn unregister(&self, id: ShortcutId) -> Result<(), ShortcutError>;
    fn owner(&self, shortcut: &Shortcut) -> Option<String>;
    fn set_dock_icon(&self, visible: bool);
    fn set_color_scheme(&self, scheme: ColorScheme);
    fn open(&self);
}

pub(crate) type Ops = Arc<dyn AppOps + Send + Sync>;

struct Handle<S: 'static>(AppHandle<S>);

impl<S: HostState> AppOps for Handle<S> {
    fn register(&self, spec: &Spec, id: &str, fire: Fire) -> Result<ShortcutId, ShortcutError> {
        let h = &self.0;
        match (&spec.trigger, spec.hold) {
            (Trigger::Chord(chord), false) => {
                h.register_shortcut_named(chord.clone(), id, spec.description.as_str(), move |_: &mut S, _: &mut Tx| {
                    fire(ShortcutPhase::Pressed)
                })
            }
            (Trigger::Chord(chord), true) => {
                h.register_hold_shortcut_named(chord.clone(), id, spec.description.as_str(), move |_: &mut S, e, _: &mut Tx| {
                    fire(e.phase)
                })
            }
            (Trigger::Double(double), false) => h.register_double_press(*double, move |_: &mut S, _: &mut Tx| fire(ShortcutPhase::Pressed)),
            (Trigger::Double(double), true) => h.register_double_press_hold(*double, move |_: &mut S, e, _: &mut Tx| fire(e.phase)),
        }
    }

    fn unregister(&self, id: ShortcutId) -> Result<(), ShortcutError> {
        self.0.unregister_shortcut(id)
    }

    fn owner(&self, shortcut: &Shortcut) -> Option<String> {
        self.0.shortcut_owner(shortcut)
    }

    fn set_dock_icon(&self, visible: bool) {
        self.0.set_dock_icon(visible);
    }

    fn set_color_scheme(&self, scheme: ColorScheme) {
        self.0.set_color_scheme(scheme);
    }

    fn open(&self) {
        self.0.open();
    }
}

thread_local! {
    static INBOX: Arc<Inbox> = Arc::default();
    static MAIN: RefCell<Option<WindowHandle>> = const { RefCell::new(None) };
    static APP: RefCell<Option<Ops>> = const { RefCell::new(None) };
}

/// The UI thread's inbox: hooks without the app's state reach it here.
pub(crate) fn inbox() -> Arc<Inbox> {
    INBOX.with(Arc::clone)
}

pub(crate) fn main_window() -> Option<WindowHandle> {
    MAIN.with_borrow(Clone::clone)
}

/// The running app's handle, once `install` ran.
pub(crate) fn app_ops() -> Option<Ops> {
    APP.with_borrow(Clone::clone)
}

/// Adds the hooks that bring app-level events (focus, close and quit requests, power, opened
/// links, files and launches, displays, the menu bar, popup and text field menus drawn in the
/// window, Spotlight results, VoiceOver's Magic Tap) to the app's listeners. `in_window_menus` sends every popup menu
/// to the app to draw instead of the system's; where the system has none they always go there.
pub fn install<S: HostState>(app: rune::App<S>, in_window_menus: bool) -> rune::App<S> {
    let handle = app.handle();
    APP.set(Some(Arc::new(Handle(handle.clone()))));
    menus::set_menu_with(Box::new(move |args| handle.set_menu(menus::menu_bar::<S>(args))));
    let displays = inbox();
    app.on_window(|h| {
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
    .on_visibility(visibility::<S>)
    .on_memory_warning(memory_warning::<S>)
    .on_close_request(windows::close_request::<S>)
    .on_quit_request(quit_request::<S>)
    .on_quit(quit::<S>)
    .on_placement(windows::placement::<S>)
    .on_frame_landed(frame_landed::<S>)
    .on_power(power::<S>)
    .on_remote_notification_token(remote::token::<S>)
    .on_remote_notification(remote::notification::<S>)
    .on_open_url(open_url::<S>)
    .on_open_files(open_files::<S>)
    .on_open_args(open_args::<S>)
    .on_spotlight_open(spotlight_open::<S>)
    .on_reopen(reopen::<S>)
    .on_magic_tap(magic_tap::<S>)
    .in_window_popup_menus(in_window_menus)
    .on_popup_menu(popup_request::<S>)
    .on_field_menu(field_menu::<S>)
}

/// The macOS Services the app offers (`NSServices` in its bundle), by message: what each one
/// hands over reaches the app's `service` listeners.
pub(crate) fn services<S: HostState>(mut app: rune::App<S>, messages: &[String]) -> rune::App<S> {
    for message in messages {
        let name = message.clone();
        app = app.on_service(message.as_str(), move |s: &mut S, input: &ServiceInput, tx: &mut Tx| {
            s.effect_ui_mut().system_event("service", service(&name, input), tx);
        });
    }
    app
}

pub(crate) fn service(message: &str, input: &ServiceInput) -> Data {
    let maybe = |s: &Option<String>| s.as_deref().map_or(Data::Nil, Data::str);
    Data::map([
        ("message", Data::str(message)),
        ("text", maybe(&input.text)),
        ("urls", Data::List(input.urls.iter().map(|u| Data::str(u)).collect())),
        ("files", Data::List(input.files.iter().map(|p| Data::str(&p.to_string_lossy())).collect())),
        ("image", input.image.as_deref().map_or(Data::Nil, |b| Data::Bytes(b.into()))),
        ("userData", maybe(&input.user_data)),
    ])
}

/// A frame the app asked for (`frame`, a resize, centering) landed, or a newer one took its place.
pub(crate) fn frame_landed<S: HostState>(s: &mut S, landed: FrameLanded, tx: &mut Tx) {
    let [x, y, width, height] = landed.frame.map(|v| Data::Num(v.into()));
    let superseded = Data::Bool(landed.superseded);
    let payload = Data::map([
        ("type", Data::str("framelanded")),
        ("x", x),
        ("y", y),
        ("width", width),
        ("height", height),
        ("superseded", superseded),
    ]);
    s.effect_ui_mut().window_event(payload, tx);
}

fn visibility<S: HostState>(s: &mut S, visible: bool, tx: &mut Tx) {
    s.effect_ui_mut().window_event(Data::map([("type", Data::str("visibility")), ("visible", Data::Bool(visible))]), tx);
}

/// The system is short of memory: the engine collects its garbage, then the app hears it.
fn memory_warning<S: HostState>(s: &mut S, tx: &mut Tx) -> bool {
    let ui = s.effect_ui_mut();
    ui.collect_garbage();
    ui.system_event("memorywarning", Data::Map(Vec::new()), tx);
    false
}

fn power<S: HostState>(s: &mut S, event: PowerEvent, tx: &mut Tx) {
    let fields = match event {
        PowerEvent::WillSleep => vec![("type", Data::str("sleep"))],
        PowerEvent::DidWake { user } => vec![("type", Data::str("wake")), ("user", Data::Bool(user))],
        PowerEvent::ScreenLocked => vec![("type", Data::str("lock"))],
        PowerEvent::ScreenUnlocked => vec![("type", Data::str("unlock"))],
        PowerEvent::SessionActive => vec![("type", Data::str("sessionActive"))],
        PowerEvent::SessionInactive => vec![("type", Data::str("sessionInactive"))],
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

/// A later launch handed over by `Options::single_instance`: it brings the app forward, as a
/// launch without the hook would, and passes its arguments on.
fn open_args<S: HostState>(s: &mut S, launch: LaunchArgs, tx: &mut Tx) {
    if let Some(app) = app_ops() {
        app.open();
    }
    let args = launch.args().iter().map(|a| Data::str(&a.to_string_lossy())).collect();
    let mut fields = vec![("args", Data::List(args))];
    if let Some(cwd) = launch.cwd() {
        fields.push(("cwd", Data::str(&cwd.to_string_lossy())));
    }
    s.effect_ui_mut().system_event("open", Data::map(fields), tx);
}

fn spotlight_open<S: HostState>(s: &mut S, id: String, tx: &mut Tx) {
    s.effect_ui_mut().system_event("spotlight", Data::map([("id", Data::str(&id))]), tx);
}

fn reopen<S: HostState>(s: &mut S, visible: bool, tx: &mut Tx) -> bool {
    s.effect_ui_mut().system_event("reopen", Data::map([("visible", Data::Bool(visible))]), tx) & answer::PREVENTED != 0
}

/// VoiceOver's Magic Tap (iOS) that no element took: a listener that claims it keeps iOS's own
/// action from running.
fn magic_tap<S: HostState>(s: &mut S, tx: &mut Tx) -> bool {
    s.effect_ui_mut().system_event("magictap", Data::Map(Vec::new()), tx) & answer::PREVENTED != 0
}

/// macOS asks before the app quits (its Quit item, logging out); a listener that claims it keeps
/// the app running until it quits on its own.
fn quit_request<S: HostState>(s: &mut S, tx: &mut Tx) -> QuitResponse {
    let answer = s.effect_ui_mut().system_event("quitrequest", Data::Map(Vec::new()), tx);
    if answer & answer::PREVENTED != 0 { QuitResponse::Defer } else { QuitResponse::Quit }
}

/// The app is quitting, or on the web the page is going away (closed, reloaded, left, or put in
/// the back-forward cache): the last moment to save, synchronously.
pub(crate) fn quit<S: HostState>(s: &mut S, tx: &mut Tx) {
    s.effect_ui_mut().system_event("quit", Data::Map(Vec::new()), tx);
}

/// A popup menu Rune leaves to the app: the app draws it and answers with `popupResolve`, or
/// it closes at once when nothing takes it. One Rune closes first comes as `popupmenuclosed`.
fn popup_request<S: HostState>(s: &mut S, request: PopupMenuRequest, tx: &mut Tx) {
    let point = request.point();
    let Data::Map(mut fields) = menus::describe(request.menu()) else { return };
    fields.push(("x".into(), Data::Num(point.x.into())));
    fields.push(("y".into(), Data::Num(point.y.into())));
    let ui = s.effect_ui_mut();
    let taken = ui.emit("popupmenu", Data::Map(fields), tx) & answer::PREVENTED != 0;
    if !taken {
        tx.resolve_popup_menu(None);
    } else if request.is_open() {
        // Kept to tell the app when Rune closes it (blur, its anchor gone, a newer menu).
        ui.system.drawn_popup = Some(request);
    }
}

/// A text field's own menu (Cut, Copy, Paste, spelling) Rune leaves to the app: the app draws it
/// and answers with `fieldMenuResolve`, or it closes at once when nothing takes it.
fn field_menu<S: HostState>(s: &mut S, request: FieldMenuRequest, tx: &mut Tx) {
    let point = request.point();
    let Data::Map(mut fields) = menus::describe(request.menu()) else { return };
    fields.push(("field".into(), request.field_key().map_or(Data::Nil, Data::str)));
    fields.push(("x".into(), Data::Num(point.x.into())));
    fields.push(("y".into(), Data::Num(point.y.into())));
    let taken = s.effect_ui_mut().emit("fieldmenu", Data::Map(fields), tx) & answer::PREVENTED != 0;
    if !taken {
        tx.resolve_field_menu(None);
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
