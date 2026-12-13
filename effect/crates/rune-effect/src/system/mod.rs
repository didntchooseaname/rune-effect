//! Host services beyond the element tree. The app asks with `call(op, args)` and hears back
//! through window-level events (`menu`, `tray`, `notification`, `power`, `system`, ...).

mod attach;
pub(crate) mod clipboard;
mod desktop;
mod dialogs;
mod files;
mod hooks;
mod keychain;
mod keymaps;
mod menus;
mod native;
mod printing;
mod remote;
mod search;
mod shortcuts;
mod state;
mod window_calls;
pub(crate) mod windows;

use std::collections::HashMap;
use std::rc::Rc;
use std::sync::{Arc, Mutex};

use rune::Tx;
use rune_effect_js::Data;

use crate::EffectUi;
use crate::js::Completer;
use crate::protocol::Call as Op;

pub(crate) use attach::{Attach, attach};
pub(crate) use hooks::services;
pub use hooks::install;
pub use native::{Failure, Native, RuneNative};
pub(crate) use state::Snapshot;

/// A call the app made, waiting for a turn with a `Tx`.
pub(crate) struct Call {
    pub(crate) op: Op,
    pub(crate) args: Data,
    pub(crate) done: Completer,
}

pub(crate) fn ok(done: Completer, value: Data) {
    done.resolve(Data::map([("ok", value)]));
}

pub(crate) fn fail(done: Completer, failure: Failure) {
    let (reason, message) = failure.parts();
    done.resolve(Data::map([("error", Data::str(reason)), ("message", Data::str(&message))]));
}

pub(crate) fn settle(done: Completer, outcome: Result<Data, Failure>) {
    match outcome {
        Ok(v) => ok(done, v),
        Err(f) => fail(done, f),
    }
}

pub(crate) fn text<'a>(args: &'a Data, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Data::as_str)
}

pub(crate) fn flag(args: &Data, key: &str) -> Option<bool> {
    match args.get(key) {
        Some(Data::Bool(b)) => Some(*b),
        _ => None,
    }
}

pub(crate) fn number(args: &Data, key: &str) -> Option<f64> {
    match args.get(key) {
        Some(Data::Num(n)) if n.is_finite() => Some(*n),
        _ => None,
    }
}

pub(crate) fn strings(args: &Data, key: &str) -> Vec<String> {
    match args.get(key) {
        Some(Data::List(l)) => l.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn list<'a>(args: &'a Data, key: &str) -> &'a [Data] {
    match args.get(key) {
        Some(Data::List(l)) => l,
        _ => &[],
    }
}

pub(crate) fn bytes(args: &Data, key: &str) -> Option<Vec<u8>> {
    match args.get(key) {
        Some(Data::Bytes(b)) => Some(b.to_vec()),
        _ => None,
    }
}

/// Runs `job` off the UI thread natively; the web has no thread to move it to.
#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn off_thread(job: impl FnOnce() + Send + 'static) {
    rune_effect_js::spawn_blocking(job);
}

#[cfg(target_arch = "wasm32")]
pub(crate) fn off_thread(job: impl FnOnce() + 'static) {
    job();
}

enum Note {
    Event(&'static str, Data),
    Reply(u32, Result<Data, Failure>),
}

/// Where platform callbacks (on any thread) leave what they heard until the next poll.
#[derive(Default)]
pub struct Inbox {
    notes: Mutex<Vec<Note>>,
    waker: Mutex<Option<rune::Waker>>,
}

impl Inbox {
    /// Sends `payload` to the app's `event` listeners on the next poll.
    pub fn event(&self, event: &'static str, payload: Data) {
        self.push(Note::Event(event, payload));
    }

    /// Settles the call that `token` stands for.
    pub fn reply(&self, token: u32, outcome: Result<Data, Failure>) {
        self.push(Note::Reply(token, outcome));
    }

    fn push(&self, note: Note) {
        if let Ok(mut notes) = self.notes.lock() {
            notes.push(note);
        }
        if let Some(w) = self.waker.lock().ok().and_then(|w| w.clone()) {
            w();
        }
    }

    fn take(&self) -> Vec<Note> {
        self.notes.lock().map(|mut n| std::mem::take(&mut *n)).unwrap_or_default()
    }

