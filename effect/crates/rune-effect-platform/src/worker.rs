use std::collections::HashMap;
use std::rc::Rc;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{
    AsyncHandle, ClockMode, Completer, Data, Engine, EngineError, EngineOptions, Level, LogSink, Stopper,
};

use crate::mailbox::Mailbox;
use crate::{Args, Table, bad_argument, io_error, promise_fn, sync_fn};

// Workers run long computations, so only `terminate` stops a script.
const ENTRY_BUDGET: Duration = Duration::from_secs(24 * 60 * 60);
const IDLE_WAIT: Duration = Duration::from_secs(60 * 60);
const STACK_SIZE: usize = 8 << 20;

#[derive(Clone)]
struct Bundle {
    source: Arc<str>,
    bytecode: Arc<[u8]>,
}

fn bundles() -> &'static Mutex<HashMap<String, Bundle>> {
    static BUNDLES: OnceLock<Mutex<HashMap<String, Bundle>>> = OnceLock::new();
    BUNDLES.get_or_init(Default::default)
}

/// Registers a worker entry that `RuneWorker.spawn(name)` runs: a bundle from
/// `rune_effect_build::bundle`, with its bytecode (empty to load the source).
pub fn register_worker(name: impl Into<String>, source: impl Into<Arc<str>>, bytecode: impl Into<Arc<[u8]>>) {
    let bundle = Bundle { source: source.into(), bytecode: bytecode.into() };
    bundles().lock().unwrap().insert(name.into(), bundle);
}

/// Registers the worker `rune_effect_build::bundle("app/worker.ts", "worker.js")` built into
/// `OUT_DIR`: `rune_effect_platform::bundled_worker!("worker", "worker.js")`.
#[macro_export]
macro_rules! bundled_worker {
    ($name:expr, $file:literal) => {
        $crate::register_worker(
            $name,
            include_str!(concat!(env!("OUT_DIR"), "/", $file)),
            &include_bytes!(concat!(env!("OUT_DIR"), "/", $file, ".bc"))[..],
        )
    };
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Source {
    Named(String),
    Path(String),
    Code(String),
}

/// `{ name } | { path } | { source }`
pub(crate) fn parse_source(d: &Data) -> Result<Source, String> {
    let field = |k: &str| d.get(k).and_then(Data::as_str).map(str::to_owned);
    if let Some(name) = field("name") {
        Ok(Source::Named(name))
    } else if let Some(path) = field("path") {
        Ok(Source::Path(path))
    } else if let Some(code) = field("source") {
        Ok(Source::Code(code))
    } else {
        Err(bad_argument("a worker needs a registered name, a path or a source"))
    }
}

fn load(engine: &Engine, source: &Source) -> Result<(), String> {
    let (code, bytecode): (Arc<str>, Arc<[u8]>) = match source {
        Source::Named(name) => {
            let bundle = bundles().lock().unwrap().get(name).cloned();
            let bundle = bundle.ok_or_else(|| format!("NotFound: no worker bundle is registered as {name:?}"))?;
            (bundle.source, bundle.bytecode)
        }
        Source::Path(path) => (std::fs::read_to_string(path).map_err(|e| io_error(&e))?.into(), Arc::from(&[][..])),
        Source::Code(code) => (code.as_str().into(), Arc::from(&[][..])),
    };
    let loaded = match &bytecode[..] {
        [] => engine.eval_module("worker.js", &code),
        bytes => match engine.eval_module_bytecode(bytes) {
            Err(EngineError::Engine(_)) => engine.eval_module("worker.js", &code),
            other => other,
        },
    };
    loaded.map_err(|e| e.to_string())
}

/// What `terminate` reaches: the worker's engine once its thread built it.
#[derive(Default)]
struct Control {
    stopper: Option<Stopper>,
    terminated: bool,
}

impl Control {
    fn terminate(&mut self) {
        self.terminated = true;
        if let Some(s) = &self.stopper {
            s.stop();
        }
    }
}

fn message(data: Data, buffers: Data) -> Data {
    Data::map([("data", data), ("buffers", buffers)])
}

fn event(kind: &'static str, fields: impl IntoIterator<Item = (&'static str, Data)>) -> Result<Data, String> {
    let mut all = vec![("type", Data::str(kind))];
    all.extend(fields);
    Ok(Data::map(all))
}

/// `(data: string, buffers: Uint8Array[])` from `args` at `i`.
fn payload(a: &Args, i: usize) -> Result<(Data, Data), String> {
    let data = Data::Str(a.str(i, "data")?.into());
    let buffers = match a.get(i + 1) {
        Data::Nil => Data::List(Vec::new()),
        Data::List(items) if items.iter().all(|b| matches!(b, Data::Bytes(_))) => Data::List(items.clone()),
        _ => return Err(bad_argument("buffers must be an array of Uint8Arrays")),
    };
    Ok((data, buffers))
}

/// The worker's side: `globalThis.__rune_worker`.
fn install_self<'js>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    name: &str,
    inbox: Arc<Mailbox>,
    events: Arc<Mailbox>,
) -> rquickjs::Result<()> {
    let o = Object::new(ctx.clone())?;
    o.set("name", name)?;
    o.set(
        "post",
        sync_fn(ctx, move |a| {
            let (data, buffers) = payload(&a, 0)?;
            events.push(event("message", [("data", data), ("buffers", buffers)]));
            Ok(Data::Nil)
        })?,
    )?;
    let i = inbox.clone();
    o.set(
        "next",
        promise_fn(ctx, handle, move |_| {
            let i = i.clone();
            Ok(move |done: Completer| i.pull(done))
        })?,
    )?;
    o.set(
        "close",
        sync_fn(ctx, move |_| {
            inbox.close();
            Ok(Data::Nil)
        })?,
    )?;
    ctx.globals().set("__rune_worker", o)
}

