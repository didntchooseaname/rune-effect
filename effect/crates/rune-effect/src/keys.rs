use rune::{Key, KeyEvent, KeyFallback, Tx};

use rune_effect_js::Data;

pub fn key_name(key: &Key) -> String {
    match key {
        Key::Text(t) => t.clone(),
        Key::Command(c) => c.to_string(),
        Key::Enter => "Enter".into(),
        Key::Backspace => "Backspace".into(),
        Key::Delete => "Delete".into(),
        Key::Left => "ArrowLeft".into(),
        Key::Right => "ArrowRight".into(),
        Key::Up => "ArrowUp".into(),
        Key::Down => "ArrowDown".into(),
        Key::Home => "Home".into(),
        Key::End => "End".into(),
        Key::PageUp => "PageUp".into(),
        Key::PageDown => "PageDown".into(),
        Key::Insert => "Insert".into(),
        Key::Escape => "Escape".into(),
        Key::Tab => "Tab".into(),
        Key::Function(n) => format!("F{n}"),
        Key::ContextMenu => "ContextMenu".into(),
        Key::BrowserBack => "BrowserBack".into(),
        Key::BrowserForward => "BrowserForward".into(),
        _ => "Unidentified".into(),
    }
}

/// `repeat`: the OS auto-repeat of a held key. `editable`: a text field has focus.
pub fn key_payload(ev: &KeyEvent, repeat: bool, editable: bool) -> Data {
    Data::map([
        ("key", Data::str(&key_name(&ev.key))),
        ("shift", Data::Bool(ev.mods.shift)),
        ("ctrl", Data::Bool(ev.mods.ctrl)),
        ("alt", Data::Bool(ev.mods.alt)),
        ("meta", Data::Bool(ev.mods.logo)),
        ("mod", Data::Bool(ev.mods.cmd)),
        ("repeat", Data::Bool(repeat)),
        ("editable", Data::Bool(editable)),
    ])
}

/// `key_payload` and what the handler's `Tx` knows of the key: the physical key as
/// `KeyboardEvent.code` names it, and the menu or window action Rune runs unless a handler
/// takes it (`fallback`).
pub fn key_payload_tx(ev: &KeyEvent, tx: &Tx, editable: bool) -> Data {
    let mut payload = key_payload(ev, tx.key_repeat(), editable);
    if let Data::Map(fields) = &mut payload {
        if let Some(code) = tx.physical_key().and_then(rune::dom_code) {
            fields.push(("code".into(), Data::str(code)));
        }
        if let Some(f) = tx.key_fallback() {
            fields.push(("fallback".into(), Data::str(fallback(f))));
        }
    }
    payload
}

fn fallback(f: KeyFallback) -> &'static str {
    match f {
        KeyFallback::Close => "close",
        KeyFallback::Minimize => "minimize",
        KeyFallback::Menu => "menu",
        KeyFallback::WindowMenu => "windowMenu",
        _ => "other",
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "keys_tests.rs"]
mod tests;
