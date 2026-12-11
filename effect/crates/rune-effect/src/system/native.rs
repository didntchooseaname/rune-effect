use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, Weak};

use rune::tray::{Tray, TrayEvent, TrayIcon, TrayItem, TraySpec};
use rune_effect_js::Data;

use super::{Inbox, flag, number, strings, text};

/// Why a service call failed. The app sees `reason` (`unsupported`, `denied`, `failed`) and the
/// message.
#[derive(Clone, Debug, PartialEq)]
pub enum Failure {
    Unsupported(String),
    Denied(String),
    Failed(String),
}

impl Failure {
    pub(crate) fn parts(self) -> (&'static str, String) {
        match self {
            Failure::Unsupported(m) => ("unsupported", m),
            Failure::Denied(m) => ("denied", m),
            Failure::Failed(m) => ("failed", m),
        }
    }

    pub(crate) fn from_open_path(e: rune::OpenPathError) -> Self {
        match e {
            rune::OpenPathError::Unsupported => Failure::Unsupported("this platform can't open paths".into()),
            other => Failure::Failed(format!("{other:?}")),
        }
    }
}

/// The platform services that live outside a window's `Tx`: tray items, notifications, login
/// items, message dialogs and the display list. `RuneNative` is Rune's; tests supply their own.
pub trait Native {
    /// Starts hearing what the platform reports on its own, such as notification clicks.
    fn start(&self, _inbox: &Arc<Inbox>) {}
    /// Shows the tray item `id`, or updates it.
    fn tray(&self, id: &str, spec: &Data, inbox: &Arc<Inbox>) -> Result<(), Failure>;
    fn tray_remove(&self, id: &str);
    /// Whether a tray host shows the item `id` now: `Nil` while the system hasn't said.
    fn tray_host(&self, _id: &str) -> Result<Data, Failure> {
        Err(Failure::Unsupported("this platform has no tray".into()))
    }
    fn notify(&self, spec: &Data) -> Result<(), Failure>;
    fn notify_remove(&self, ids: &[String]);
    /// Answers `token` through `inbox` with `allowed`, `provisional`, `undetermined`, `denied`
    /// or `unavailable`.
    fn notify_permission(&self, request: bool, token: u32, inbox: &Arc<Inbox>);
    /// Sets the login item when `enabled` is given, and answers `token` with its status.
    fn login_item(&self, enabled: Option<bool>, token: u32, inbox: &Arc<Inbox>);
    /// The index of the button pressed, `Nil` when dismissed.
    fn message_dialog(&self, spec: &Data) -> Result<Data, Failure>;
    fn displays(&self) -> Vec<Data>;
    /// Holds the global shortcut `id` (`{ accelerator | doublePress, within, description, hold }`),
    /// answers `token` once the system has it, and reports it as `shortcut` events.
    fn shortcut(&self, _id: &str, _spec: &Data, token: u32, inbox: &Arc<Inbox>) {
        inbox.reply(token, Err(Failure::Unsupported("no global shortcuts".into())));
    }
    fn shortcut_remove(&self, _id: &str) {}
    /// Who holds `accelerator`, when the system can say: this app, another, or the system.
    fn shortcut_owner(&self, _accelerator: &str) -> Result<Data, Failure> {
        Err(Failure::Unsupported("no global shortcuts".into()))
    }
    /// Follows a key of the desktop's settings, reported as `desktopsetting` events carrying `id`.
    fn desktop_setting(&self, _id: &str, _namespace: &str, _key: &str, _inbox: &Arc<Inbox>) -> Result<(), Failure> {
        Err(Failure::Unsupported("no desktop settings".into()))
    }
    fn desktop_setting_stop(&self, _id: &str) {}
    /// The taskbar button's jump list (Windows) or the Dock icon's menu (macOS).
    fn jump_list(&self, _spec: &Data) -> Result<(), Failure> {
        Err(Failure::Unsupported("no jump list".into()))
    }
    /// The app's icon: `{ image }`, `{ light, dark }` or `{ bundle: true }`.
    fn app_icon(&self, _spec: &Data) -> Result<(), Failure> {
        Err(Failure::Unsupported("no app icon".into()))
    }
    /// Adds items to the system's search index (Spotlight).
    fn search_index(&self, _items: &[Data]) -> Result<(), Failure> {
        Err(Failure::Unsupported("no search index".into()))
    }
    /// Takes items out of the system's search index: `{ ids }`, `{ domain }`, or all of them.
    fn search_remove(&self, _spec: &Data) -> Result<(), Failure> {
        Err(Failure::Unsupported("no search index".into()))
    }
    /// Replaces a domain's items in the search index, answering `token` once the index has them.
    fn search_replace(&self, _domain: &str, _items: &[Data], token: u32, inbox: &Arc<Inbox>) {
        inbox.reply(token, Err(Failure::Unsupported("no search index".into())));
    }
}

