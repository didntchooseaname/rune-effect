mod convert;
mod error;
#[cfg(feature = "intl")]
mod intl;
mod natives;
mod pending;
mod timers;

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::{Duration, Instant};

pub use error::EngineError;
pub use pending::{AsyncHandle, Completer, Stopper, Waker, host_fn, spawn_blocking};
pub use rquickjs;
use rquickjs::{Context, Ctx, Function, Module, Persistent, Runtime};

use self::pending::Pending;
use self::timers::Timers;

const PRELUDE: &str = include_str!("prelude.js");
const MAGIC: &[u8; 4] = b"RQBC";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Level {
    Debug,
    Log,
    Warn,
    Error,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClockMode {
    Wall,
    Manual,
}

pub type LogSink = Box<dyn FnMut(Level, &str)>;

pub struct EngineOptions {
    pub clock: ClockMode,
    pub entry_budget: Duration,
    pub module_budget: Duration,
    pub memory_limit: usize,
    pub max_stack: usize,
    /// BCP 47 tag `Intl` and `navigator.language` default to.
    pub locale: String,
    /// `navigator.languages`, most preferred first; `[locale]` when empty.
    pub languages: Vec<String>,
    /// IANA zone or `±HH:MM` offset `Intl` defaults to; `None` reads `TZ`, then `/etc/localtime`.
    pub time_zone: Option<String>,
    pub log: Option<LogSink>,
}

impl Default for EngineOptions {
    fn default() -> Self {
        Self {
            clock: ClockMode::Wall,
            entry_budget: Duration::from_millis(250),
            module_budget: Duration::from_secs(20),
            memory_limit: 256 << 20,
            max_stack: 1 << 20,
            locale: "en-US".into(),
            languages: Vec::new(),
            time_zone: None,
            log: None,
        }
    }
}

struct Clock {
    mode: ClockMode,
    base_ms: f64,
    set_at: Instant,
}

impl Clock {
    fn now(&self) -> f64 {
        match self.mode {
            ClockMode::Manual => self.base_ms,
            ClockMode::Wall => self.base_ms + self.set_at.elapsed().as_secs_f64() * 1000.0,
        }
    }
}

pub(crate) struct Shared {
    clock: RefCell<Clock>,
    timers: RefCell<Timers>,
    log: RefCell<LogSink>,
    deadline: Cell<Option<Instant>>,
    interrupted: Cell<bool>,
    errors: RefCell<Vec<String>>,
    locale: String,
    languages: Vec<String>,
}

impl Shared {
    pub(crate) fn now(&self) -> f64 {
        self.clock.borrow().now()
    }

    pub(crate) fn log(&self, level: Level, line: &str) {
        if level >= Level::Error {
            self.errors.borrow_mut().push(line.to_owned());
        }
        (self.log.borrow_mut())(level, line);
    }
}

pub struct Engine {
    // Drop order: handles and context before the runtime.
    fire: Persistent<Function<'static>>,
    ctx: Context,
    rt: Runtime,
    shared: Rc<Shared>,
    pending: Rc<Pending>,
    entry_budget: Duration,
    module_budget: Duration,
}

impl Engine {
    pub fn new(options: EngineOptions) -> Result<Self, EngineError> {
        let rt = Runtime::new()?;
        rt.set_memory_limit(options.memory_limit);
        rt.set_max_stack_size(options.max_stack);
        let shared = Rc::new(Shared {
            clock: RefCell::new(Clock { mode: options.clock, base_ms: 0.0, set_at: Instant::now() }),
            timers: RefCell::new(Timers::default()),
            log: RefCell::new(options.log.unwrap_or_else(|| Box::new(default_log))),
            deadline: Cell::new(None),
            interrupted: Cell::new(false),
            errors: RefCell::new(Vec::new()),
            languages: if options.languages.is_empty() { vec![options.locale.clone()] } else { options.languages },
            locale: options.locale,
        });
        let pending = Rc::new(Pending::default());
        {
            let shared = shared.clone();
            let inbox = pending.inbox.clone();
            rt.set_interrupt_handler(Some(Box::new(move || {
                let over = shared.deadline.get().is_some_and(|d| Instant::now() >= d);
                if over {
                    shared.interrupted.set(true);
                }
                over || inbox.is_stopped()
            })));
        }
        {
            let shared = shared.clone();
            rt.set_host_promise_rejection_tracker(Some(Box::new(move |ctx, _promise, reason, handled| {
                if !handled {
                    let text = error::describe(&ctx, reason);
                    shared.log(Level::Error, &format!("Unhandled promise rejection: {text}"));
                }
            })));
        }
        let ctx = Context::full(&rt)?;
        let fire = ctx.with(|ctx| -> Result<_, EngineError> {
            let rq = natives::install(&ctx, &shared).map_err(|e| EngineError::from_js(&ctx, e))?;
            #[cfg(feature = "intl")]
            {
                let state = std::rc::Rc::new(intl::State::new(&shared.locale, options.time_zone.as_deref()));
                intl::install(&ctx, &rq, state).map_err(|e| EngineError::from_js(&ctx, e))?;
                ctx.eval::<(), _>(intl::SCRIPT).map_err(|e| EngineError::from_js(&ctx, e))?;
            }
            #[cfg(not(feature = "intl"))]
            let _ = (rq, options.time_zone);
            ctx.eval::<(), _>(PRELUDE).map_err(|e| EngineError::from_js(&ctx, e))?;
            let fire: Function = ctx.globals().get("__rq_fire").map_err(|e| EngineError::from_js(&ctx, e))?;
            Ok(Persistent::save(&ctx, fire))
        })?;
        Ok(Self {
            fire,
            ctx,
            rt,
            shared,
            pending,
            entry_budget: options.entry_budget,
            module_budget: options.module_budget,
        })
    }

    pub fn now(&self) -> f64 {
        self.shared.now()
    }

    pub fn set_now(&self, ms: f64) {
        let mut clock = self.shared.clock.borrow_mut();
        let now = clock.now();
        clock.base_ms = ms.max(now);
        clock.set_at = Instant::now();
    }

    pub fn enter<R>(&self, f: impl for<'js> FnOnce(&Ctx<'js>) -> rquickjs::Result<R>) -> Result<R, EngineError> {
        self.enter_with(self.entry_budget, f)
    }

    fn enter_with<R>(
        &self,
        budget: Duration,
        f: impl for<'js> FnOnce(&Ctx<'js>) -> rquickjs::Result<R>,
    ) -> Result<R, EngineError> {
        if self.pending.inbox.is_stopped() {
            return Err(EngineError::Stopped);
        }
        let outer = self.shared.deadline.get().is_none();
        if outer {
            self.shared.interrupted.set(false);
            self.shared.deadline.set(Some(Instant::now() + budget));
        }
        let result = self.ctx.with(|ctx| {
            let out = f(&ctx).map_err(|e| self.error(&ctx, e));
            self.drain_in(&ctx);
            out
        });
        if outer {
            self.shared.deadline.set(None);
        }
        result
    }

    fn error(&self, ctx: &Ctx<'_>, e: rquickjs::Error) -> EngineError {
        if self.pending.inbox.is_stopped() {
            let _ = ctx.catch();
            EngineError::Stopped
        } else if self.shared.interrupted.get() {
            let _ = ctx.catch();
            EngineError::Timeout
        } else {
            EngineError::from_js(ctx, e)
        }
    }

    fn drain_in(&self, ctx: &Ctx<'_>) {
        for _ in 0..10_000 {
            match ctx.drain_jobs() {
                Ok(()) => return,
                Err(job) => {
                    if self.pending.inbox.is_stopped() {
                        return;
                    }
                    if self.shared.interrupted.get() {
                        self.shared.log(Level::Error, "script interrupted: entry budget exceeded");
                        return;
                    }
                    let text = job.into_value(ctx).map(|v| error::describe(ctx, v)).unwrap_or_else(|e| e.to_string());
                    self.shared.log(Level::Error, &format!("Uncaught (in job): {text}"));
                }
            }
        }
    }

    pub fn drain(&self) {
        self.ctx.with(|ctx| self.drain_in(&ctx));
    }

    pub fn eval_script(&self, source: &str) -> Result<(), EngineError> {
        let source = source.to_owned();
        self.enter_with(self.module_budget, move |ctx| ctx.eval::<(), _>(source))
    }

    pub fn eval_module(&self, name: &str, source: &str) -> Result<(), EngineError> {
        let (name, source) = (name.to_owned(), source.to_owned());
        let promise = self.enter_with(self.module_budget, move |ctx| {
            let promise = Module::evaluate(ctx.clone(), name, source)?;
            Ok(Persistent::save(ctx, promise))
        })?;
        self.ctx.with(|ctx| {
            let promise = promise.restore(&ctx).map_err(|e| EngineError::from_js(&ctx, e))?;
            match promise.result::<rquickjs::Value>() {
                Some(Err(e)) => Err(EngineError::from_js(&ctx, e)),
                _ => Ok(()),
            }
        })
    }

    pub fn compile_module(&self, name: &str, source: &str) -> Result<Vec<u8>, EngineError> {
        self.compile_module_with(name, source, false)
    }

    /// `strip` drops the source text (`Function.prototype.toString` returns no body).
    pub fn compile_module_with(&self, name: &str, source: &str, strip: bool) -> Result<Vec<u8>, EngineError> {
        let body = self.write_module(name, source, strip)?;
        let mut out = Vec::with_capacity(body.len() + 12);
        out.extend_from_slice(MAGIC);
        out.extend_from_slice(&self.fingerprint()?.to_le_bytes());
        out.extend_from_slice(&body);
        Ok(out)
    }

    fn write_module(&self, name: &str, source: &str, strip: bool) -> Result<Vec<u8>, EngineError> {
        self.ctx.with(|ctx| {
            let module = Module::declare(ctx.clone(), name, source).map_err(|e| EngineError::from_js(&ctx, e))?;
            let options = rquickjs::WriteOptions { strip_source: strip, ..Default::default() };
            module.write(options).map_err(|e| EngineError::from_js(&ctx, e))
        })
    }

    /// Identifies this build's bytecode format, so stale bytecode is refused instead of loaded.
    fn fingerprint(&self) -> Result<u64, EngineError> {
        static FINGERPRINT: std::sync::OnceLock<u64> = std::sync::OnceLock::new();
        if let Some(f) = FINGERPRINT.get() {
            return Ok(*f);
        }
        let probe = self.write_module("fingerprint", "export const a = [1, 'b', { c: 2n }];", false)?;
        let mut hash = 0xcbf29ce484222325u64;
        for b in probe.iter().chain(&(usize::BITS as u8).to_le_bytes()) {
            hash = (hash ^ u64::from(*b)).wrapping_mul(0x100000001b3);
        }
        Ok(*FINGERPRINT.get_or_init(|| hash))
    }

    /// Evaluates a module compiled by [`Engine::compile_module`] in a build of the same engine.
    pub fn eval_module_bytecode(&self, bytes: &[u8]) -> Result<(), EngineError> {
        let fingerprint = self.fingerprint()?;
        let body = match bytes.strip_prefix(MAGIC.as_slice()) {
            Some(rest) if rest.len() >= 8 && rest[..8] == fingerprint.to_le_bytes() => &rest[8..],
            _ => return Err(EngineError::Engine("bytecode from another engine build".into())),
        };
        let body = body.to_vec();
        let promise = self.enter_with(self.module_budget, move |ctx| {
            // SAFETY: the header shows these bytes were written by this engine build.
            let module = unsafe { Module::load(ctx.clone(), &body)? };
            let (_, promise) = module.eval()?;
            Ok(Persistent::save(ctx, promise))
        })?;
        self.ctx.with(|ctx| {
            let promise = promise.restore(&ctx).map_err(|e| EngineError::from_js(&ctx, e))?;
            match promise.result::<rquickjs::Value>() {
                Some(Err(e)) => Err(EngineError::from_js(&ctx, e)),
                _ => Ok(()),
            }
        })
    }

    pub fn run_due(&self) -> Result<usize, EngineError> {
        let settled = self.run_completions()?;
        let now = self.now();
        let mut due = Vec::new();
        {
            let mut timers = self.shared.timers.borrow_mut();
            while let Some(id) = timers.pop_due(now) {
                due.push(id);
            }
        }
        for &id in &due {
            self.enter(|ctx| {
                let fire = self.fire.clone().restore(ctx)?;
                fire.call::<_, ()>((id,))
            })
            .or_else(|e| match e {
                EngineError::Timeout => Err(e),
                other => {
                    self.shared.log(Level::Error, &format!("Uncaught (in timer): {other}"));
                    Ok(())
                }
            })?;
        }
        Ok(due.len() + settled)
    }

    /// Settles promises whose host work finished, then drains microtasks.
    pub fn run_completions(&self) -> Result<usize, EngineError> {
        let done = self.pending.take();
        if done.is_empty() {
            return Ok(0);
        }
        let n = done.len();
        self.enter(|ctx| self.pending.settle_in(ctx, done))?;
        Ok(n)
    }

    pub fn async_handle(&self) -> AsyncHandle {
        AsyncHandle(self.pending.clone())
    }

    /// Called from any thread when host work finishes, so the host polls again.
    pub fn set_waker(&self, waker: Waker) {
        self.pending.set_waker(waker);
    }

    /// Promises waiting on host work.
    pub fn pending_async(&self) -> usize {
        self.pending.len()
    }

    /// Blocks until some host work finished, `timeout` passed or a [`Stopper`] stopped the engine.
    pub fn wait_async(&self, timeout: Duration) -> bool {
        self.pending.wait(timeout)
    }

    /// Stops this engine from another thread (a worker's `terminate`).
    pub fn stopper(&self) -> Stopper {
        Stopper(self.pending.inbox.clone())
    }

    pub fn is_stopped(&self) -> bool {
        self.pending.inbox.is_stopped()
    }

    pub fn next_deadline(&self) -> Option<f64> {
        self.shared.timers.borrow_mut().next_deadline()
    }

    pub fn pending_timers(&self) -> usize {
        self.shared.timers.borrow().len()
    }

    pub fn run_until_idle(&self, limit_ms: f64) -> Result<usize, EngineError> {
        let mut fired = 0;
        self.drain();
        loop {
            fired += self.run_completions()?;
            match self.next_deadline() {
                Some(due) if due <= limit_ms => {
                    self.set_now(due);
                    fired += self.run_due()?;
                }
                _ if self.pending_async() > 0 && self.wait_async(Duration::from_secs(30)) => {}
                _ => return Ok(fired),
            }
        }
    }

    pub fn take_errors(&self) -> Vec<String> {
        std::mem::take(&mut self.shared.errors.borrow_mut())
    }

    pub fn memory_used(&self) -> i64 {
        self.rt.memory_usage().malloc_size
    }

    pub fn run_gc(&self) {
        self.rt.run_gc();
    }

    pub fn with<R>(&self, f: impl for<'js> FnOnce(Ctx<'js>) -> R) -> R {
        self.ctx.with(f)
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.pending.clear();
    }
}

fn default_log(level: Level, line: &str) {
    let tag = match level {
        Level::Debug => "debug",
        Level::Log => "log",
        Level::Warn => "warn",
        Level::Error => "error",
    };
    eprintln!("[js {tag}] {line}");
}

#[cfg(test)]
mod tests;
