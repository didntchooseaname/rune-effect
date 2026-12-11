//! A window's keymap: key sequences (chords included) bound to action ids that bubble from the
//! focused element to the elements whose `keyActions` name them.

use std::sync::Arc;
use std::time::Duration;

use rune::{ActionScope, KeyBinding, KeyBindings, KeyContext, KeyPredicate, Keymap, Tx};
use rune_effect_js::Data;

use super::{Call, Failure, fail, flag, list, number, ok, text, windows};
use crate::EffectUi;
use crate::js::Completer;
use crate::protocol::Call as Op;

fn failed(e: impl std::fmt::Display) -> Failure {
    Failure::Failed(e.to_string())
}

/// Adds one `{ keys, action, when, priority, scope }` binding. `keys` lists alternatives
/// separated by commas, each a sequence of chords (`"mod+k mod+s, f2"`); without an `action`
/// the keys are unbound.
fn bind(keymap: &mut Keymap, b: &Data) -> Result<(), Failure> {
    let keys = text(b, "keys").ok_or_else(|| failed("a binding needs `keys`"))?;
    let sequences = KeyBindings::parse_alternatives(keys).map_err(failed)?;
    let action = text(b, "action").filter(|a| !a.is_empty());
    let when = text(b, "when").map(KeyPredicate::parse).transpose().map_err(failed)?;
    let scope = match text(b, "scope") {
        None | Some("focus") => ActionScope::FocusLocal,
        Some("window") => ActionScope::WindowFallback,
        Some(other) => return Err(failed(format!("a binding's scope is focus or window, got {other:?}"))),
    };
    let priority = number(b, "priority").map(|p| p.clamp(f64::from(i32::MIN), f64::from(i32::MAX)) as i32);
    for sequence in sequences {
        let mut binding = match action {
            Some(a) => KeyBinding::new(sequence, a),
            None => KeyBinding::unbind(sequence),
        };
        if let Some(w) = &when {
            binding = binding.when(w.clone());
        }
        if let Some(p) = priority {
            binding = binding.priority(p);
        }
        keymap.push(binding.scope(scope));
    }
    Ok(())
}

/// The keymap `{ bindings, chordTimeout }` describes (`chordTimeout` in milliseconds).
pub(crate) fn keymap(args: &Data) -> Result<Keymap, Failure> {
    let mut keymap = Keymap::new();
    for b in list(args, "bindings") {
        bind(&mut keymap, b)?;
    }
    if let Some(ms) = number(args, "chordTimeout").filter(|ms| *ms > 0.0 && *ms <= 60_000.0) {
        keymap.set_chord_timeout(Duration::from_secs_f64(ms / 1000.0));
    }
    Ok(keymap)
}

/// What each bound action's shortcut reads as on this platform (`"⌘K ⌘S"`, `"Ctrl+K Ctrl+S"`),
/// outside any key context, or as its first binding reads when each one needs a context.
pub(crate) fn labels(keymap: &Keymap, args: &Data) -> Data {
    let mut out: Vec<(Arc<str>, Data)> = Vec::new();
    for action in list(args, "bindings").iter().filter_map(|b| text(b, "action")) {
        if out.iter().any(|(a, _)| &**a == action) {
            continue;
        }
        let label = keymap
            .shortcut_label(action, &KeyContext::default())
            .or_else(|| keymap.bindings_for_action(action).next().map(|b| b.sequence().label()));
        if let Some(label) = label {
            out.push((action.into(), Data::str(&label)));
        }
    }
    Data::Map(out)
}

/// `keymap` and `keymapDispatch` run in the turn of the window they name (`main` by default).
pub(crate) fn call(ui: &mut EffectUi, op: Op, args: Data, done: Completer, tx: &mut Tx) -> Option<Call> {
    let window = text(&args, "window").unwrap_or(windows::MAIN);
    if window != windows::MAIN && ui.system.windows.node_of(window).is_none() {
        fail(done, failed(format!("no window `{window}`")));
        return None;
    }
    let here = tx.window_key().filter(|k| ui.system.windows.node_of(k).is_some()).unwrap_or(windows::MAIN);
    if here != window {
        return Some(Call { op, args, done });
    }
    match op {
        Op::Keymap if flag(&args, "clear") == Some(true) => {
            tx.clear_keymap();
            ok(done, Data::Nil);
        }
        Op::Keymap => match keymap(&args) {
            Ok(keymap) => {
                let labels = labels(&keymap, &args);
                tx.set_keymap(keymap);
                ok(done, Data::map([("labels", labels)]));
            }
            Err(f) => fail(done, f),
        },
        _ => {
            if flag(&args, "cancel") == Some(true) {
                tx.cancel_pending_key_sequence();
            }
            if let Some(action) = text(&args, "action").filter(|a| !a.is_empty()) {
                tx.dispatch_action(action);
            }
            ok(done, Data::Nil);
        }
    }
    None
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "keymaps_tests.rs"]
mod tests;