    pub(crate) fn set_waker(&self, waker: rune::Waker) {
        if let Ok(mut w) = self.waker.lock() {
            *w = Some(waker);
        }
    }
}

pub(crate) struct System {
    pub(crate) native: Rc<dyn Native>,
    pub(crate) inbox: Arc<Inbox>,
    pub(crate) windows: windows::Windows,
    pub(crate) dialogs: dialogs::Dialogs,
    pub(crate) files: files::Files,
    pub(crate) state: state::Seen,
    pub(crate) edr: state::Edr,
    /// Calls a platform answers later, by token.
    pending: HashMap<u32, Completer>,
    next: u32,
    /// Events that wait for the app to listen.
    events: Vec<(&'static str, Data)>,
    attach: Option<&'static Attach>,
    pushes: remote::Pushes,
    /// Held while the app listens to Rune's diagnostics.
    diagnostics: Option<rune::DiagnosticGuard>,
    /// Held while the app listens to clipboard changes.
    clipboard_watch: Option<rune::ClipboardSubscription>,
    /// Sleep holds by the id the app gave them.
    awake: HashMap<String, rune::KeepAwakeGuard>,
    /// The popup menu the app took to draw, until it answers or Rune closes it.
    pub(crate) drawn_popup: Option<rune::PopupMenuRequest>,
}

impl System {
    pub(crate) fn new(native: Option<Rc<dyn Native>>) -> Self {
        let native = native.unwrap_or_else(|| Rc::new(RuneNative::default()));
        let inbox = hooks::inbox();
        native.start(&inbox);
        Self {
            native,
            inbox,
            windows: windows::Windows::default(),
            dialogs: dialogs::Dialogs::default(),
            files: files::Files::default(),
            state: state::Seen::default(),
            edr: state::Edr::default(),
            pending: HashMap::new(),
            next: 0,
            events: Vec::new(),
            attach: None,
            pushes: remote::Pushes::default(),
            diagnostics: None,
            clipboard_watch: None,
            awake: HashMap::new(),
            drawn_popup: None,
        }
    }

    pub(crate) fn set_attach(&mut self, attach: &'static Attach) {
        self.attach.get_or_insert(attach);
    }

    pub(crate) fn token(&mut self, done: Completer) -> u32 {
        self.next = self.next.wrapping_add(1);
        self.pending.insert(self.next, done);
        self.next
    }

    /// Queues `payload` for the app's `event` listeners.
    pub(crate) fn event(&mut self, event: &'static str, payload: Data) {
        self.events.push((event, payload));
    }
}

impl EffectUi {
    /// Runs the calls the app made, then what this window's turn owes: window changes and
    /// answers that came in from the platform.
    pub(crate) fn run_calls(&mut self, tx: &mut Tx) {
        let calls = self.bridge.calls.take();
        let mut waiting = Vec::new();
        for call in calls {
            if let Some(call) = self.run_call(call, tx) {
                waiting.push(call);
            }
        }
        self.bridge.calls.borrow_mut().splice(0..0, waiting);
        windows::sync(self, tx);
        windows::apply(self, tx);
    }

