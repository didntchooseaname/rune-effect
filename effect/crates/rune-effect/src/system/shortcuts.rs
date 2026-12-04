use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use rune::machine::{Attempt, Effects, Seq};
use rune::{DoublePress, Shortcut, ShortcutError, ShortcutId, ShortcutModifier, ShortcutPhase};
use rune_effect_js::Data;

use super::hooks::{Fire, Ops, app_ops};
use super::{Failure, Inbox, flag, number, text};

/// What a global shortcut listens for.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Trigger {
    Chord(Shortcut),
    /// A modifier pressed twice.
    Double(DoublePress),
}

/// A `shortcutRegister` call: `{ id, accelerator | doublePress, within, description, hold }`.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Spec {
    pub(crate) trigger: Trigger,
    pub(crate) description: String,
    /// Reports releases too.
    pub(crate) hold: bool,
}

pub(crate) fn parse(args: &Data) -> Result<Spec, Failure> {
    let trigger = match (text(args, "accelerator"), text(args, "doublePress")) {
        (Some(chord), _) => Trigger::Chord(chord.parse().map_err(failure)?),
        (None, Some(modifier)) => {
            let modifier: ShortcutModifier = modifier.parse().map_err(failure)?;
            let mut double = DoublePress::new(modifier);
            if let Some(ms) = number(args, "within").filter(|ms| *ms > 0.0) {
                double = double.within(Duration::from_secs_f64(ms / 1000.0));
            }
            Trigger::Double(double)
        }
        (None, None) => return Err(Failure::Failed("a global shortcut needs an `accelerator` or a `doublePress`".into())),
    };
    let description = text(args, "description").unwrap_or_default().to_owned();
    Ok(Spec { trigger, description, hold: flag(args, "hold").unwrap_or(false) })
}

pub(crate) fn failure(e: ShortcutError) -> Failure {
    let message = e.to_string();
    match e {
        ShortcutError::Unsupported => Failure::Unsupported(message),
        ShortcutError::Conflict | ShortcutError::PermissionDenied => Failure::Denied(message),
        _ => Failure::Failed(message),
    }
}

