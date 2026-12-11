//! Files picked as handles (`pickFile`), for where a picker gives no path the app can open (the
//! web, Android's document providers): `fileRead`, `fileWrite` and `fileRelease` by the id the
//! pick answered.

use std::collections::HashMap;

use rune::FileHandle;
use rune_effect_js::Data;

use super::{Failure, System, bytes, fail, number, ok};
use crate::js::Completer;

/// The handles the app holds, by id, until it releases them.
#[derive(Default)]
pub(crate) struct Files {
    next: u32,
    open: HashMap<u32, FileHandle>,
}

impl Files {
    fn keep(&mut self, handle: FileHandle) -> u32 {
        self.next = self.next.wrapping_add(1);
        self.open.insert(self.next, handle);
        self.next
    }

    fn get(&self, args: &Data) -> Result<FileHandle, Failure> {
        let id = number(args, "id").unwrap_or(-1.0);
        self.open
            .get(&(id as u32))
            .filter(|_| id >= 0.0)
            .cloned()
            .ok_or_else(|| Failure::Failed("no picked file has this id: it was released, or never picked".into()))
    }

    pub(crate) fn release(&mut self, args: &Data) {
        if let Some(id) = number(args, "id") {
            self.open.remove(&(id as u32));
        }
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        self.open.len()
    }
}

/// `{ id, name, mime, size, path }`: `path` only where the handle is a file on disk.
fn describe(id: u32, h: &FileHandle) -> Data {
    let path = h.path().map_or(Data::Nil, |p| Data::str(&p.to_string_lossy()));
    Data::map([
        ("id", Data::Num(id.into())),
        ("name", Data::str(h.name())),
        ("mime", h.mime().map_or(Data::Nil, Data::str)),
        ("size", h.size().map_or(Data::Nil, |n| Data::Num(n as f64))),
        ("path", path),
    ])
}

/// Keeps what the person picked and answers its description (one, or a list); none when they
/// cancelled. A size can take a disk read, so the descriptions are made off the UI thread.
pub(crate) fn picked(files: &mut Files, done: Completer, handles: Option<Vec<FileHandle>>, one: bool) {
    let Some(handles) = handles else { return ok(done, Data::Nil) };
    let kept: Vec<(u32, FileHandle)> = handles.into_iter().map(|h| (files.keep(h.clone()), h)).collect();
    super::off_thread(move || {
        let list: Vec<Data> = kept.iter().map(|(id, h)| describe(*id, h)).collect();
        let answer = if one { list.into_iter().next().unwrap_or(Data::Nil) } else { Data::List(list) };
        ok(done, answer);
    });
}

/// Runs blocking file work on a task, which can wait on the browser's file reads on the web.
fn run(system: &mut System, done: Completer, work: impl FnOnce() -> Result<Data, Failure> + Send + 'static) {
    let token = system.token(done);
    let inbox = system.inbox.clone();
    let failed = inbox.clone();
    if rune::task::spawn("rune-effect-file", move || inbox.reply(token, work())).is_err() {
        failed.reply(token, Err(Failure::Failed("no thread is free to read the file".into())));
    }
}

fn io(name: &str) -> impl Fn(std::io::Error) -> Failure + '_ {
    move |e| match e.kind() {
        std::io::ErrorKind::Unsupported => Failure::Unsupported(format!("`{name}`: {e}")),
        std::io::ErrorKind::PermissionDenied => Failure::Denied(format!("`{name}`: {e}")),
        _ => Failure::Failed(format!("`{name}`: {e}")),
    }
}

/// `{ id, offset, length }`: the bytes from `offset` (0 by default), `length` of them at most or
/// to the end. A range reads only that part of the file.
pub(crate) fn read(system: &mut System, args: &Data, done: Completer) {
    let h = match system.files.get(args) {
        Ok(h) => h,
        Err(f) => return fail(done, f),
    };
    let offset = number(args, "offset").unwrap_or(0.0).max(0.0) as u64;
    let length = number(args, "length").map(|n| n.max(0.0) as usize);
    run(system, done, move || {
        let name = h.name().to_owned();
        let read = match length {
            Some(len) => h.read_range_bytes(offset, len),
            None if offset == 0 => h.read_bytes(),
            None => h.read_bytes().map(|b| b.get(offset as usize..).map_or_else(Vec::new, <[u8]>::to_vec)),
        };
        read.map(|b| Data::Bytes(b.into())).map_err(io(&name))
    });
}

/// `{ id, bytes }`: replaces the file's contents.
pub(crate) fn write(system: &mut System, args: &Data, done: Completer) {
    let h = match system.files.get(args) {
        Ok(h) => h,
        Err(f) => return fail(done, f),
    };
    let Some(data) = bytes(args, "bytes") else {
        return fail(done, Failure::Failed("`fileWrite` needs `bytes`".into()));
    };
    run(system, done, move || {
        let name = h.name().to_owned();
        h.write_bytes(&data).map(|()| Data::Nil).map_err(io(&name))
    });
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "files_tests.rs"]
mod tests;
