//! Native backend: QuickJS runs the app bundle and reaches the bridge through `globalThis.__rune`.

use std::rc::Rc;
use std::time::Duration;

use rune::Waker;
use rune_effect_js::rquickjs::function::Opt;
use rune_effect_js::rquickjs::{Ctx, Function, IntoJs, Object, Persistent, Value};
use rune_effect_js::{AsyncHandle, Data, Engine, EngineError, EngineOptions, host_fn};

use crate::Options;
use crate::bridge::Bridge;
use crate::requests::Request;
use crate::tree::NodeId;

pub(crate) use rune_effect_js::Completer;

pub(crate) type Callback = Persistent<Function<'static>>;

pub(crate) type Error = EngineError;

/// Errors after which the engine can't be trusted to run the app.
pub(crate) fn fatal(e: &Error) -> bool {
    matches!(e, EngineError::Timeout | EngineError::Memory)
}

pub(crate) fn warn(m: &str) {
    eprintln!("[rune-effect warn] {m}");
}

pub(crate) fn error(m: &str) {
    eprintln!("[rune-effect error] {m}");
}

pub(crate) struct Js {
    engine: Engine,
}

impl Js {
    /// Starts the engine, installs the transport and the app's natives, and runs the bundle.
    pub(crate) fn start(bundle: &str, options: &Options) -> (Self, Rc<Bridge>, Option<String>) {
        let engine = Engine::new(EngineOptions {
            clock: options.clock,
            locale: options.locale.clone(),
            languages: options.languages.clone(),
            time_zone: options.time_zone.clone(),
            entry_budget: options.entry_budget,
            gc: options.gc,
            ..Default::default()
        })
        .expect("the JavaScript engine starts");
        let bridge = Rc::new(Bridge::default());
        let handle = engine.async_handle();
        let mut error = engine
            .with(|ctx| {
                install(&ctx, &bridge, &handle)?;
                options.natives.iter().try_for_each(|install| install(&ctx, &handle))
            })
            .map_err(|e| e.to_string())
            .err();
        if error.is_none() {
            let loaded = match options.bytecode {
                [] => engine.eval_module("app.js", bundle),
                bytes => match engine.eval_module_bytecode(bytes) {
                    Err(EngineError::Engine(why)) => {
                        warn(&format!("{why}; loading the source"));
                        engine.eval_module("app.js", bundle)
                    }
                    other => other,
                },
            };
            error = loaded.err().map(|e| e.to_string());
        }
        (Self { engine }, bridge, error)
    }

    pub(crate) fn engine(&self) -> &Engine {
        &self.engine
    }

    pub(crate) fn set_waker(&self, waker: Waker) {
        self.engine.set_waker(waker);
    }

    pub(crate) fn dispatch(&self, f: Callback, id: NodeId, event: &str, payload: &Data) -> Result<u32, Error> {
        self.engine.enter(|ctx| {
            let payload = payload.into_js(ctx)?;
            f.restore(ctx)?.call::<_, u32>((id, event, payload))
        })
    }

    pub(crate) fn emit(&self, f: Callback, event: &str, payload: &Data) -> Result<u32, Error> {
        self.engine.enter(|ctx| {
            let payload = payload.into_js(ctx)?;
            f.restore(ctx)?.call::<_, u32>((event, payload))
        })
    }

    /// Moves the engine clock to `now` (seconds) and runs due timers and settled host work.
    pub(crate) fn advance(&self, now: f64) -> Result<(), Error> {
        self.engine.set_now(now * 1000.0);
        self.engine.run_due().map(drop)
    }

    /// How long until the next timer, or the engine's idle collection, is due.
    pub(crate) fn next_wake(&self) -> Option<Duration> {
        let due = [self.engine.next_deadline(), self.engine.gc_deadline()].into_iter().flatten().reduce(f64::min)?;
        Some(Duration::from_secs_f64(((due - self.engine.now()) / 1000.0).max(0.0)))
    }

    pub(crate) fn collect(&self) {
        self.engine.run_gc();
    }

    pub(crate) fn input_begin(&self, _id: NodeId) {}

    /// Whether the model already answered the `input` event that `input_begin` started: the
    /// engine drains its jobs before a dispatch returns.
    pub(crate) fn input_end(&self, _id: NodeId) -> bool {
        true
    }

    /// Whether an `input` event on `id` still waits for the model (see `input_end`).
    pub(crate) fn answering(&self, _id: NodeId) -> bool {
        false
    }

    /// Inputs whose last `input` event the model answered since the last call.
    pub(crate) fn answered_inputs(&self) -> Vec<NodeId> {
        Vec::new()
    }
}

