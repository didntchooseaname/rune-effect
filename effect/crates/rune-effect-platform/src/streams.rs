use std::io::{ErrorKind, Read, Write};
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{AsyncHandle, Completer, Data};

use crate::mailbox::Mailbox;
use crate::{Table, bad_argument, io_error, promise_fn, spawn_thread, sync_fn};

pub(crate) const CHUNK: usize = 64 * 1024;

pub(crate) enum WriteCmd {
    Data(Arc<[u8]>, Completer),
    End,
}

#[derive(Default)]
pub(crate) struct Entry {
    pub(crate) read: Option<Arc<Mailbox>>,
    pub(crate) write: Option<Sender<WriteCmd>>,
    pub(crate) on_close: Option<Box<dyn FnOnce()>>,
}

impl Entry {
    pub(crate) fn reader(mailbox: Arc<Mailbox>) -> Self {
        Self { read: Some(mailbox), ..Default::default() }
    }

    pub(crate) fn writer(sender: Sender<WriteCmd>) -> Self {
        Self { write: Some(sender), ..Default::default() }
    }
}

#[derive(Default)]
pub(crate) struct Streams {
    table: Table<Entry>,
}

impl Streams {
    pub(crate) fn add(&self, entry: Entry) -> u32 {
        self.table.insert(entry)
    }

    pub(crate) fn close(&self, id: u32) {
        if let Some(entry) = self.table.remove(id) {
            if let Some(m) = entry.read {
                m.close();
            }
            drop(entry.write);
            if let Some(f) = entry.on_close {
                f();
            }
        }
    }
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;

    let s = streams.clone();
    o.set(
        "read",
        promise_fn(ctx, handle, move |args| {
            let id = args.id(0)?;
            let mailbox =
                s.table.with(id, |e| e.read.clone())?.ok_or_else(|| bad_argument("the stream is not readable"))?;
            Ok(move |done: Completer| mailbox.pull(done))
        })?,
    )?;

    let s = streams.clone();
    o.set(
        "write",
        promise_fn(ctx, handle, move |args| {
            let id = args.id(0)?;
            let bytes = args.bytes(1, "chunk")?;
            let sender = s.table.with(id, |e| e.write.clone())?;
            Ok(move |done: Completer| match sender {
                None => done.reject("BadResource: the stream is not writable"),
                Some(tx) => {
                    if let Err(e) = tx.send(WriteCmd::Data(bytes, done))
                        && let WriteCmd::Data(_, done) = e.0
                    {
                        done.reject("BadResource: the stream is closed");
                    }
                }
            })
        })?,
    )?;

    let s = streams.clone();
    o.set(
        "end",
        sync_fn(ctx, move |args| {
            let id = args.id(0)?;
            if let Some(tx) = s.table.with(id, |e| e.write.take()).unwrap_or(None) {
                let _ = tx.send(WriteCmd::End);
            }
            Ok(Data::Nil)
        })?,
    )?;

    let s = streams.clone();
    o.set(
        "close",
        sync_fn(ctx, move |args| {
            s.close(args.id(0)?);
            Ok(Data::Nil)
        })?,
    )?;

    Ok(o)
}

pub(crate) fn read_into<R: Read + Send + 'static>(name: &str, source: R, mailbox: Arc<Mailbox>) -> Result<(), String> {
    spawn_thread(name, move || read_loop(source, &mailbox))
}

/// Writes queued chunks to `sink` on its own thread; `finish` runs after `End` or once the
/// handle is dropped.
pub(crate) fn write_from<W: Write + Send + 'static>(
    name: &str,
    sink: W,
    finish: impl FnOnce(W) + Send + 'static,
) -> Result<Sender<WriteCmd>, String> {
    let (tx, rx) = channel::<WriteCmd>();
    spawn_thread(name, move || write_loop(&rx, sink, finish))?;
    Ok(tx)
}

pub(crate) fn write_loop<W: Write>(rx: &Receiver<WriteCmd>, mut sink: W, finish: impl FnOnce(W)) {
    for cmd in rx.iter() {
        match cmd {
            WriteCmd::Data(bytes, done) => {
                let r = sink.write_all(&bytes).and_then(|()| sink.flush());
                done.settle(r.map(|()| Data::Nil).map_err(|e| io_error(&e)));
            }
            WriteCmd::End => break,
        }
    }
    finish(sink);
}

/// Reads until EOF, an error, or the consumer closes.
pub(crate) fn read_loop<R: Read>(mut source: R, mailbox: &Mailbox) {
    let mut buf = vec![0u8; CHUNK];
    loop {
        match source.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if !mailbox.push(Ok(Data::Bytes(Arc::from(&buf[..n])))) {
                    return;
                }
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => {
                mailbox.push(Err(io_error(&e)));
                break;
            }
        }
    }
    mailbox.end();
}