fn log_sink(name: String) -> LogSink {
    Box::new(move |level, line| {
        let tag = match level {
            Level::Debug => "debug",
            Level::Log => "log",
            Level::Warn => "warn",
            Level::Error => "error",
        };
        eprintln!("[js {tag} worker {name}] {line}");
    })
}

/// Runs timers and settled host work until nothing is left that could wake the worker.
fn drive(engine: &Engine) -> Result<(), EngineError> {
    loop {
        engine.run_due()?;
        let deadline = engine.next_deadline();
        if engine.pending_async() == 0 && deadline.is_none() {
            return Ok(());
        }
        let wait = deadline.map_or(IDLE_WAIT, |due| Duration::from_secs_f64(((due - engine.now()) / 1e3).max(0.0)));
        if !wait.is_zero() {
            engine.wait_async(wait);
        }
        if engine.is_stopped() {
            return Err(EngineError::Stopped);
        }
    }
}

struct Worker {
    name: String,
    source: Source,
    inbox: Arc<Mailbox>,
    events: Arc<Mailbox>,
    control: Arc<Mutex<Control>>,
}

impl Worker {
    fn run(self) {
        let code = match self.start() {
            Ok(engine) => match drive(&engine) {
                Ok(()) => 0,
                Err(EngineError::Stopped) => 1,
                Err(e) => {
                    self.events.push(event("error", [("message", Data::Str(e.to_string().into()))]));
                    1
                }
            },
            // A terminated worker exits without an error, even when it stopped mid-load.
            Err(_) if self.control.lock().unwrap().terminated => 1,
            Err(message) => {
                self.events.push(event("error", [("message", Data::Str(message.into()))]));
                1
            }
        };
        self.inbox.close();
        self.events.push(event("exit", [("code", Data::Num(f64::from(code)))]));
        self.events.end();
    }

    fn start(&self) -> Result<Engine, String> {
        let options = EngineOptions {
            clock: ClockMode::Wall,
            entry_budget: ENTRY_BUDGET,
            module_budget: ENTRY_BUDGET,
            log: Some(log_sink(self.name.clone())),
            ..Default::default()
        };
        let engine = Engine::new(options).map_err(|e| e.to_string())?;
        {
            let mut control = self.control.lock().unwrap();
            if control.terminated {
                return Err("the worker was terminated before it started".into());
            }
            control.stopper = Some(engine.stopper());
        }
        let handle = engine.async_handle();
        engine
            .with(|ctx| {
                crate::install(&ctx, &handle)?;
                install_self(&ctx, &handle, &self.name, self.inbox.clone(), self.events.clone())
            })
            .map_err(|e| e.to_string())?;
        load(&engine, &self.source)?;
        Ok(engine)
    }
}

/// The parent's handle on one worker.
struct Handle {
    inbox: Arc<Mailbox>,
    events: Arc<Mailbox>,
    control: Arc<Mutex<Control>>,
}

impl Handle {
    fn terminate(&self) {
        self.control.lock().unwrap().terminate();
        self.inbox.close();
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        self.terminate();
        self.events.close();
    }
}

fn spawn(source: Source, name: String) -> Result<Handle, String> {
    let inbox = Mailbox::new(usize::MAX);
    let events = Mailbox::new(usize::MAX);
    let control = Arc::new(Mutex::new(Control::default()));
    let worker =
        Worker { name: name.clone(), source, inbox: inbox.clone(), events: events.clone(), control: control.clone() };
    std::thread::Builder::new()
        .name(format!("rune-worker-{name}"))
        .stack_size(STACK_SIZE)
        .spawn(move || worker.run())
        .map_err(|e| io_error(&e))?;
    Ok(Handle { inbox, events, control })
}

pub(crate) fn install<'js>(ctx: &Ctx<'js>, handle: &AsyncHandle) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let workers: Rc<Table<Handle>> = Rc::default();

    let w = workers.clone();
    // spawn({ name } | { path } | { source }, label) -> id; events arrive through next(id).
    o.set(
        "spawn",
        sync_fn(ctx, move |a| {
            let source = parse_source(a.get(0))?;
            let label = a.opt_str(1).unwrap_or_else(|| match &source {
                Source::Named(n) => n.clone(),
                _ => "worker".into(),
            });
            let id = w.insert(spawn(source, label)?);
            Ok(Data::Num(f64::from(id)))
        })?,
    )?;

    let w = workers.clone();
    // post(id, data, buffers): dropped once the worker has exited, as `postMessage` is.
    o.set(
        "post",
        sync_fn(ctx, move |a| {
            let (data, buffers) = payload(&a, 1)?;
            w.with(a.id(0)?, |h| h.inbox.push(Ok(message(data, buffers))))?;
            Ok(Data::Nil)
        })?,
    )?;

    let w = workers.clone();
    // next(id) -> Promise<{ type: "message", data, buffers } | { type: "error", message } | { type: "exit", code } | undefined>
    o.set(
        "next",
        promise_fn(ctx, handle, move |a| {
            let events = w.with(a.id(0)?, |h| h.events.clone())?;
            Ok(move |done: Completer| events.pull(done))
        })?,
    )?;

    let w = workers.clone();
    o.set(
        "terminate",
        sync_fn(ctx, move |a| {
            let _ = w.with(a.id(0)?, |h| h.terminate());
            Ok(Data::Nil)
        })?,
    )?;

    o.set(
        "drop",
        sync_fn(ctx, move |a| {
            drop(workers.remove(a.id(0)?));
            Ok(Data::Nil)
        })?,
    )?;
    Ok(o)
}

#[cfg(test)]
#[path = "worker_tests.rs"]
mod tests;