/// What a tray item was made with: whether a primary click opens its menu, and whether it takes
/// file drops. A change makes the item again.
type Made = (bool, bool);

#[derive(Default)]
pub struct RuneNative {
    trays: RefCell<HashMap<String, (Tray, Made)>>,
    shortcuts: super::shortcuts::Shared,
    settings: RefCell<HashMap<String, rune::DesktopSettingWatch>>,
}

static CLICKS: Mutex<Option<Weak<Inbox>>> = Mutex::new(None);

fn tray_items(list: &[Data]) -> Vec<TrayItem> {
    list.iter().map(tray_item).collect()
}

/// `{ id, label, enabled, checked, shortcut }`, `{ separator: true }` or `{ label, items }`.
fn tray_item(item: &Data) -> TrayItem {
    if flag(item, "separator") == Some(true) {
        return TrayItem::Separator;
    }
    let label = text(item, "label").unwrap_or_default();
    let enabled = flag(item, "enabled").unwrap_or(true);
    if let Some(Data::List(children)) = item.get("items") {
        return TrayItem::submenu(label, tray_items(children)).enabled(enabled);
    }
    // Every item says whether it is checked; only a checked one shows as a check item.
    let entry = match flag(item, "checked") {
        Some(true) => TrayItem::check(text(item, "id").unwrap_or_default(), label, true),
        _ => TrayItem::action(text(item, "id").unwrap_or_default(), label),
    }
    .enabled(enabled);
    match super::menus::shortcut(item) {
        Some(s) => entry.key_equivalent(s),
        None => entry,
    }
}

/// What the app hears of a tray item's event.
pub(crate) fn tray_event(key: &str, event: TrayEvent) -> Option<Data> {
    let tray = ("tray", Data::str(key));
    Some(match event {
        TrayEvent::Menu(item) => Data::map([tray, ("type", Data::str("menu")), ("item", Data::str(&item))]),
        TrayEvent::Activate { .. } => Data::map([tray, ("type", Data::str("activate"))]),
        TrayEvent::MenuOpened => Data::map([tray, ("type", Data::str("menuopened"))]),
        TrayEvent::HostChanged(shown) => Data::map([tray, ("type", Data::str("host")), ("shown", Data::Bool(shown))]),
        TrayEvent::FilesDropped(paths) => {
            let files = paths.iter().map(|p| Data::str(&p.to_string_lossy())).collect();
            Data::map([tray, ("type", Data::str("files")), ("files", Data::List(files))])
        }
        _ => return None,
    })
}

/// A plain disc, for a tray item the app gave no icon.
fn disc() -> TrayIcon {
    const N: u32 = 32;
    let mut px = Vec::with_capacity((N * N * 4) as usize);
    for y in 0..N {
        for x in 0..N {
            let (dx, dy) = (x as f32 - 15.5, y as f32 - 15.5);
            let a = ((14.0 - (dx * dx + dy * dy).sqrt()).clamp(0.0, 1.0) * 255.0) as u8;
            px.extend_from_slice(&[0, 0, 0, a]);
        }
    }
    TrayIcon::rgba(N, N, px).template(true)
}

fn icon(spec: &Data) -> Result<TrayIcon, Failure> {
    match spec.get("icon") {
        Some(Data::Bytes(png)) => TrayIcon::from_png(png).map_err(|e| Failure::Failed(format!("{e:?}"))),
        _ => Ok(disc()),
    }
}

