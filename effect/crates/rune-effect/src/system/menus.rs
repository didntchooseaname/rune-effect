use std::cell::RefCell;

use rune::{MenuItem, PopupAnchor, PopupEntry, PopupItem, PopupMenu, Shortcut, Tx};
use rune_effect_js::Data;

use super::{Failure, flag, number, text};
use crate::HostState;

/// Menu items arrive as `{ id, label, enabled, checked, shortcut }`, `{ separator: true }` or
/// `{ label, items }` for a submenu.
fn items(args: &Data) -> &[Data] {
    match args.get("items") {
        Some(Data::List(l)) => l,
        _ => &[],
    }
}

pub(crate) fn shortcut(item: &Data) -> Option<Shortcut> {
    text(item, "shortcut")?.parse().ok()
}

fn popup_menu(list: &[Data]) -> PopupMenu {
    list.iter().fold(PopupMenu::new(), |menu, item| {
        let label = text(item, "label").unwrap_or_default();
        let enabled = flag(item, "enabled").unwrap_or(true);
        if flag(item, "separator") == Some(true) {
            return menu.separator();
        }
        if item.get("items").is_some() {
            return menu.submenu_enabled(label, popup_menu(items(item)), enabled);
        }
        let mut entry = PopupItem::new(text(item, "id").unwrap_or(label), label)
            .enabled(enabled)
            .checked(flag(item, "checked").unwrap_or(false));
        if let Some(s) = shortcut(item) {
            entry = entry.key_equivalent(s);
        }
        menu.item(entry)
    })
}

/// A `popupMenu` call: the menu, and where it opens (`x`, `y` in window points, or the element
/// `anchor` names).
pub(crate) fn popup(args: &Data) -> Result<(PopupMenu, PopupAnchor), Failure> {
    if items(args).is_empty() {
        return Err(Failure::Failed("a popup menu needs items".into()));
    }
    let anchor = match (number(args, "x"), number(args, "y"), text(args, "anchor")) {
        (Some(x), Some(y), _) => PopupAnchor::Point(x as f32, y as f32),
        (_, _, Some(key)) => PopupAnchor::Key(key.to_owned()),
        _ => PopupAnchor::Point(0.0, 0.0),
    };
    Ok((popup_menu(items(args)), anchor))
}

/// A popup menu Rune asks the app to draw itself, as the app's items.
pub(crate) fn describe(menu: &PopupMenu) -> Data {
    let entries = menu.entries().iter().filter_map(|entry| {
        Some(match entry {
            PopupEntry::Item(i) => Data::map([
                ("id", Data::str(i.id())),
                ("label", Data::str(i.title())),
                ("enabled", Data::Bool(i.is_enabled())),
                ("checked", Data::Bool(i.is_checked())),
            ]),
            PopupEntry::Separator => Data::map([("separator", Data::Bool(true))]),
            PopupEntry::Submenu { title, menu, enabled } => {
                let Data::Map(mut fields) = describe(menu) else { return None };
                fields.push(("label".into(), Data::str(title)));
                fields.push(("enabled".into(), Data::Bool(*enabled)));
                Data::Map(fields)
            }
            _ => return None,
        })
    });
    Data::map([("items", Data::List(entries.collect()))])
}

fn menu_item<S: HostState>(item: &Data) -> MenuItem<S> {
    if flag(item, "separator") == Some(true) {
        return MenuItem::separator();
    }
    let label = text(item, "label").unwrap_or_default();
    let enabled = flag(item, "enabled").unwrap_or(true);
    if item.get("items").is_some() {
        return MenuItem::submenu(label, items(item).iter().map(menu_item::<S>)).enabled(enabled);
    }
    let id = text(item, "id").unwrap_or(label).to_owned();
    let picked = Data::map([("menu", Data::str("app")), ("item", Data::str(&id))]);
    let mut entry = MenuItem::with_action(label, move |s: &mut S, tx: &mut Tx| {
        s.effect_ui_mut().system_event("menu", picked.clone(), tx);
    })
    .id(id)
    .enabled(enabled)
    .checked(flag(item, "checked").unwrap_or(false));
    if let Some(s) = shortcut(item) {
        entry = entry.key_equivalent(s);
    }
    entry
}

/// The menu bar `{ menus: [{ title, items }] }` describes; an empty title is the app menu.
pub(crate) fn menu_bar<S: HostState>(args: &Data) -> Vec<MenuItem<S>> {
    let Some(Data::List(menus)) = args.get("menus") else { return Vec::new() };
    let mut out = Vec::new();
    for menu in menus {
        let title = text(menu, "title").unwrap_or_default();
        for item in items(menu) {
            let entry = menu_item::<S>(item);
            out.push(if title.is_empty() { entry } else { entry.menu(title) });
        }
    }
    out
}

type SetMenu = Box<dyn Fn(&Data) -> Result<(), rune::MenuError>>;

thread_local! {
    static SET_MENU: RefCell<Option<SetMenu>> = const { RefCell::new(None) };
}

pub(crate) fn set_menu_with(f: SetMenu) {
    SET_MENU.set(Some(f));
}

pub(crate) fn app_menu(args: &Data) -> Result<(), Failure> {
    let set = SET_MENU.with_borrow(|f| f.as_ref().map(|f| f(args)));
    match set {
        None => Err(Failure::Unsupported("the app runs without a menu bar".into())),
        Some(Ok(())) => Ok(()),
        Some(Err(rune::MenuError::Unsupported)) => Err(Failure::Unsupported("this platform has no menu bar".into())),
        Some(Err(e)) => Err(Failure::Failed(format!("{e:?}"))),
    }
}
