mod crypto;
mod fs;
mod http;
mod mailbox;
mod net;
mod process;
mod server;
mod sqlite;
mod streams;
mod sys;
mod term;
mod worker;
mod ws;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::io;
use std::rc::Rc;
use std::sync::Arc;

use rune_effect_js::rquickjs::{self, Ctx, Exception, Function, IntoJs, Object};
use rune_effect_js::{AsyncHandle, Completer, Data, host_fn};

pub use worker::register_worker;

/// Installs the natives as `globalThis.__rune_platform`.
pub fn install<'js>(ctx: &Ctx<'js>, handle: &AsyncHandle) -> rquickjs::Result<()> {
    let streams = Rc::new(streams::Streams::default());
    let root = Object::new(ctx.clone())?;
    root.set("sys", sys::install(ctx, handle, &streams)?)?;
    root.set("term", term::install(ctx, handle, &streams)?)?;
    root.set("stream", streams::install(ctx, handle, &streams)?)?;
    root.set("fs", fs::install(ctx, handle)?)?;
    root.set("http", http::install(ctx, handle, &streams)?)?;
    root.set("process", process::install(ctx, handle, &streams)?)?;
    root.set("net", net::install(ctx, handle, &streams)?)?;
    root.set("ws", ws::install(ctx, handle)?)?;
    root.set("sql", sqlite::install(ctx, handle)?)?;
    root.set("worker", worker::install(ctx, handle)?)?;
    root.set("crypto", crypto::install(ctx, handle)?)?;
    root.set("server", server::install(ctx, handle, &streams)?)?;
    ctx.globals().set("__rune_platform", root)
}

pub(crate) struct Args(pub(crate) Vec<Data>);

impl Args {
    pub(crate) fn get(&self, i: usize) -> &Data {
        self.0.get(i).unwrap_or(&Data::Nil)
    }

    pub(crate) fn str(&self, i: usize, what: &str) -> Result<String, String> {
        self.get(i).as_str().map(str::to_owned).ok_or_else(|| format!("{what} must be a string"))
    }

    pub(crate) fn opt_str(&self, i: usize) -> Option<String> {
        self.get(i).as_str().map(str::to_owned)
    }

    pub(crate) fn num(&self, i: usize, what: &str) -> Result<f64, String> {
        match self.get(i) {
            Data::Num(n) if n.is_finite() => Ok(*n),
            _ => Err(format!("{what} must be a finite number")),
        }
    }

    pub(crate) fn opt_num(&self, i: usize) -> Option<f64> {
        match self.get(i) {
            Data::Num(n) if n.is_finite() => Some(*n),
            _ => None,
        }
    }

    pub(crate) fn uint(&self, i: usize, what: &str) -> Result<u64, String> {
        let n = self.num(i, what)?;
        if n >= 0.0 && n.fract() == 0.0 && n <= MAX_SAFE {
            Ok(n as u64)
        } else {
            Err(format!("{what} must be a non-negative integer"))
        }
    }

    pub(crate) fn opt_uint(&self, i: usize, what: &str) -> Result<Option<u64>, String> {
        match self.get(i) {
            Data::Nil => Ok(None),
            _ => self.uint(i, what).map(Some),
        }
    }

    pub(crate) fn flag(&self, i: usize) -> bool {
        matches!(self.get(i), Data::Bool(true))
    }

    pub(crate) fn id(&self, i: usize) -> Result<u32, String> {
        self.uint(i, "handle").and_then(|n| u32::try_from(n).map_err(|_| "handle out of range".into()))
    }

    /// Bytes, or a string as UTF-8.
    pub(crate) fn bytes(&self, i: usize, what: &str) -> Result<Arc<[u8]>, String> {
        match self.get(i) {
            Data::Bytes(b) => Ok(b.clone()),
            Data::Str(s) => Ok(Arc::from(s.as_bytes())),
            _ => Err(format!("{what} must be a Uint8Array or a string")),
        }
    }

    pub(crate) fn strings(&self, i: usize, what: &str) -> Result<Vec<String>, String> {
        strings(self.get(i), what)
    }

    pub(crate) fn pairs(&self, i: usize, what: &str) -> Result<Vec<(String, String)>, String> {
        pairs(self.get(i), what)
    }
}

pub(crate) const MAX_SAFE: f64 = 9_007_199_254_740_991.0;

pub(crate) fn strings(data: &Data, what: &str) -> Result<Vec<String>, String> {
    match data {
        Data::Nil => Ok(Vec::new()),
        Data::List(items) => items
            .iter()
            .map(|d| d.as_str().map(str::to_owned).ok_or_else(|| format!("{what} must contain only strings")))
            .collect(),
        _ => Err(format!("{what} must be an array of strings")),
    }
}