fn tray_failure(e: rune::TrayError) -> Failure {
    match e {
        rune::TrayError::Unsupported => Failure::Unsupported("this platform has no tray".into()),
        other => Failure::Failed(format!("{other:?}")),
    }
}

fn status(s: rune::LoginItemStatus) -> Data {
    Data::str(match s {
        rune::LoginItemStatus::Enabled => "enabled",
        rune::LoginItemStatus::Disabled => "disabled",
        rune::LoginItemStatus::RequiresApproval => "requiresApproval",
        rune::LoginItemStatus::NotFound => "notFound",
        rune::LoginItemStatus::Unsupported => "unsupported",
    })
}

fn permission(p: rune_notify::Permission) -> Data {
    Data::str(match p {
        rune_notify::Permission::Allowed => "allowed",
        rune_notify::Permission::Provisional => "provisional",
        rune_notify::Permission::NotDetermined => "undetermined",
        rune_notify::Permission::Denied => "denied",
        _ => "unavailable",
    })
}

impl Native for RuneNative {
    fn start(&self, inbox: &Arc<Inbox>) {
        static INSTALLED: std::sync::Once = std::sync::Once::new();
        if let Ok(mut c) = CLICKS.lock() {
            *c = Some(Arc::downgrade(inbox));
        }
        INSTALLED.call_once(|| {
            rune_notify::on_click(|click| {
                let Some(inbox) = CLICKS.lock().ok().and_then(|c| c.as_ref().and_then(Weak::upgrade)) else { return };
                let mut fields = vec![("id", Data::str(&click.id))];
                if let Some(reply) = click.input("reply") {
                    fields.push(("reply", Data::str(reply)));
                } else if let Some(action) = click.action() {
                    fields.push(("action", Data::str(action)));
                }
                let info = click.info.iter().map(|(k, v)| (Arc::from(k.as_str()), Data::str(v))).collect();
                fields.push(("info", Data::Map(info)));
                inbox.event("notification", Data::map(fields));
            });
        });
    }

    fn tray(&self, id: &str, spec: &Data, inbox: &Arc<Inbox>) -> Result<(), Failure> {
        let title = text(spec, "title").unwrap_or_default();
        let tooltip = text(spec, "tooltip").unwrap_or(title);
        let label = text(spec, "accessibilityLabel").unwrap_or_default();
        let made = (flag(spec, "menuOnPrimaryClick").unwrap_or(false), flag(spec, "acceptFileDrops").unwrap_or(false));
        let menu = tray_items(super::list(spec, "menu"));
        // The primary click's menu and file drops are fixed when the item is made: a change makes
        // it again.
        let kept = self.trays.borrow_mut().remove(id).filter(|(_, was)| *was == made);
        if let Some((tray, made)) = kept {
            tray.set_menu(menu);
            tray.set_tooltip(tooltip);
            tray.set_title(title);
            tray.set_accessibility_label(label);
            let icon = icon(spec).and_then(|i| tray.set_icon(i).map_err(tray_failure));
            self.trays.borrow_mut().insert(id.to_owned(), (tray, made));
            return icon;
        }
        let spec = TraySpec::new(id, title, icon(spec)?)
            .tooltip(tooltip)
            .menu(menu)
            .menu_on_primary_click(made.0)
            .accept_file_drops(made.1);
        let (inbox, key) = (Arc::downgrade(inbox), id.to_owned());
        let tray = Tray::new(spec, move |event| {
            let Some(inbox) = inbox.upgrade() else { return };
            if let Some(payload) = tray_event(&key, event) {
                inbox.event("tray", payload);
            }
        })
        .map_err(tray_failure)?;
        tray.set_accessibility_label(label);
        self.trays.borrow_mut().insert(id.to_owned(), (tray, made));
        Ok(())
    }

    fn tray_remove(&self, id: &str) {
        self.trays.borrow_mut().remove(id);
    }