/// One global shortcut the app asked for, by the app's id for it. `I` is the system's id.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum State<I> {
    /// The system was asked (on Linux the person may be asked too).
    Asking { attempt: Attempt },
    Held { id: I },
    /// The app let go while the system was still asked: drop the grab once it answers.
    Dropping { attempt: Attempt },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Event<I> {
    /// Asked for, again or anew: replaces what was asked before.
    Ask { attempt: Attempt },
    Registered { attempt: Attempt, id: I },
    Refused { attempt: Attempt },
    Remove,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Effect<I> {
    Register(Attempt),
    Unregister(I),
}

/// Steps the registration an app id names; `None` is none.
pub(crate) fn step<I: Copy>(state: &mut Option<State<I>>, event: Event<I>) -> Effects<Effect<I>> {
    match (*state, event) {
        (Some(State::Held { id }), Event::Ask { attempt }) => {
            *state = Some(State::Asking { attempt });
            Effects::two(Effect::Unregister(id), Effect::Register(attempt))
        }
        (_, Event::Ask { attempt }) => {
            *state = Some(State::Asking { attempt });
            Effects::one(Effect::Register(attempt))
        }
        (Some(State::Asking { attempt }), Event::Registered { attempt: answered, id }) if attempt == answered => {
            *state = Some(State::Held { id });
            Effects::none()
        }
        (Some(State::Dropping { attempt }), Event::Registered { attempt: answered, id }) if attempt == answered => {
            *state = None;
            Effects::one(Effect::Unregister(id))
        }
        // An answer to an attempt no longer asked for: its grab goes.
        (_, Event::Registered { id, .. }) => Effects::one(Effect::Unregister(id)),
        (Some(State::Asking { attempt } | State::Dropping { attempt }), Event::Refused { attempt: answered })
            if attempt == answered =>
        {
            *state = None;
            Effects::none()
        }
        (Some(State::Held { id }), Event::Remove) => {
            *state = None;
            Effects::one(Effect::Unregister(id))
        }
        (Some(State::Asking { attempt }), Event::Remove) => {
            *state = Some(State::Dropping { attempt });
            Effects::none()
        }
        _ => Effects::none(),
    }
}

/// The global shortcuts `RuneNative` holds. Linux answers on a worker, so it is shared.
#[derive(Default)]
pub(crate) struct Table {
    seq: Seq,
    held: HashMap<String, State<ShortcutId>>,
}

pub(crate) type Shared = Arc<Mutex<Table>>;

fn advance(table: &Shared, key: &str, event: Event<ShortcutId>) -> Effects<Effect<ShortcutId>> {
    let mut table = table.lock().unwrap_or_else(PoisonError::into_inner);
    let mut state = table.held.remove(key);
    let effects = step(&mut state, event);
    if let Some(state) = state {
        table.held.insert(key.to_owned(), state);
    }
    effects
}

/// Lets go of the grabs `effects` drop, and returns the attempt they ask to register, if any.
fn release(ops: &Ops, effects: Effects<Effect<ShortcutId>>) -> Option<Attempt> {
    let mut register = None;
    for effect in effects {
        match effect {
            Effect::Unregister(id) => {
                let _ = ops.unregister(id);
            }
            Effect::Register(attempt) => register = Some(attempt),
        }
    }
    register
}

fn fire(inbox: &Arc<Inbox>, key: &str) -> Fire {
    let (inbox, key) = (Arc::downgrade(inbox), key.to_owned());
    Arc::new(move |phase: ShortcutPhase| {
        let Some(inbox) = inbox.upgrade() else { return };
        let phase = if phase == ShortcutPhase::Released { "released" } else { "pressed" };
        inbox.event("shortcut", Data::map([("id", Data::str(&key)), ("phase", Data::str(phase))]));
    })
}

/// Asks the system for the global shortcut `key` and answers `token` with what it said.
pub(crate) fn register(table: &Shared, key: &str, args: &Data, token: u32, inbox: &Arc<Inbox>) {
    let spec = match parse(args) {
        Ok(spec) => spec,
        Err(f) => return inbox.reply(token, Err(f)),
    };
    let Some(ops) = app_ops() else {
        return inbox.reply(token, Err(Failure::Unsupported("global shortcuts need a running app".into())));
    };
    let attempt = table.lock().unwrap_or_else(PoisonError::into_inner).seq.next();
    if release(&ops, advance(table, key, Event::Ask { attempt })).is_none() {
        return;
    }
    let (table, inbox, key) = (table.clone(), inbox.clone(), key.to_owned());
    let ask = move || {
        let outcome = ops.register(&spec, &key, fire(&inbox, &key));
        let event = match outcome {
            Ok(id) => Event::Registered { attempt, id },
            Err(_) => Event::Refused { attempt },
        };
        release(&ops, advance(&table, &key, event));
        inbox.reply(token, outcome.map(|_| Data::Nil).map_err(failure));
    };
    // Linux asks the person through the GlobalShortcuts portal, which can take minutes.
    #[cfg(target_os = "linux")]
    std::thread::spawn(ask);
    #[cfg(not(target_os = "linux"))]
    ask();
}

pub(crate) fn remove(table: &Shared, key: &str) {
    let effects = advance(table, key, Event::Remove);
    if let Some(ops) = app_ops() {
        release(&ops, effects);
    }
}

/// Who holds `accelerator`, when the system can say.
pub(crate) fn owner(accelerator: &str) -> Result<Data, Failure> {
    let shortcut: Shortcut = accelerator.parse().map_err(failure)?;
    let ops = app_ops().ok_or_else(|| Failure::Unsupported("global shortcuts need a running app".into()))?;
    Ok(ops.owner(&shortcut).map_or(Data::Nil, |o| Data::str(&o)))
}

#[cfg(test)]
#[path = "shortcuts_tests.rs"]
mod tests;