    fn run_call(&mut self, call: Call, tx: &mut Tx) -> Option<Call> {
        let attach = self.system.attach;
        let Call { op, args, done } = call;
        match op {
            Op::WindowUpdate
            | Op::WindowFocus
            | Op::WindowClose
            | Op::WindowMinimize
            | Op::WindowInfo
            | Op::Badge
            | Op::WindowAttention
            | Op::WindowZoom
            | Op::WindowTabs
            | Op::WindowPointer
            | Op::WindowDrag
            | Op::WindowCursor => window_calls::call(self, op, &args, done, tx),
            Op::KeepAwake => {
                let ops = vec![windows::Op::KeepAwake(flag(&args, "on").unwrap_or(false))];
                self.system.windows.queue(text(&args, "window").unwrap_or(windows::MAIN), ops);
                ok(done, Data::Nil);
            }
            Op::Displays => ok(done, Data::List(self.system.native.displays())),
            Op::PopupMenu => match (attach, menus::popup(&args)) {
                (None, _) => return Some(Call { op, args, done }),
                (Some(a), Ok((menu, anchor))) => (a.popup)(tx, menu, anchor, done),
                (Some(_), Err(f)) => fail(done, f),
            },
            Op::PopupResolve => {
                self.system.drawn_popup = None;
                tx.resolve_popup_menu(text(&args, "id"));
                ok(done, Data::Nil);
            }
            Op::AppMenu => settle(done, menus::app_menu(&args).map(|()| Data::Nil)),
            Op::Tray => {
                let id = text(&args, "id").unwrap_or("tray").to_owned();
                settle(done, self.system.native.tray(&id, &args, &self.system.inbox).map(|()| Data::Nil));
            }
            Op::TrayRemove => {
                self.system.native.tray_remove(text(&args, "id").unwrap_or("tray"));
                ok(done, Data::Nil);
            }
            Op::TrayHost => settle(done, self.system.native.tray_host(text(&args, "id").unwrap_or("tray"))),
            Op::Notify => settle(done, self.system.native.notify(&args).map(|()| Data::Nil)),
            Op::NotifyRemove => {
                self.system.native.notify_remove(&strings(&args, "ids"));
                ok(done, Data::Nil);
            }
            Op::NotifyPermission => {
                let token = self.system.token(done);
                let request = flag(&args, "request").unwrap_or(false);
                self.system.native.notify_permission(request, token, &self.system.inbox);
            }
            Op::LoginItem => {
                let token = self.system.token(done);
                self.system.native.login_item(flag(&args, "enabled"), token, &self.system.inbox);
            }
            Op::MessageDialog => settle(done, self.system.native.message_dialog(&args)),
            Op::OpenFile | Op::SaveFile | Op::OpenFolder | Op::PickPhotos | Op::PickFile => {
                let Some(a) = attach else { return Some(Call { op, args, done }) };
                dialogs::ask(self, a, op, &args, done, tx);
            }
            Op::ClipboardWrite => match (attach, clipboard::write(&args)) {
                (None, _) => return Some(Call { op, args, done }),
                (Some(a), Ok(clipboard::Write::Content(content))) => (a.copy)(tx, content, done),
                (Some(a), Ok(clipboard::Write::Offer(offer))) => (a.offer)(tx, offer, done),
                (Some(_), Ok(clipboard::Write::Secret(text, after))) => {
                    let _ = tx.copy_secret(text, after);
                    ok(done, Data::Nil);
                }
                (Some(_), Err(f)) => fail(done, f),
            },
            Op::ClipboardRead => match attach {
                None => return Some(Call { op, args, done }),
                Some(a) => (a.read)(tx, done),
            },
            Op::ClipboardFormats => match attach {
                None => return Some(Call { op, args, done }),
                Some(a) => (a.formats)(tx, done),
            },
            Op::ClipboardReadFormat => match attach {
                None => return Some(Call { op, args, done }),
                Some(a) => match text(&args, "mime") {
                    Some(mime) => (a.read_format)(tx, mime.to_owned(), done),
                    None => fail(done, Failure::Failed("`clipboardReadFormat` needs a `mime`".into())),
                },
            },
            Op::ClipboardWatch => {
                let on = flag(&args, "on").unwrap_or(false);
                self.system.clipboard_watch = on.then(|| clipboard::watch(&self.system.inbox));
                ok(done, Data::Nil);
            }
            Op::ClipboardRevision => ok(done, clipboard::revision()),
            Op::ClipboardClearSecret => {
                tx.clear_secret_clipboard();
                ok(done, Data::Nil);
            }
            Op::PrimaryOffer | Op::PrimaryRead if !cfg!(target_os = "linux") => {
                fail(done, Failure::Unsupported("only Linux has a primary selection".into()));
            }
            Op::PrimaryOffer => match attach {
                None => return Some(Call { op, args, done }),
                Some(a) => {
                    (a.offer_primary)(tx, text(&args, "text").unwrap_or_default().to_owned());
                    ok(done, Data::Nil);
                }
            },
            Op::PrimaryRead => match attach {
                None => return Some(Call { op, args, done }),
                Some(a) => (a.read_primary)(tx, done),
            },
            Op::FieldMenuResolve => {
                tx.resolve_field_menu(text(&args, "id"));
                ok(done, Data::Nil);
            }
            Op::ShortcutRegister => {
                let id = text(&args, "id").unwrap_or("shortcut").to_owned();
                let token = self.system.token(done);
                self.system.native.shortcut(&id, &args, token, &self.system.inbox);
            }
            Op::ShortcutRemove => {
                self.system.native.shortcut_remove(text(&args, "id").unwrap_or("shortcut"));
                ok(done, Data::Nil);
            }
            Op::ShortcutOwner => settle(done, self.system.native.shortcut_owner(text(&args, "accelerator").unwrap_or_default())),
            Op::DesktopSetting => {
                let (id, namespace, key) = (text(&args, "id"), text(&args, "namespace"), text(&args, "key"));
                let watched = self.system.native.desktop_setting(
                    id.unwrap_or_default(),
                    namespace.unwrap_or_default(),
                    key.unwrap_or_default(),
                    &self.system.inbox,
                );
                settle(done, watched.map(|()| Data::Nil));
            }
            Op::DesktopSettingStop => {
                self.system.native.desktop_setting_stop(text(&args, "id").unwrap_or_default());
                ok(done, Data::Nil);
            }
            Op::JumpList => settle(done, self.system.native.jump_list(&args).map(|()| Data::Nil)),
            Op::AppIcon => settle(done, self.system.native.app_icon(&args).map(|()| Data::Nil)),
            Op::SearchIndex => settle(done, self.system.native.search_index(list(&args, "items")).map(|()| Data::Nil)),
            Op::SearchRemove => settle(done, self.system.native.search_remove(&args).map(|()| Data::Nil)),
            Op::SearchReplace => {
                let token = self.system.token(done);
                let domain = text(&args, "domain").unwrap_or_default();
                self.system.native.search_replace(domain, list(&args, "items"), token, &self.system.inbox);
            }
            Op::CredentialRead | Op::CredentialWrite | Op::CredentialDelete => {
                let token = self.system.token(done);
                keychain::call(op, &args, token, &self.system.inbox);
            }
            Op::UserPresence => match attach {
                None => return Some(Call { op, args, done }),
                Some(a) => (a.presence)(tx, keychain::presence_options(&args), done),
            },
            Op::Print | Op::PrintPdf => settle(done, printing::call(op, &args)),
            Op::Haptic => settle(done, desktop::haptic(&args, tx)),
            Op::DockIcon => settle(done, desktop::dock_icon(&args)),
            Op::AppBadge => settle(done, desktop::app_badge(&args)),
            Op::KeepSystemAwake => settle(done, desktop::keep_awake(&mut self.system.awake, &args)),
            Op::EdrHeadroom => {
                self.system.edr.listen(flag(&args, "on").unwrap_or(false));
                // The views run again to read it.
                self.system.windows.restyle();
                ok(done, Data::Nil);
            }
            Op::FontCoverage => {
                let token = self.system.token(done);
                desktop::font_coverage(&args, token, &self.system.inbox);
            }
            Op::AppScheme => settle(done, desktop::app_scheme(&args)),
            Op::Relaunch => {
                tx.relaunch();
                ok(done, Data::Nil);
            }
            Op::RemoteNotifications => settle(done, remote::register(tx)),
            Op::RemoteNotificationDone => settle(done, remote::done(&mut self.system.pushes, &args)),
            Op::Diagnostics => {
                let on = flag(&args, "on").unwrap_or(false);
                self.system.diagnostics = on.then(|| remote::tap(&self.system.inbox));
                ok(done, Data::Nil);
            }
            Op::SystemInfo => {
                let info = self.system.state.info();
                ok(done, info);
            }
            Op::Keymap | Op::KeymapDispatch => return keymaps::call(self, op, args, done, tx),
            Op::FileRead => files::read(&mut self.system, &args, done),
            Op::FileWrite => files::write(&mut self.system, &args, done),
            Op::FileRelease => {
                self.system.files.release(&args);
                ok(done, Data::Nil);
            }
            Op::SystemIdle => {
                let idle = rune::system_idle_time().map_or(Data::Nil, |d| Data::Num(d.as_secs_f64() * 1000.0));
                ok(done, idle);
            }
            Op::ConfirmLeave if !cfg!(target_arch = "wasm32") => {
                fail(done, Failure::Unsupported("only a browser asks before leaving a page".into()));
            }
            Op::ConfirmLeave => {
                tx.set_confirm_leave(flag(&args, "on").unwrap_or(false));
                ok(done, Data::Nil);
            }
            Op::OpenPath => {
                let path = text(&args, "path").unwrap_or_default();
                let opened = if flag(&args, "reveal") == Some(true) { tx.reveal_path(path) } else { tx.open_path(path) };
                settle(done, opened.map(|()| Data::Nil).map_err(Failure::from_open_path));
            }
        }
        None
    }

    /// Delivers what platform callbacks left in the inbox and the events that waited for a
    /// listener.
    pub(crate) fn poll_system(&mut self, tx: &mut Tx) {
        if self.system.drawn_popup.take_if(|r| !r.is_open()).is_some() {
            self.system.event("popupmenuclosed", Data::Map(Vec::new()));
        }
        for note in self.system.inbox.take() {
            match note {
                Note::Event(event, payload) => {
                    if let Some(slot) = self.system.events.iter_mut().find(|(name, _)| *name == event) {
                        slot.1 = payload;
                    } else {
                        self.system.events.push((event, payload));
                    }
                }
                Note::Reply(token, outcome) => {
                    if let Some(done) = self.system.pending.remove(&token) {
                        settle(done, outcome);
                    }
                }
            }
        }
        for (id, payload) in self.system.windows.take_events() {
            if self.wants(id, crate::Event::Window) {
                self.dispatch(id, crate::Event::Window, payload, tx);
            }
        }
        if self.bridge.global.borrow().is_some() {
            for (event, payload) in std::mem::take(&mut self.system.events) {
                self.emit(event, payload, tx);
            }
        }
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests;

#[cfg(all(test, not(target_arch = "wasm32")))]
mod desktop_tests;
