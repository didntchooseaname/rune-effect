use std::collections::HashMap;
use std::sync::Arc;

use rune::taskbar::AppBadgeError;
use rune::{
    AppIcon, ColorScheme, Haptic, HapticOutcome, ImpactStrength, JumpItem, JumpList, KeepAwakeError, KeepAwakeGuard, KeepAwakeScope, Tx,
};
use rune_effect_js::Data;

use super::hooks::app_ops;
use super::{Failure, Inbox, bytes, flag, list, number, text};

/// Plays `{ kind }`: `selection`, an impact (`light`, `medium`, `heavy`, `soft`, `rigid`) or an
/// outcome (`success`, `warning`, `error`). Rune asks for it everywhere, so a host that embeds
/// the app can play it; only macOS, iOS and Android have haptics to play.
pub(crate) fn haptic(args: &Data, tx: &mut Tx) -> Result<Data, Failure> {
    let haptic = match text(args, "kind").unwrap_or_default() {
        "selection" => Haptic::Selection,
        "light" => Haptic::Impact(ImpactStrength::Light),
        "medium" => Haptic::Impact(ImpactStrength::Medium),
        "heavy" => Haptic::Impact(ImpactStrength::Heavy),
        "soft" => Haptic::Impact(ImpactStrength::Soft),
        "rigid" => Haptic::Impact(ImpactStrength::Rigid),
        "success" => Haptic::Notify(HapticOutcome::Success),
        "warning" => Haptic::Notify(HapticOutcome::Warning),
        "error" => Haptic::Notify(HapticOutcome::Error),
        other => return Err(Failure::Failed(format!("no haptic `{other}`"))),
    };
    tx.haptic(haptic);
    if cfg!(any(target_os = "macos", target_os = "ios", target_os = "android")) {
        Ok(Data::Nil)
    } else {
        Err(Failure::Unsupported("this platform plays no haptics".into()))
    }
}

fn jump_item(d: &Data) -> JumpItem {
    let item = JumpItem::new(text(d, "title").unwrap_or_default(), text(d, "argument").unwrap_or_default());
    match text(d, "description") {
        Some(description) => item.description(description),
        None => item,
    }
}

/// `{ tasks: [{ title, argument, description }], categories: [{ name, items }] }`.
pub(crate) fn jump_list(args: &Data) -> JumpList {
    let mut out = JumpList::new();
    for task in list(args, "tasks") {
        out = out.task(jump_item(task));
    }
    for category in list(args, "categories") {
        out = out.category(text(category, "name").unwrap_or_default(), list(category, "items").iter().map(jump_item).collect());
    }
    out
}

/// `{ image }` (PNG or JPEG bytes; macOS reads any image), `{ light, dark }`, or `{ bundle: true }`
/// for the icon the app was built with.
pub(crate) fn app_icon(args: &Data) -> Result<AppIcon, Failure> {
    match (bytes(args, "image"), bytes(args, "light"), bytes(args, "dark")) {
        (Some(image), ..) => Ok(AppIcon::Image(image)),
        (None, Some(light), Some(dark)) => Ok(AppIcon::Pair { light, dark }),
        _ if flag(args, "bundle") == Some(true) => Ok(AppIcon::Bundle),
        _ => Err(Failure::Failed("an app icon is `{ image }`, `{ light, dark }` or `{ bundle: true }`".into())),
    }
}

/// Shows or hides the app's Dock icon (macOS).
pub(crate) fn dock_icon(args: &Data) -> Result<Data, Failure> {
    if !cfg!(target_os = "macos") {
        return Err(Failure::Unsupported("only macOS has a Dock icon".into()));
    }
    let app = app_ops().ok_or_else(|| Failure::Unsupported("the app isn't running".into()))?;
    app.set_dock_icon(flag(args, "visible").unwrap_or(true));
    Ok(Data::Nil)
}

/// The colour scheme every window without one of its own follows, and the app's native menus
/// and dialogs on macOS.
pub(crate) fn app_scheme(args: &Data) -> Result<Data, Failure> {
    if cfg!(target_arch = "wasm32") {
        return Err(Failure::Unsupported("a page follows the browser's colour scheme".into()));
    }
    let scheme = match text(args, "scheme") {
        Some("light") => ColorScheme::Light,
        Some("dark") => ColorScheme::Dark,
        _ => ColorScheme::System,
    };
    let app = app_ops().ok_or_else(|| Failure::Unsupported("the app isn't running".into()))?;
    app.set_color_scheme(scheme);
    Ok(Data::Nil)
}

/// `{ count }`: one badge for the whole app over the windows' own counts (the Dock on macOS, the
/// icon on iOS), shown while the app runs whether or not a window is open. 0 hides it; `null`
/// gives the windows' counts back.
pub(crate) fn app_badge(args: &Data) -> Result<Data, Failure> {
    let count = number(args, "count").map(|n| n.max(0.0) as u32);
    if cfg!(target_os = "ios") {
        return if rune_notify::set_badge(count.unwrap_or(0)) {
            Ok(Data::Nil)
        } else {
            Err(Failure::Unsupported("notifications are unavailable".into()))
        };
    }
    rune::taskbar::set_app_badge(count).map(|()| Data::Nil).map_err(|e| {
        if e == AppBadgeError::Unsupported { Failure::Unsupported(e.to_string()) } else { Failure::Failed(e.to_string()) }
    })
}

/// `{ id, on, scope, reason }`: keeps the computer from sleeping (`system`) or the screen too
/// (`display`) until the same `id` lets go, with or without a window showing. `reason` is what
/// the system shows for it.
pub(crate) fn keep_awake(holds: &mut HashMap<String, KeepAwakeGuard>, args: &Data) -> Result<Data, Failure> {
    let (scope, name) = match text(args, "scope") {
        Some("display") => (KeepAwakeScope::Display, "display"),
        _ => (KeepAwakeScope::System, "system"),
    };
    let id = text(args, "id").unwrap_or(name).to_owned();
    if flag(args, "on") != Some(true) {
        holds.remove(&id);
        return Ok(Data::Nil);
    }
    match KeepAwakeGuard::acquire(scope, text(args, "reason").unwrap_or("Working")) {
        Ok(guard) => {
            holds.insert(id, guard);
            Ok(Data::Nil)
        }
        Err(KeepAwakeError::Unsupported(why)) => Err(Failure::Unsupported(why)),
        Err(e) => Err(Failure::Failed(e.to_string())),
    }
}

/// `{ family, text }`: how many characters of `text` the installed family's regular face draws,
/// `null` when the family isn't installed. Its character map may come from disk, so the count
/// runs off the UI thread and answers `token`.
pub(crate) fn font_coverage(args: &Data, token: u32, inbox: &Arc<Inbox>) {
    let family = text(args, "family").unwrap_or_default().to_owned();
    let chars: Vec<char> = text(args, "text").unwrap_or_default().chars().collect();
    let inbox = inbox.clone();
    super::off_thread(move || {
        let covered = rune::text::family_coverage(&family, &chars);
        inbox.reply(token, Ok(covered.map_or(Data::Nil, |n| Data::Num(n as f64))));
    });
}