    fn tray_host(&self, id: &str) -> Result<Data, Failure> {
        let trays = self.trays.borrow();
        let (tray, _) = trays.get(id).ok_or_else(|| Failure::Failed(format!("no tray item `{id}`")))?;
        Ok(tray.host_shown().map_or(Data::Nil, Data::Bool))
    }

    fn notify(&self, spec: &Data) -> Result<(), Failure> {
        let mut n = rune_notify::Notification::new(text(spec, "id").unwrap_or("notification"), text(spec, "title").unwrap_or_default())
            .sound(flag(spec, "sound").unwrap_or(false));
        if let Some(body) = text(spec, "body") {
            n = n.body(body);
        }
        if let Some(Data::List(actions)) = spec.get("actions") {
            for a in actions {
                n = n.action(text(a, "id").unwrap_or_default(), text(a, "label").unwrap_or_default());
            }
        }
        if let Some(reply) = spec.get("reply").filter(|r| matches!(r, Data::Map(_))) {
            n = n.reply("reply", text(reply, "placeholder").unwrap_or_default(), text(reply, "label").unwrap_or("Send"));
        }
        if let Some(Data::Map(info)) = spec.get("info") {
            for (k, v) in info {
                n = n.info(k.to_string(), v.as_str().unwrap_or_default());
            }
        }
        if rune_notify::post(&n) {
            Ok(())
        } else if cfg!(any(target_os = "macos", target_os = "windows", target_os = "linux", target_os = "ios", target_os = "android")) {
            Err(Failure::Failed("the system did not show the notification".into()))
        } else {
            Err(Failure::Unsupported("this platform has no notifications".into()))
        }
    }

    fn notify_remove(&self, ids: &[String]) {
        rune_notify::remove(&ids.iter().map(String::as_str).collect::<Vec<_>>());
    }

    fn notify_permission(&self, request: bool, token: u32, inbox: &Arc<Inbox>) {
        let inbox = inbox.clone();
        let answer = move |p| inbox.reply(token, Ok(permission(p)));
        if request { rune_notify::request_permission(answer) } else { rune_notify::permission(answer) }
    }

    #[cfg(not(target_arch = "wasm32"))]
    fn login_item(&self, enabled: Option<bool>, token: u32, inbox: &Arc<Inbox>) {
        // The platform calls block, so they run off the UI thread.
        let inbox = inbox.clone();
        std::thread::spawn(move || {
            let outcome = match enabled {
                None => Ok(status(rune::login_item_status())),
                Some(on) => rune::set_login_item(on).map(status).map_err(|e| match e {
                    rune::LoginItemError::Unsupported(m) => Failure::Unsupported(m),
                    rune::LoginItemError::Denied(m) => Failure::Denied(m),
                    rune::LoginItemError::Invalid(m) | rune::LoginItemError::Failed(m) => Failure::Failed(m),
                }),
            };
            inbox.reply(token, outcome);
        });
    }

    #[cfg(target_arch = "wasm32")]
    fn login_item(&self, _enabled: Option<bool>, token: u32, inbox: &Arc<Inbox>) {
        let _ = status;
        inbox.reply(token, Err(Failure::Unsupported("browsers have no login items".into())));
    }

    fn message_dialog(&self, spec: &Data) -> Result<Data, Failure> {
        let kind = match text(spec, "kind") {
            Some("warning") => rune::MessageKind::Warning,
            Some("error") => rune::MessageKind::Error,
            _ => rune::MessageKind::Info,
        };
        let mut dialog = rune::MessageDialog::new(text(spec, "message").unwrap_or_default()).kind(kind);
        if let Some(title) = text(spec, "title") {
            dialog = dialog.title(title);
        }
        if let Some(detail) = text(spec, "detail") {
            dialog = dialog.detail(detail);
        }
        let cancel = number(spec, "cancel").map(|n| n as usize);
        for (i, label) in strings(spec, "buttons").into_iter().enumerate() {
            dialog = dialog.button(if Some(i) == cancel { rune::MessageButton::cancel(label) } else { label.into() });
        }
        match dialog.try_show() {
            rune::MessageResult::Clicked(i) => Ok(Data::Num(i as f64)),
            rune::MessageResult::Dismissed => Ok(Data::Nil),
            _ => Err(Failure::Unsupported("this platform has no message dialogs".into())),
        }
    }

