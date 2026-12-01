mod bridge;
mod keys;
pub mod motion;
pub mod protocol;
mod render;
pub mod style;
pub mod tree;

use std::collections::HashMap;
use std::rc::Rc;
use std::time::Duration;

use rune::{AppSpec, Cx, El, TextEdit, Tx, Waker};
pub use rune_effect_js::ClockMode;
use rune_effect_js::rquickjs::{Ctx, IntoJs};
pub use rune_effect_js::AsyncHandle;
use rune_effect_js::{Engine, EngineError, EngineOptions};

use crate::bridge::Bridge;
pub use rune_effect_js::Data;
pub use crate::protocol::{Event, Prop, Tag};
pub use crate::render::key_of;
pub use crate::style::{Env, Palette, default_palette};
use crate::tree::NodeId;

pub trait HostState: 'static {
    fn effect_ui(&self) -> &EffectUi;
    fn effect_ui_mut(&mut self) -> &mut EffectUi;
}

/// Installs host functions into a fresh engine before the app bundle runs.
pub type Natives = Rc<dyn for<'js> Fn(&Ctx<'js>, &AsyncHandle) -> rune_effect_js::rquickjs::Result<()>>;

#[derive(Clone)]
pub struct Options {
    pub palette: Palette,
    pub text: rune::TextStyle,
    pub clock: ClockMode,
    pub locale: String,
    /// IANA zone for `Intl`; `None` uses the host's (mobile hosts should pass theirs).
    pub time_zone: Option<String>,
    pub natives: Vec<Natives>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            palette: default_palette(),
            text: rune::tok::type_::BODY,
            clock: ClockMode::Wall,
            locale: "en-US".into(),
            time_zone: None,
            natives: Vec::new(),
        }
    }
}

pub struct EffectUi {
    pub(crate) bridge: Rc<Bridge>,
    pub(crate) edits: HashMap<NodeId, TextEdit>,
    pub(crate) scratch: TextEdit,
    options: Options,
    error: Option<String>,
    waker: Option<Waker>,
    engine: Engine,
}

impl HostState for EffectUi {
    fn effect_ui(&self) -> &EffectUi {
        self
    }
    fn effect_ui_mut(&mut self) -> &mut EffectUi {
        self
    }
}

impl Drop for EffectUi {
    fn drop(&mut self) {
        // Must drop before the runtime.
        self.bridge.dispatch.borrow_mut().take();
    }
}

impl EffectUi {
    pub fn new(bundle: &str, options: Options) -> Self {
        let engine = Engine::new(EngineOptions {
            clock: options.clock,
            locale: options.locale.clone(),
            time_zone: options.time_zone.clone(),
            ..Default::default()
        })
        .expect("the JavaScript engine starts");
        let bridge = Rc::new(Bridge::default());
        let handle = engine.async_handle();
        let mut error = engine
            .with(|ctx| {
                bridge::install(&ctx, &bridge)?;
                options.natives.iter().try_for_each(|install| install(&ctx, &handle))
            })
            .map_err(|e| e.to_string())
            .err();
        if error.is_none() {
            error = engine.eval_module("app.js", bundle).err().map(|e| e.to_string());
        }
        let mut ui = Self { bridge, edits: HashMap::new(), scratch: TextEdit::new(""), options, error, waker: None, engine };
        ui.after_entry(None);
        ui
    }

    pub fn engine(&self) -> &Engine {
        &self.engine
    }

    pub fn error(&self) -> Option<&str> {
        self.error.as_deref()
    }

    pub fn quit_requested(&self) -> bool {
        self.bridge.quit.get()
    }

    pub fn with_tree<R>(&self, f: impl FnOnce(&tree::Tree) -> R) -> R {
        f(&self.bridge.tree.borrow())
    }

    pub fn set_waker(&mut self, waker: Waker) {
        self.engine.set_waker(waker.clone());
        self.waker = Some(waker);
    }

    pub fn view<S: HostState>(&self, cx: &mut Cx<S>) -> El {
        let env = Env {
            dark: cx.system_dark(),
            reduced_motion: cx.is_reduced_motion(),
            palette: self.options.palette.clone(),
            text: self.options.text,
        };
        if let Some(e) = &self.error {
            return error_card(e, &env);
        }
        render::root::<S>(self, &env)
    }

    pub fn poll(&mut self, now: f64, tx: &mut Tx) -> bool {
        self.engine.set_now(now * 1000.0);
        if let Err(e) = self.engine.run_due() {
            self.error = Some(e.to_string());
            return true;
        }
        self.after_entry(Some(tx));
        if self.bridge.quit.get() {
            tx.quit();
        }
        let dirty = self.bridge.tree.borrow_mut().take_dirty();
        if let Some(title) = self.bridge.title.borrow_mut().take() {
            tx.set_title(title);
        }
        dirty
    }