/// `[[name, value], ...]`.
pub(crate) fn pairs(data: &Data, what: &str) -> Result<Vec<(String, String)>, String> {
    let Data::List(items) = data else {
        return match data {
            Data::Nil => Ok(Vec::new()),
            _ => Err(format!("{what} must be an array of [name, value] pairs")),
        };
    };
    items
        .iter()
        .map(|item| match item {
            Data::List(kv) if kv.len() == 2 => match (kv[0].as_str(), kv[1].as_str()) {
                (Some(k), Some(v)) => Ok((k.to_owned(), v.to_owned())),
                _ => Err(format!("{what} must contain string pairs")),
            },
            _ => Err(format!("{what} must contain [name, value] pairs")),
        })
        .collect()
}

pub(crate) fn pairs_data(pairs: impl IntoIterator<Item = (String, String)>) -> Data {
    Data::List(pairs.into_iter().map(|(k, v)| Data::List(vec![Data::Str(k.into()), Data::Str(v.into())])).collect())
}

/// The `SystemError` tag JS maps an I/O error to.
pub(crate) fn error_tag(e: &io::Error) -> &'static str {
    use io::ErrorKind as K;
    #[cfg(unix)]
    if e.raw_os_error() == Some(libc::ELOOP) {
        return "BadResource";
    }
    match e.kind() {
        K::NotFound => "NotFound",
        K::PermissionDenied => "PermissionDenied",
        K::AlreadyExists => "AlreadyExists",
        K::IsADirectory | K::NotADirectory => "BadResource",
        K::ResourceBusy => "Busy",
        K::DirectoryNotEmpty => "DirectoryNotEmpty",
        K::InvalidData => "InvalidData",
        K::TimedOut => "TimedOut",
        K::UnexpectedEof => "UnexpectedEof",
        K::WouldBlock => "WouldBlock",
        K::WriteZero => "WriteZero",
        K::InvalidInput => "BadArgument",
        _ => "Unknown",
    }
}

/// Errors cross as `"<Tag>: <message>"`; see `internal/native.ts`.
pub(crate) fn io_error(e: &io::Error) -> String {
    format!("{}: {e}", error_tag(e))
}

pub(crate) fn bad_argument(message: impl std::fmt::Display) -> String {
    format!("BadArgument: {message}")
}

/// Handles owned by the JS thread.
pub(crate) struct Table<T> {
    next: Cell<u32>,
    items: RefCell<HashMap<u32, T>>,
}

impl<T> Default for Table<T> {
    fn default() -> Self {
        Self { next: Cell::new(0), items: RefCell::new(HashMap::new()) }
    }
}

impl<T> Table<T> {
    pub(crate) fn insert(&self, item: T) -> u32 {
        let id = self.next.get().wrapping_add(1).max(1);
        self.next.set(id);
        self.items.borrow_mut().insert(id, item);
        id
    }

    pub(crate) fn with<R>(&self, id: u32, f: impl FnOnce(&mut T) -> R) -> Result<R, String> {
        let mut items = self.items.borrow_mut();
        let item = items.get_mut(&id).ok_or_else(|| bad_argument(format!("handle {id} is closed")))?;
        Ok(f(item))
    }

    pub(crate) fn remove(&self, id: u32) -> Option<T> {
        self.items.borrow_mut().remove(&id)
    }
}

/// A native that runs on the JS thread and throws `Error(message)` on failure.
pub(crate) fn sync_fn<'js>(
    ctx: &Ctx<'js>,
    f: impl Fn(Args) -> Result<Data, String> + 'static,
) -> rquickjs::Result<Function<'js>> {
    Function::new(
        ctx.clone(),
        host_fn(move |ctx, args| {
            let args = Args(args.0.iter().map(Data::from_js).collect());
            match f(args) {
                Ok(v) => (&v).into_js(&ctx),
                Err(e) => Err(Exception::throw_message(&ctx, &e)),
            }
        }),
    )
}

pub(crate) fn pool_fn<'js, J>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    start: impl Fn(Args) -> Result<J, String> + 'static,
) -> rquickjs::Result<Function<'js>>
where
    J: FnOnce() -> Result<Data, String> + Send + 'static,
{
    handle.blocking(ctx, move |args| start(Args(args)))
}

/// A native that validates its arguments, then hands a completer to `start`.
/// Argument errors throw a `TypeError` before any promise exists.
pub(crate) fn promise_fn<'js, K>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    start: impl Fn(Args) -> Result<K, String> + 'static,
) -> rquickjs::Result<Function<'js>>
where
    K: FnOnce(Completer),
{
    let handle = handle.clone();
    Function::new(
        ctx.clone(),
        host_fn(move |ctx, args| {
            let args = Args(args.0.iter().map(Data::from_js).collect());
            let then = start(args).map_err(|e| Exception::throw_type(&ctx, &e))?;
            let (promise, done) = handle.promise(&ctx)?;
            then(done);
            Ok(promise.into_value())
        }),
    )
}

/// Spawns a named thread for one long-lived resource, so it never holds a pool worker.
pub(crate) fn spawn_thread(name: &str, f: impl FnOnce() + Send + 'static) -> Result<(), String> {
    std::thread::Builder::new().name(format!("rune-platform-{name}")).spawn(f).map(drop).map_err(|e| io_error(&e))
}

#[cfg(test)]
mod tests;