    fn displays(&self) -> Vec<Data> {
        rune::displays().iter().map(display).collect()
    }

    fn shortcut(&self, id: &str, spec: &Data, token: u32, inbox: &Arc<Inbox>) {
        super::shortcuts::register(&self.shortcuts, id, spec, token, inbox);
    }

    fn shortcut_remove(&self, id: &str) {
        super::shortcuts::remove(&self.shortcuts, id);
    }

    fn shortcut_owner(&self, accelerator: &str) -> Result<Data, Failure> {
        super::shortcuts::owner(accelerator)
    }

    fn desktop_setting(&self, id: &str, namespace: &str, key: &str, inbox: &Arc<Inbox>) -> Result<(), Failure> {
        if !cfg!(target_os = "linux") {
            return Err(Failure::Unsupported("only Linux desktops publish their settings".into()));
        }
        let (inbox, tag, ns, name) = (Arc::downgrade(inbox), id.to_owned(), namespace.to_owned(), key.to_owned());
        let watch = rune::desktop_setting(namespace, key, move |value| {
            let Some(inbox) = inbox.upgrade() else { return };
            let fields = [("id", Data::str(&tag)), ("namespace", Data::str(&ns)), ("key", Data::str(&name)), ("value", setting(&value))];
            inbox.event("desktopsetting", Data::map(fields));
        });
        self.settings.borrow_mut().insert(id.to_owned(), watch);
        Ok(())
    }

    fn desktop_setting_stop(&self, id: &str) {
        self.settings.borrow_mut().remove(id);
    }

    fn jump_list(&self, spec: &Data) -> Result<(), Failure> {
        if !cfg!(any(target_os = "windows", target_os = "macos")) {
            return Err(Failure::Unsupported("only the Windows taskbar and the macOS Dock have jump lists".into()));
        }
        rune::set_jump_list(super::desktop::jump_list(spec));
        Ok(())
    }

    fn app_icon(&self, spec: &Data) -> Result<(), Failure> {
        if !cfg!(any(target_os = "macos", target_os = "windows", target_os = "linux")) {
            return Err(Failure::Unsupported("this platform has no app icon to set".into()));
        }
        rune::set_app_icon_choice(super::desktop::app_icon(spec)?).map_err(Failure::Failed)
    }

    fn search_index(&self, items: &[Data]) -> Result<(), Failure> {
        let items: Vec<rune::SpotlightItem> = items.iter().map(super::search::item).collect();
        rune::spotlight_index(&items).map_err(super::search::failure)
    }

    fn search_remove(&self, spec: &Data) -> Result<(), Failure> {
        super::search::remove(spec)
    }

    fn search_replace(&self, domain: &str, items: &[Data], token: u32, inbox: &Arc<Inbox>) {
        super::search::replace(domain, items, token, inbox);
    }
}

/// A desktop setting's value: a boolean, a number or a string.
fn setting(value: &rune::DesktopSetting) -> Data {
    if let Some(b) = value.as_bool() {
        return Data::Bool(b);
    }
    if let Some(s) = value.as_str() {
        return Data::str(s);
    }
    value.as_f64().map_or(Data::Nil, Data::Num)
}

pub(crate) fn display(d: &rune::Display) -> Data {
    let ((wx, wy), (ww, wh)) = d.work_area();
    let n = |v: f64| Data::Num(v);
    Data::map([
        ("name", d.name.as_deref().map_or(Data::Nil, Data::str)),
        ("x", n(d.position.0.into())),
        ("y", n(d.position.1.into())),
        ("width", n(d.size.0.into())),
        ("height", n(d.size.1.into())),
        ("scale", n(d.scale)),
        ("primary", Data::Bool(d.primary)),
        ("workArea", Data::map([("x", n(wx.into())), ("y", n(wy.into())), ("width", n(ww.into())), ("height", n(wh.into()))])),
    ])
}
