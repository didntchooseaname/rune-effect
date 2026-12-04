use std::collections::VecDeque;
use std::path::PathBuf;

use rune::machine::{Attempt, Effects, Seq};
use rune::{FileDialogError, FileDialogOptions, Tx};
use rune_effect_js::Data;

use super::{Attach, Failure, flag, settle, strings, text};
use crate::js::Completer;
use crate::protocol::Call as Op;
use crate::{EffectUi, HostState};

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Kind {
    Open { multiple: bool },
    Save,
    Folder,
}

struct Ask {
    kind: Kind,
    options: FileDialogOptions,
    done: Completer,
}

/// One file dialog shows at a time; the others wait their turn.
#[derive(Debug, Default, PartialEq)]
pub(crate) enum State {
    #[default]
    Idle,
    Open {
        attempt: Attempt,
    },
}

pub(crate) enum Event {
    /// A dialog was asked for; `waiting` says whether one is queued.
    Asked { waiting: bool },
    Answered { attempt: Attempt, waiting: bool },
}

#[derive(Debug, PartialEq)]
pub(crate) enum Effect {
    /// Show the next queued dialog under `attempt`.
    Show(Attempt),
}

pub(crate) fn step(seq: &mut Seq, state: &mut State, event: Event) -> Effects<Effect> {
    match (&*state, event) {
        (State::Idle, Event::Asked { waiting: true }) => {
            let attempt = seq.next();
            *state = State::Open { attempt };
            Effects::one(Effect::Show(attempt))
        }
        (State::Open { attempt }, Event::Answered { attempt: a, waiting }) if *attempt == a => {
            if waiting {
                let attempt = seq.next();
                *state = State::Open { attempt };
                Effects::one(Effect::Show(attempt))
            } else {
                *state = State::Idle;
                Effects::none()
            }
        }
        _ => Effects::none(),
    }
}

#[derive(Default)]
pub(crate) struct Dialogs {
    seq: Seq,
    state: State,
    queue: VecDeque<Ask>,
}

fn options(args: &Data) -> FileDialogOptions {
    let mut o = FileDialogOptions::new();
    if let Some(title) = text(args, "title") {
        o.title = title.to_owned();
    }
    o.directory = text(args, "directory").map(PathBuf::from);
    o.file_name = text(args, "fileName").map(str::to_owned);
    if let Some(Data::List(filters)) = args.get("filters") {
        for f in filters {
            let extensions = strings(f, "extensions");
            o = o.filter(text(f, "name").unwrap_or_default(), &extensions.iter().map(String::as_str).collect::<Vec<_>>());
        }
    }
    o
}

fn path(p: PathBuf) -> Data {
    Data::str(&p.to_string_lossy())
}

fn answer(outcome: Result<Option<Data>, FileDialogError>) -> Result<Data, Failure> {
    match outcome {
        Ok(picked) => Ok(picked.unwrap_or(Data::Nil)),
        // Rune answers this when it was built without native dialogs, and on the web.
        Err(e) => Err(Failure::Unsupported(e.0)),
    }
}

fn shown(effects: Effects<Effect>, ui: &mut EffectUi, attach: &Attach, tx: &mut Tx) {
    for Effect::Show(attempt) in effects {
        if let Some(ask) = ui.system.dialogs.queue.pop_front() {
            (attach.dialog)(tx, ask.kind, ask.options, attempt, ask.done);
        }
    }
}

pub(crate) fn ask(ui: &mut EffectUi, attach: &Attach, op: Op, args: &Data, done: Completer, tx: &mut Tx) {
    let kind = match op {
        Op::SaveFile => Kind::Save,
        Op::OpenFolder => Kind::Folder,
        _ => Kind::Open { multiple: flag(args, "multiple").unwrap_or(false) },
    };
    let d = &mut ui.system.dialogs;
    d.queue.push_back(Ask { kind, options: options(args), done });
    let effects = step(&mut d.seq, &mut d.state, Event::Asked { waiting: true });
    shown(effects, ui, attach, tx);
}

fn answered<S: HostState>(s: &mut S, attempt: Attempt, tx: &mut Tx) {
    let ui = s.effect_ui_mut();
    let Some(attach) = ui.system.attach_table() else { return };
    let d = &mut ui.system.dialogs;
    let waiting = !d.queue.is_empty();
    let effects = step(&mut d.seq, &mut d.state, Event::Answered { attempt, waiting });
    shown(effects, ui, attach, tx);
}

pub(crate) fn show<S: HostState>(tx: &mut Tx, kind: Kind, options: FileDialogOptions, attempt: Attempt, done: Completer) {
    if let Kind::Open { multiple: true } = kind {
        return tx.open_files(options, move |s: &mut S, r: Result<Option<Vec<PathBuf>>, FileDialogError>, tx: &mut Tx| {
            settle(done, answer(r.map(|p| p.map(|paths| Data::List(paths.into_iter().map(path).collect())))));
            answered(s, attempt, tx);
        });
    }
    let one = move |s: &mut S, r: Result<Option<PathBuf>, FileDialogError>, tx: &mut Tx| {
        settle(done, answer(r.map(|p| p.map(path))));
        answered(s, attempt, tx);
    };
    match kind {
        Kind::Save => tx.save_file(options, one),
        Kind::Folder => tx.open_folder(options, one),
        Kind::Open { .. } => tx.open_file(options, one),
    }
}