    pub fn dispatch(&mut self, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
        let Some(f) = self.bridge.dispatch.borrow().clone() else { return 0 };
        let answer = self.engine.enter(|ctx| {
            let payload = (&payload).into_js(ctx)?;
            f.restore(ctx)?.call::<_, u32>((id, event.name(), payload))
        });
        self.after_entry(Some(tx));
        answer.unwrap_or_else(|e| {
            self.report(&e);
            0
        })
    }

    pub fn wants(&self, id: NodeId, event: Event) -> bool {
        self.bridge.tree.borrow().get(id).is_some_and(|n| n.events & event.bit() != 0)
    }

    pub(crate) fn edit_text(&self, id: NodeId) -> String {
        self.edits.get(&id).map(|e| e.text.clone()).unwrap_or_default()
    }

    pub(crate) fn edit_mut(&mut self, id: NodeId) -> &mut TextEdit {
        if self.bridge.tree.borrow().get(id).is_none() {
            return &mut self.scratch;
        }
        self.bridge.tree.borrow_mut().touch(id);
        self.edits.entry(id).or_insert_with(|| TextEdit::new(""))
    }

    pub(crate) fn restore_value(&mut self, id: NodeId) {
        let want = self.bridge.tree.borrow().get(id).and_then(|n| n.prop(Prop::Value).cloned());
        if let (Some(Data::Str(want)), Some(edit)) = (want, self.edits.get_mut(&id))
            && edit.text != *want
        {
            edit.replace_text(want.to_string());
        }
    }

    fn report(&mut self, e: &EngineError) {
        log::error(&e.to_string());
        if matches!(e, EngineError::Timeout | EngineError::Memory) {
            self.error = Some(e.to_string());
        }
    }

    fn after_entry(&mut self, tx: Option<&mut Tx>) {
        let (changes, warnings) = {
            let mut tree = self.bridge.tree.borrow_mut();
            (tree.take_changes(), std::mem::take(&mut tree.warnings))
        };
        for w in warnings {
            log::warn(&w);
        }
        for id in changes.freed {
            self.edits.remove(&id);
        }
        for id in changes.values {
            let want = self.bridge.tree.borrow().get(id).and_then(|n| n.prop(Prop::Value).cloned());
            let text = match want {
                Some(Data::Str(s)) => s.to_string(),
                Some(Data::Num(n)) => n.to_string(),
                _ => String::new(),
            };
            let edit = self.edits.entry(id).or_insert_with(|| TextEdit::new(""));
            if edit.text != text {
                edit.replace_text(text);
            }
        }
        let Some(tx) = tx else { return };
        for id in changes.focus {
            let key = self.bridge.tree.borrow().get(id).map(|n| key_of(n, id));
            if let Some(key) = key {
                tx.focus(key, true);
            }
        }
        if let Some(due) = self.engine.next_deadline() {
            let wait = ((due - self.engine.now()) / 1000.0).max(0.0);
            tx.wake_after(Duration::from_secs_f64(wait));
        }
    }
}

fn error_card(message: &str, env: &Env) -> El {
    let red = rune::color::hex("#e5484d").unwrap_or(rune::Color::BLACK);
    rune::col()
        .w_full()
        .h_full()
        .padding(16.0)
        .gap(8.0)
        .child(rune::text("The app failed to start").font(rune::tok::type_::TITLE).color(red))
        .child(rune::text(message.to_owned()).font(env.text).color(env.text_color()).wrap().selectable(true))
        .key("rune-effect-error")
}

mod log {
    pub fn warn(m: &str) {
        eprintln!("[rune-effect warn] {m}");
    }
    pub fn error(m: &str) {
        eprintln!("[rune-effect error] {m}");
    }
}

pub struct App {
    pub title: &'static str,
    pub size: (f32, f32),
    pub bundle: &'static str,
    pub options: Options,
}

impl App {
    pub fn new(title: &'static str, size: (f32, f32), bundle: &'static str) -> Self {
        Self { title, size, bundle, options: Options::default() }
    }

    /// Adds host functions (a platform layer, app-specific natives).
    pub fn natives(mut self, natives: Natives) -> Self {
        self.options.natives.push(natives);
        self
    }
}

thread_local! {
    static STARTED: std::cell::RefCell<Option<(&'static str, Options)>> = const { std::cell::RefCell::new(None) };
}

fn init() -> EffectUi {
    let (bundle, options) = STARTED.with(|s| s.borrow().clone()).expect("rune_effect::spec registers the bundle");
    EffectUi::new(bundle, options)
}

fn view(s: &EffectUi, cx: &mut Cx<EffectUi>) -> El {
    s.view(cx)
}

fn poll(s: &mut EffectUi, now: f64, tx: &mut Tx) -> bool {
    s.poll(now, tx)
}

fn setup(s: &mut EffectUi, waker: Waker) {
    s.set_waker(waker);
}

pub fn spec(app: App) -> AppSpec<EffectUi> {
    STARTED.with(|s| *s.borrow_mut() = Some((app.bundle, app.options.clone())));
    AppSpec { setup: Some(setup), poll: Some(poll), ..AppSpec::new(app.title, app.size, init, view) }
}

pub fn run(app: App) {
    rune::run(spec(app));
}
