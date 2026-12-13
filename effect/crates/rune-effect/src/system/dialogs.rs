use std::collections::VecDeque;
use std::io::Read;
use std::num::NonZeroUsize;
use std::path::{Path, PathBuf};

use rune::machine::{Attempt, Effects, Seq};
use rune::{
    FileDialogError, FileDialogOptions, FileHandle, FileHandleResult, FileHandlesResult, PhotoFilter, PhotoPickerError,
    PhotoPickerOptions, PhotoPickerResult, PhotoRepresentation, SaveFileChoice, Tx,
};
use rune_effect_js::Data;

use super::{Attach, Failure, fail, flag, number, ok, settle, strings, text};
use crate::js::Completer;
use crate::protocol::Call as Op;
use crate::{EffectUi, HostState};

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Kind {
    Open { multiple: bool },
    /// `with_filter` answers the filter the person chose too.
    Save { with_filter: bool },
    Folder,
    /// The photo library; picks are read into bytes, or copied into `save_to`.
    Photos { options: PhotoPickerOptions, save_to: Option<PathBuf> },
    /// Files the app reads and writes through handles (`files.rs`), where there are no paths.
    Handles { multiple: bool, save: bool },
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

pub(crate) fn options(args: &Data) -> FileDialogOptions {
    let mut o = FileDialogOptions::new();
    if let Some(title) = text(args, "title") {
        o.title = title.to_owned();
    }
    o.directory = text(args, "directory").map(PathBuf::from);
    o.file_name = text(args, "fileName").map(str::to_owned);
    if let Some(label) = text(args, "filterLabel") {
        o = o.filter_label(label);
    }
    if let Some(label) = text(args, "confirmLabel") {
        o = o.confirm_label(label);
    }
    if let Some(label) = text(args, "nameFieldLabel") {
        o = o.name_field_label(label);
    }
    if let Some(message) = text(args, "message") {
        o = o.message(message);
    }
    if let Some(add) = flag(args, "addToRecent") {
        o = o.add_to_recent(add);
    }
    if let Some(allow) = flag(args, "allowDirectories") {
        o = o.allow_directories(allow);
    }
    if let Some(Data::List(filters)) = args.get("filters") {
        for f in filters {
            let extensions = strings(f, "extensions");
            o = o.filter(text(f, "name").unwrap_or_default(), &extensions.iter().map(String::as_str).collect::<Vec<_>>());
        }
    }
    o
}

/// `{ filter: images | videos | imagesAndVideos, limit, representation: compatible | current }`;
/// `limit` is 1 by default and 0 for any number.
fn photo_options(args: &Data) -> PhotoPickerOptions {
    let filter = match text(args, "filter") {
        Some("videos") => PhotoFilter::Videos,
        Some("imagesAndVideos") => PhotoFilter::ImagesAndVideos,
        _ => PhotoFilter::Images,
    };
    let representation = match text(args, "representation") {
        Some("current") => PhotoRepresentation::Current,
        _ => PhotoRepresentation::Compatible,
    };
    let limit = number(args, "limit").map_or(1, |n| n.max(0.0) as usize);
    PhotoPickerOptions::new().filter(filter).representation(representation).selection_limit(NonZeroUsize::new(limit))
}

fn path(p: PathBuf) -> Data {
    Data::str(&p.to_string_lossy())
}

fn choice(c: SaveFileChoice) -> Data {
    Data::map([("path", path(c.path)), ("filter", c.filter_index.map_or(Data::Nil, |i| Data::Num(i as f64)))])
}

/// Picked photos are files that go when their handles drop: read them now, off the UI thread.
fn picked(done: Completer, result: PhotoPickerResult, save_to: Option<PathBuf>) {
    let handles = match result {
        Ok(Some(handles)) => handles,
        Ok(None) => return ok(done, Data::Nil),
        Err(PhotoPickerError::Unsupported) => return fail(done, Failure::Unsupported("this platform has no photo library picker".into())),
        Err(PhotoPickerError::Failed(why)) => return fail(done, Failure::Failed(why)),
    };
    super::off_thread(move || {
        let photos = handles.iter().map(|h| photo(h, save_to.as_deref())).collect::<Result<Vec<_>, _>>();
        settle(done, photos.map(Data::List));
    });
}

/// `{ name, mime, bytes }`, or `{ name, mime, path }` once copied into `save_to`.
pub(crate) fn photo(h: &FileHandle, save_to: Option<&Path>) -> Result<Data, Failure> {
    let failed = |e: std::io::Error| Failure::Failed(format!("can't read `{}`: {e}", h.name()));
    let mut reader = h.reader().map_err(failed)?;
    let mut fields = vec![("name", Data::str(h.name())), ("mime", h.mime().map_or(Data::Nil, Data::str))];
    match save_to {
        Some(dir) => {
            let name = Path::new(h.name()).file_name().map_or_else(|| "photo".into(), |n| n.to_owned());
            let to = dir.join(name);
            let mut file = std::fs::File::create(&to).map_err(failed)?;
            std::io::copy(&mut reader, &mut file).map_err(failed)?;
            fields.push(("path", path(to)));
        }
        None => {
            let mut bytes = Vec::new();
            reader.read_to_end(&mut bytes).map_err(failed)?;
            fields.push(("bytes", Data::Bytes(bytes.into())));
        }
    }
    Ok(Data::map(fields))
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
        Op::SaveFile => Kind::Save { with_filter: flag(args, "withFilter").unwrap_or(false) },
        Op::OpenFolder => Kind::Folder,
        Op::PickPhotos => Kind::Photos { options: photo_options(args), save_to: text(args, "saveTo").map(PathBuf::from) },
        Op::PickFile => Kind::Handles { multiple: flag(args, "multiple").unwrap_or(false), save: flag(args, "save").unwrap_or(false) },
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

/// Keeps the handles the person picked for the app's later reads and writes.
fn handles<S: HostState>(s: &mut S, done: Completer, picked: FileHandlesResult, one: bool) {
    match picked {
        Ok(picked) => super::files::picked(&mut s.effect_ui_mut().system.files, done, picked, one),
        Err(e) => fail(done, Failure::Unsupported(e.0)),
    }
}

fn single(r: FileHandleResult) -> FileHandlesResult {
    r.map(|h| h.map(|h| vec![h]))
}

fn one<S: HostState>(done: Completer, attempt: Attempt) -> impl FnOnce(&mut S, Result<Option<PathBuf>, FileDialogError>, &mut Tx) + 'static {
    move |s, r, tx| {
        settle(done, answer(r.map(|p| p.map(path))));
        answered(s, attempt, tx);
    }
}

pub(crate) fn show<S: HostState>(tx: &mut Tx, kind: Kind, options: FileDialogOptions, attempt: Attempt, done: Completer) {
    match kind {
        Kind::Open { multiple: true } => {
            tx.open_files(options, move |s: &mut S, r: Result<Option<Vec<PathBuf>>, FileDialogError>, tx: &mut Tx| {
                settle(done, answer(r.map(|p| p.map(|paths| Data::List(paths.into_iter().map(path).collect())))));
                answered(s, attempt, tx);
            })
        }
        Kind::Save { with_filter: true } => {
            tx.save_file_with_filter(options, move |s: &mut S, r: Result<Option<SaveFileChoice>, FileDialogError>, tx: &mut Tx| {
                settle(done, answer(r.map(|c| c.map(choice))));
                answered(s, attempt, tx);
            })
        }
        Kind::Photos { options, save_to } => tx.pick_photos(options, move |s: &mut S, r: PhotoPickerResult, tx: &mut Tx| {
            picked(done, r, save_to);
            answered(s, attempt, tx);
        }),
        Kind::Handles { save: true, .. } => tx.pick_save_file(options, move |s: &mut S, r: FileHandleResult, tx: &mut Tx| {
            handles(s, done, single(r), true);
            answered(s, attempt, tx);
        }),
        Kind::Handles { multiple: true, .. } => tx.pick_files(options, move |s: &mut S, r: FileHandlesResult, tx: &mut Tx| {
            handles(s, done, r, false);
            answered(s, attempt, tx);
        }),
        Kind::Handles { .. } => tx.pick_file(options, move |s: &mut S, r: FileHandleResult, tx: &mut Tx| {
            handles(s, done, single(r), true);
            answered(s, attempt, tx);
        }),
        Kind::Save { .. } => tx.save_file(options, one::<S>(done, attempt)),
        Kind::Folder => tx.open_folder(options, one::<S>(done, attempt)),
        Kind::Open { .. } => tx.open_file(options, one::<S>(done, attempt)),
    }
}