fn install(ctx: &Ctx<'_>, bridge: &Rc<Bridge>, handle: &AsyncHandle) -> rune_effect_js::rquickjs::Result<()> {
    let rune = Object::new(ctx.clone())?;
    macro_rules! native {
        ($name:literal, |$b:ident $(, $arg:ident : $ty:ty)*| $body:expr) => {{
            let $b = bridge.clone();
            rune.set($name, Function::new(ctx.clone(), move |$($arg: $ty),*| { let $b = &$b; $body })?)?;
        }};
    }
    native!("create", |b, id: f64, tag: u32| b.create(id, tag));
    native!("createText", |b, id: f64, text: String| b.create_text(id, text));
    native!("setText", |b, id: f64, text: String| b.set_text(id, text));
    native!("prop", |b, id: f64, prop: u32, value: Value<'_>| b.prop(id, prop, Data::from_js(&value)));
    native!("live", |b, id: f64, prop: u32, value: Value<'_>| b.live(id, prop, Data::from_js(&value)));
    native!("propNamed", |b, id: f64, name: String, value: Value<'_>| b.prop_named(id, name, Data::from_js(&value)));
    native!("events", |b, id: f64, low: f64, high: Opt<f64>| b.events(id, low, high.0.unwrap_or(0.0)));
    native!("insert", |b, parent: f64, id: f64, before: f64| b.insert(parent, id, before));
    native!("remove", |b, id: f64| b.remove(id));
    native!("commit", |b| b.commit());
    native!("quit", |b| b.request(Request::Quit));
    native!("title", |b, title: String| b.request(Request::Title(title)));
    native!("focus", |b, id: f64| b.focus(id));
    native!("blur", |b| b.request(Request::Blur));
    native!("scrollIntoView", |b, id: f64| b.scroll_into_view(id));
    native!("copy", |b, text: String| b.request(Request::Copy(text)));
    native!("scrollTo", |b, id: f64, x: f64, y: f64, smooth: bool| b.scroll_to(id, x, y, smooth));
    native!("scrollToItem", |b, id: f64, index: f64, align: String, smooth: bool, offset: Opt<f64>| {
        b.scroll_to_item(id, index, &align, smooth, offset.0)
    });
    native!("openUrl", |b, url: String| b.request(Request::OpenUrl(url)));
    native!("announce", |b, text: String, assertive: bool| b.request(Request::Announce(text, assertive)));
    native!("act", |b, id: f64, action: String, arg: Value<'_>| b.act(id, action, Data::from_js(&arg)));
    {
        let (b, h) = (bridge.clone(), handle.clone());
        rune.set(
            "measure",
            Function::new(
                ctx.clone(),
                host_fn(move |ctx, args| {
                    let (promise, done) = h.promise(&ctx)?;
                    b.measure(args.0.first().and_then(|v| v.as_number()).unwrap_or(f64::NAN), done);
                    Ok(promise.into_value())
                }),
            )?,
        )?;
    }
    {
        let (b, h) = (bridge.clone(), handle.clone());
        rune.set(
            "content",
            Function::new(
                ctx.clone(),
                host_fn(move |ctx, args| {
                    let (promise, done) = h.promise(&ctx)?;
                    let op = args.0.first().and_then(|v| v.as_string()).and_then(|s| s.to_string().ok()).unwrap_or_default();
                    let id = args.0.get(1).and_then(|v| v.as_number()).unwrap_or(-1.0);
                    let data = args.0.get(2).map(Data::from_js).unwrap_or_default();
                    b.content(op, id, data, done);
                    Ok(promise.into_value())
                }),
            )?,
        )?;
    }
    {
        let (b, h) = (bridge.clone(), handle.clone());
        rune.set(
            "paste",
            Function::new(
                ctx.clone(),
                host_fn(move |ctx, _| {
                    let (promise, done) = h.promise(&ctx)?;
                    b.request(Request::Paste(done));
                    Ok(promise.into_value())
                }),
            )?,
        )?;
    }
    {
        let (b, h) = (bridge.clone(), handle.clone());
        rune.set(
            "call",
            Function::new(
                ctx.clone(),
                host_fn(move |ctx, args| {
                    let (promise, done) = h.promise(&ctx)?;
                    let op = args.0.first().and_then(|v| v.as_number()).unwrap_or(f64::NAN);
                    let data = args.0.get(1).map(Data::from_js).unwrap_or_default();
                    b.call(if op >= 0.0 && op.fract() == 0.0 { op as u32 } else { u32::MAX }, data, done);
                    Ok(promise.into_value())
                }),
            )?,
        )?;
    }
    {
        let b = bridge.clone();
        rune.set(
            "listen",
            Function::new(ctx.clone(), move |f: Persistent<Function<'static>>| {
                *b.global.borrow_mut() = Some(f);
            })?,
        )?;
    }
    {
        let b = bridge.clone();
        rune.set(
            "register",
            Function::new(ctx.clone(), move |f: Persistent<Function<'static>>| {
                *b.dispatch.borrow_mut() = Some(f);
            })?,
        )?;
    }
    ctx.globals().set("__rune", rune)
}
