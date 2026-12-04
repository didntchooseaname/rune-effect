use rune::{AppIcon, ColorScheme, Haptic, HapticOutcome, ImpactStrength, JumpItem, JumpList, Tx};
use rune_effect_js::Data;

use super::hooks::app_ops;
use super::{Failure, bytes, flag, list, text};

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
