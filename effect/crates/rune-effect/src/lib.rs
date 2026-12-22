mod acts;
mod bridge;
mod content;
mod gesture;
mod images;
mod inputs;
mod intern;
mod keys;
mod lives;
pub mod motion;
mod placement;
mod pointer;
pub mod protocol;
#[cfg(not(target_arch = "wasm32"))]
mod quickjs;
mod render;
mod requests;
mod rich;
mod scrolls;
mod shapes;
pub mod style;
mod system;
pub mod tree;
mod virtuals;
mod watch;
#[cfg(target_arch = "wasm32")]
mod web;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use rune::{AppSpec, Cx, El, TextEdit, Tx, Waker};
#[cfg(not(target_arch = "wasm32"))]
pub use rune_effect_js::{AsyncHandle, ClockMode, GcPolicy};
#[cfg(not(target_arch = "wasm32"))]
use rune_effect_js::{Engine, rquickjs::Ctx};

use crate::bridge::Bridge;
// The engine that runs the app: QuickJS on native targets, the page's own on the web.
#[cfg(not(target_arch = "wasm32"))]
use crate::quickjs as js;
#[cfg(target_arch = "wasm32")]
use crate::web as js;
pub use rune_effect_js::Data;
pub use crate::protocol::{Event, Prop, Tag};
pub use crate::render::key_of;
pub use crate::style::{Env, Palette, default_palette};
pub use crate::system::{Failure, Inbox, Native, RuneNative, install};
use crate::tree::NodeId;

pub trait HostState: 'static {
    fn effect_ui(&self) -> &EffectUi;
    fn effect_ui_mut(&mut self) -> &mut EffectUi;
}

/// Installs host functions into a fresh engine before the app bundle runs.
#[cfg(not(target_arch = "wasm32"))]
pub type Natives = Rc<dyn for<'js> Fn(&Ctx<'js>, &AsyncHandle) -> rune_effect_js::rquickjs::Result<()>>;

#[derive(Clone)]
pub struct Options {
    pub palette: Palette,
    pub text: rune::TextStyle,
    #[cfg(not(target_arch = "wasm32"))]
    pub clock: ClockMode,
    #[cfg(not(target_arch = "wasm32"))]
    pub locale: String,
    /// The system's languages, most preferred first: `navigator.languages`.
    #[cfg(not(target_arch = "wasm32"))]
    pub languages: Vec<String>,
    /// IANA zone for `Intl`; `None` uses the host's (mobile hosts should pass theirs).
    #[cfg(not(target_arch = "wasm32"))]
    pub time_zone: Option<String>,
    /// How long one entry into the engine (an event, a timer) may run before it is stopped as
    /// runaway: 250 ms by default.
    #[cfg(not(target_arch = "wasm32"))]
    pub entry_budget: std::time::Duration,
    /// When the engine collects garbage: by default not while entries run back to back, but once
    /// the app is idle, under a ceiling.
    #[cfg(not(target_arch = "wasm32"))]
    pub gc: GcPolicy,
    #[cfg(not(target_arch = "wasm32"))]
    pub natives: Vec<Natives>,
    /// The bundle compiled by `rune-effect-build`; empty or stale bytecode falls back to the source.
    #[cfg(not(target_arch = "wasm32"))]
    pub bytecode: &'static [u8],
    /// Tray items, notifications, login items and dialogs; Rune's when `None`.
    pub native: Option<Rc<dyn Native>>,
    /// Sends every popup menu to the app to draw in the window (`RuneMenu.onPopupRequest`).
    pub in_window_menus: bool,
    /// Makes `run` the app's only process (Windows, Linux, macOS outside a bundle), named by this
    /// reverse-DNS id: a later launch hands its arguments to this one (`RuneSystem.onOpen`) and
    /// returns.
    pub single_instance: Option<String>,
    /// The macOS Services the app offers, by the `NSMessage` of each `NSServices` entry in its
    /// bundle: what the person sends reaches `RuneSystem.onService`.
    pub services: Vec<String>,
    /// How long Wayland holds a close or a quit for a pending attention request to be seen.
    pub flash_wait: Option<std::time::Duration>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            palette: default_palette(),
            text: rune::tok::type_::BODY,
            #[cfg(not(target_arch = "wasm32"))]
            clock: ClockMode::Wall,
            #[cfg(not(target_arch = "wasm32"))]
            locale: "en-US".into(),
            #[cfg(not(target_arch = "wasm32"))]
            languages: Vec::new(),
            #[cfg(not(target_arch = "wasm32"))]
            time_zone: None,
            #[cfg(not(target_arch = "wasm32"))]
            entry_budget: rune_effect_js::EngineOptions::default().entry_budget,
            #[cfg(not(target_arch = "wasm32"))]
            gc: GcPolicy::IDLE,
            #[cfg(not(target_arch = "wasm32"))]
            natives: Vec::new(),
            #[cfg(not(target_arch = "wasm32"))]
            bytecode: &[],
            native: None,
            in_window_menus: false,
            single_instance: None,
            services: Vec::new(),
            flash_wait: None,
        }
    }
}

pub struct EffectUi {
    pub(crate) bridge: Rc<Bridge>,
    pub(crate) edits: HashMap<NodeId, TextEdit>,
    pub(crate) scratch: TextEdit,
    pub(crate) scrolls: scrolls::SharedScrolls,
    pub(crate) images: RefCell<images::Images>,
    pub(crate) placements: RefCell<placement::Placements>,
    pub(crate) virtuals: virtuals::SharedVirtuals,
    pub(crate) gestures: gesture::Gestures,
    /// The link span the pointer is over, by the text holding it.
    pub(crate) link_hover: HashMap<NodeId, NodeId>,
    /// The link span keyboard focus is on, by the text holding it.
    pub(crate) link_focus: HashMap<NodeId, NodeId>,
    engine_time: Cell<std::time::Duration>,
    pub(crate) system: system::System,
    pub(crate) content: content::Content,
    options: Options,
    error: Option<String>,
    waker: Option<Waker>,
    attach: Cell<Option<&'static requests::Attach>>,
    sys_attach: Cell<Option<&'static system::Attach>>,
    seen: Cell<Option<Seen>>,
    globals: RefCell<Vec<(&'static str, Data)>>,
    js: js::Js,
}

#[derive(Clone, Copy, PartialEq)]
struct Seen {
    size: [f32; 2],
    dark: bool,
    reduced_motion: bool,
    /// Points a software keyboard covers at the bottom of the window.
    keyboard: f32,
    /// The part of the window the keyboard leaves visible, `[x, y, width, height]`.
    visible: [f32; 4],
    /// The window's size before a keyboard shrank it (layout-resizing mobile browsers).
    unoccluded: (f32, f32),
    /// Whether the keyboard shrinks the window instead of covering it.
    resizes: bool,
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
        self.bridge.release();
    }
}

impl EffectUi {
    /// Starts the app. Natively `bundle` runs in QuickJS; on the web the page runs the app's
    /// JavaScript itself and `bundle` is unused.
    pub fn new(bundle: &str, options: Options) -> Self {
        let (js, bridge, error) = js::Js::start(bundle, &options);
        let mut ui = Self {
            bridge,
            edits: HashMap::new(),
            scratch: TextEdit::new(""),
            scrolls: Rc::default(),
            images: RefCell::default(),
            placements: RefCell::default(),
            virtuals: Rc::default(),
            gestures: gesture::Gestures::default(),
            link_hover: HashMap::new(),
            link_focus: HashMap::new(),
            engine_time: Cell::default(),
            system: system::System::new(options.native.clone()),
            content: content::Content::default(),
            options,
            error,
            waker: None,
            attach: Cell::new(None),
            sys_attach: Cell::new(None),
            seen: Cell::new(None),
            globals: RefCell::new(Vec::new()),
            js,
        };
        ui.after_entry(None);
        ui
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn engine(&self) -> &Engine {
        self.js.engine()
    }

    pub fn error(&self) -> Option<&str> {
        self.error.as_deref()
    }

    pub fn with_tree<R>(&self, f: impl FnOnce(&tree::Tree) -> R) -> R {
        f(&self.bridge.tree.borrow())
    }

    pub fn set_waker(&mut self, waker: Waker) {
        self.js.set_waker(waker.clone());
        self.scrolls.borrow_mut().set_waker(waker.clone());
        self.images.borrow_mut().set_waker(waker.clone());
        self.placements.borrow_mut().set_waker(waker.clone());
        self.virtuals.borrow_mut().set_waker(waker.clone());
        self.system.inbox.set_waker(waker.clone());
        self.content.set_waker(waker.clone());
        self.waker = Some(waker);
    }

    pub(crate) fn env<S>(&self, cx: &Cx<S>) -> Env {
        Env {
            dark: cx.system_dark(),
            reduced_motion: cx.is_reduced_motion(),
            increased_contrast: cx.system_increased_contrast(),
            palette: self.options.palette.clone(),
            text: self.options.text,
            text_scale: style::text_scale(&self.options.text),
        }
    }

    /// Draws the app. Tables, trees and diffs read the app's state while they build: with a state
    /// type other than `EffectUi` they need `view_in`.
    pub fn view<S: HostState>(&self, cx: &mut Cx<S>) -> El {
        self.view_with(self.state_of::<S>(), cx)
    }

    /// `view` for an app whose state holds the `EffectUi`.
    pub fn view_in<S: HostState>(state: &S, cx: &mut Cx<S>) -> El {
        state.effect_ui().view_with(Some(state), cx)
    }

    /// The app's state, when it is this `EffectUi`.
    pub(crate) fn state_of<S: HostState>(&self) -> Option<&S> {
        (self as &dyn std::any::Any).downcast_ref::<S>()
    }

    fn view_with<S: HostState>(&self, state: Option<&S>, cx: &mut Cx<S>) -> El {
        let env = self.env(cx);
        if let Some(e) = &self.error {
            return error_card(e, &env);
        }
        if self.attach.get().is_none() {
            self.attach.set(Some(requests::attach::<S>()));
            self.sys_attach.set(Some(system::attach::<S>()));
            // Requests that waited for this view run on the next poll.
            let waiting = !self.bridge.requests.borrow().is_empty() || !self.bridge.calls.borrow().is_empty();
            if let Some(w) = self.waker.as_ref().filter(|_| waiting) {
                w();
            }
        }
        if self.system.state.observe(system::Snapshot::read(cx))
            && let Some(w) = &self.waker
        {
            w();
        }
        // The read reruns this view when Rune closes a popup menu the app draws.
        if self.system.drawn_popup.as_ref().is_some_and(|r| !r.is_open())
            && let Some(w) = &self.waker
        {
            w();
        }
        self.system.windows.view_flags(system::windows::MAIN).ask(cx);
        let root_key = self.bridge.tree.borrow().get(tree::ROOT).map(|n| key_of(n, tree::ROOT)).unwrap_or_default();
        let size = cx.layout_size(&root_key).unwrap_or([0.0, 0.0]);
        if self.system.edr.observe(cx)
            && let Some(w) = &self.waker
        {
            w();
        }
        self.observe(Seen {
            size,
            dark: env.dark,
            reduced_motion: env.reduced_motion,
            keyboard: cx.keyboard_inset(),
            visible: cx.visible_viewport(),
            unoccluded: cx.unoccluded_viewport_size(),
            resizes: cx.keyboard_resizes_viewport(),
        });
        render::root::<S>(self, &env, state)
    }

    /// Queues window-level events for what changed since the last view.
    fn observe(&self, now: Seen) {
        let before = self.seen.replace(Some(now));
        if before == Some(now) {
            return;
        }
        let mut globals = self.globals.borrow_mut();
        // Each event carries a state, so a queued one is replaced rather than repeated.
        let mut queue = |event: &'static str, payload: Data| match globals.iter_mut().find(|(e, _)| *e == event) {
            Some(slot) => slot.1 = payload,
            None => globals.push((event, payload)),
        };
        if before.is_none_or(|b| b.size != now.size) {
            let [w, h] = now.size;
            queue("resize", Data::map([("width", Data::Num(w.into())), ("height", Data::Num(h.into()))]));
        }
        if before.is_none_or(|b| b.dark != now.dark) {
            queue("appearance", Data::map([("dark", Data::Bool(now.dark))]));
        }
        if before.is_none_or(|b| b.reduced_motion != now.reduced_motion) {
            queue("reducedmotion", Data::map([("reduce", Data::Bool(now.reduced_motion))]));
        }
        let viewport = |b: Seen| (b.keyboard, b.size, b.visible, b.unoccluded, b.resizes);
        if before.is_none_or(|b| viewport(b) != viewport(now)) {
            let [w, h] = now.size;
            let [vx, vy, vw, vh] = now.visible.map(|v| Data::Num(v.into()));
            let visible = Data::map([("x", vx), ("y", vy), ("width", vw), ("height", vh)]);
            let (uw, uh) = now.unoccluded;
            let payload = [
                ("inset", Data::Num(now.keyboard.into())),
                ("width", Data::Num(w.into())),
                ("height", Data::Num(h.into())),
                ("visible", visible),
                ("unoccludedWidth", Data::Num(uw.into())),
                ("unoccludedHeight", Data::Num(uh.into())),
                ("resizesViewport", Data::Bool(now.resizes)),
            ];
            queue("keyboard", Data::map(payload));
        }
        if let Some(w) = &self.waker {
            w();
        }
    }

    /// Sends a key no element handled to `RuneSubscription` listeners; true when one prevented
    /// its default.
    pub fn global_key(&mut self, ev: &rune::KeyEvent, tx: &mut Tx) -> bool {
        let editable = tx.focused().is_some_and(|key| self.bridge.tree.borrow().is_input(key));
        let mut payload = keys::key_payload_tx(ev, tx, editable);
        if let (Some(key), Data::Map(fields)) = (tx.window_key().filter(|k| self.system.windows.node_of(k).is_some()), &mut payload) {
            fields.push(("window".into(), Data::str(key)));
        }
        self.emit("keydown", payload, tx) & protocol::answer::PREVENTED != 0
    }

    fn emit(&mut self, event: &str, payload: Data, tx: &mut Tx) -> u32 {
        let Some(f) = self.bridge.global.borrow().clone() else { return 0 };
        let answer = self.js.emit(f, event, &payload);
        self.after_entry(Some(tx));
        answer.unwrap_or_else(|e| {
            self.report(&e);
            0
        })
    }

    pub fn poll(&mut self, now: f64, tx: &mut Tx) -> bool {
        if let Err(e) = self.js.advance(now) {
            self.error = Some(e.to_string());
            return true;
        }
        self.after_entry(Some(tx));
        for id in self.js.answered_inputs() {
            if !self.js.answering(id) {
                self.restore_value(id);
            }
        }
        // Window events wait for the app's listener (on the web the page may mount after Rune starts).
        if self.bridge.global.borrow().is_some() {
            for (event, payload) in self.globals.take() {
                self.emit(event, payload, tx);
            }
            if let Some(info) = self.system.state.take_change() {
                self.emit("system", info, tx);
            }
            if let Some(edr) = self.system.edr.take_change() {
                self.emit("edrheadroom", edr, tx);
            }
        }
        self.poll_system(tx);
        let scrolls = self.scrolls.borrow_mut().take();
        let edges = self.scrolls.borrow_mut().take_edges();
        let loads = self.images.borrow_mut().settled();
        let placed = self.placements.borrow_mut().take();
        let (rows, wake) = self.virtuals.borrow_mut().take(now);
        if let Some(at) = wake {
            tx.wake_at(at);
        }
        let rows = virtuals::read_anchors(self, rows, tx);
        // A zoomed image lays out from its decoded size.
        for (id, _) in &loads {
            if self.tag_of(*id).is_some_and(content::is_content) {
                self.content.stale(*id);
            }
        }
        let observed = scrolls
            .into_iter()
            .map(|(id, p)| (id, Event::Scroll, p))
            .chain(loads.into_iter().map(|(id, p)| (id, Event::Load, p)))
            .chain(placed.into_iter().map(|(id, p)| (id, Event::Place, p)))
            .chain(rows.into_iter().map(|(id, p)| (id, Event::Rows, p)))
            .chain(edges);
        for (id, event, payload) in observed {
            if self.wants(id, event) {
                self.dispatch(id, event, payload, tx);
            }
        }
        let redraw = content::poll(self, now, tx) | self.system.windows.take_restyled();
        self.bridge.tree.borrow_mut().take_dirty() | redraw
    }

    pub(crate) fn tag_of(&self, id: NodeId) -> Option<Tag> {
        self.bridge.tree.borrow().get(id).and_then(tree::Node::tag)
    }

    pub fn dispatch(&mut self, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
        let Some(f) = self.bridge.dispatch.borrow().clone() else { return 0 };
        // The web has no `Instant`.
        #[cfg(not(target_arch = "wasm32"))]
        let start = std::time::Instant::now();
        let answer = self.js.dispatch(f, id, event.name(), &payload);
        #[cfg(not(target_arch = "wasm32"))]
        self.engine_time.set(self.engine_time.get() + start.elapsed());
        self.after_entry(Some(tx));
        answer.unwrap_or_else(|e| {
            self.report(&e);
            0
        })
    }

    /// `dispatch` from an element's handler: an event that left the mirror as it was (moving
    /// live values at most) asks for no new view. Text editing reads `edits`, which an answer
    /// may still put back, so its events always do.
    pub(crate) fn dispatch_handler(&mut self, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
        let clock = self.bridge.tree.borrow().clock();
        let answer = self.dispatch(id, event, payload, tx);
        if self.bridge.tree.borrow().clock() == clock && !matches!(event, Event::Input | Event::Submit | Event::KeyDown) {
            tx.live_only();
        }
        answer
    }

    /// Frees the engine's unreachable objects now (the browser's engine decides for itself).
    pub(crate) fn collect_garbage(&self) {
        self.js.collect();
    }

    /// Time spent running the app's JavaScript in dispatches since it started (always zero on
    /// the web).
    pub fn engine_time(&self) -> std::time::Duration {
        self.engine_time.get()
    }

    pub fn wants(&self, id: NodeId, event: Event) -> bool {
        self.bridge.tree.borrow().get(id).is_some_and(|n| n.events & event.bit() != 0)
    }

    /// An input's value as the app sees it (HTML for rich text).
    pub(crate) fn edit_text(&self, id: NodeId) -> String {
        let tag = self.tag_of(id);
        self.edits.get(&id).map(|e| content::value_of(tag, e)).unwrap_or_default()
    }

    pub(crate) fn edit_mut(&mut self, id: NodeId) -> &mut TextEdit {
        if self.bridge.tree.borrow().get(id).is_none() {
            return &mut self.scratch;
        }
        self.bridge.tree.borrow_mut().touch(id);
        self.edit_entry(id)
    }

    /// The node's `TextEdit`, made for its tag, and for a field with what its props ask.
    fn edit_entry(&mut self, id: NodeId) -> &mut TextEdit {
        let nodes = self.bridge.tree.borrow();
        self.edits.entry(id).or_insert_with(|| {
            let n = nodes.get(id);
            let mut edit = content::new_edit(n.and_then(tree::Node::tag));
            if let Some(n) = n.filter(|n| inputs::is_field(n)) {
                inputs::configure(&mut edit, n);
            }
            edit
        })
    }

    /// An input's text changed: tells the app, then puts back a value the model didn't take
    /// once it has answered.
    pub(crate) fn input_changed(&mut self, id: NodeId, tx: &mut Tx) {
        self.js.input_begin(id);
        if self.wants(id, Event::Input) {
            let tag = self.tag_of(id);
            let payload = self.edits.get(&id).map_or(Data::map([("value", Data::str(""))]), |e| content::input_payload(tag, e));
            self.dispatch(id, Event::Input, payload, tx);
        }
        if self.js.input_end(id) {
            self.restore_value(id);
        }
    }

    fn restore_value(&mut self, id: NodeId) {
        let tag = self.tag_of(id);
        let want = self.bridge.tree.borrow().get(id).and_then(|n| n.prop(Prop::Value).cloned());
        if let (Some(Data::Str(want)), Some(edit)) = (want, self.edits.get_mut(&id)) {
            // A field the model refused or reshaped keeps its undo history and carets.
            if matches!(tag, Some(Tag::Input | Tag::Textarea)) {
                if edit.text != *want {
                    edit.amend_text(want.to_string());
                }
            } else {
                content::set_value(tag, edit, &want);
            }
        }
    }

    fn report(&mut self, e: &js::Error) {
        js::error(&e.to_string());
        if js::fatal(e) {
            self.error = Some(e.to_string());
        }
    }

    fn after_entry(&mut self, tx: Option<&mut Tx>) {
        let (changes, warnings) = {
            let mut tree = self.bridge.tree.borrow_mut();
            (tree.take_changes(), std::mem::take(&mut tree.warnings))
        };
        for w in warnings {
            js::warn(&w);
        }
        for id in changes.freed {
            self.edits.remove(&id);
            self.bridge.lives.borrow_mut().forget(id);
            self.scrolls.borrow_mut().forget(id);
            self.images.borrow_mut().forget(id);
            self.placements.borrow_mut().forget(id);
            self.virtuals.borrow_mut().forget(id);
            self.gestures.forget(id);
            self.content.forget(id);
            self.link_hover.remove(&id);
            self.link_focus.remove(&id);
        }
        for id in changes.values {
            // The user's newer text stands until the model answers it.
            if self.js.answering(id) {
                continue;
            }
            let live = self.bridge.tree.borrow().get(id).is_some_and(|n| {
                inputs::is_field(n) || n.tag().is_some_and(content::is_editor)
            });
            if !live && !self.edits.contains_key(&id) {
                continue;
            }
            let tag = self.tag_of(id);
            let want = self.bridge.tree.borrow().get(id).and_then(|n| n.prop(Prop::Value).cloned());
            let text = match want {
                Some(Data::Str(s)) => s.to_string(),
                Some(Data::Num(n)) => n.to_string(),
                _ => String::new(),
            };
            let edit = self.edit_entry(id);
            content::set_value(tag, edit, &text);
        }
        let mut synced = changes.content;
        synced.sort_unstable();
        synced.dedup();
        for id in synced {
            content::sync(self, id);
        }
        // Editors keep their own selection (`content::sync`); fields take theirs here.
        for id in changes.edits {
            let tree = self.bridge.tree.borrow();
            if let (Some(n), Some(edit)) = (tree.get(id).filter(|n| inputs::is_field(n)), self.edits.get_mut(&id)) {
                inputs::configure(edit, n);
            }
        }
        for id in changes.selections {
            let want = self.bridge.tree.borrow().get(id).filter(|n| inputs::is_field(n)).and_then(|n| n.prop(Prop::Selection).cloned());
            if let Some(want) = want {
                inputs::select(self.edit_entry(id), &want);
            }
        }
        let Some(tx) = tx else { return };
        if let Some(a) = self.sys_attach.get() {
            self.system.set_attach(a);
        }
        // Element requests run in the turn of the window that draws the element.
        let here = tx.window_key().and_then(|k| self.system.windows.node_of(k));
        let (calls, requests): (Vec<_>, Vec<_>) = self.bridge.requests.take().into_iter().partition(|r| matches!(r, requests::Request::Content(_)));
        let (requests, elsewhere): (Vec<_>, Vec<_>) = {
            let tree = self.bridge.tree.borrow();
            requests.into_iter().partition(|r| r.node().and_then(|id| tree.window_of(id)) == here)
        };
        let mut waiting = elsewhere;
        if !requests.is_empty() {
            waiting.extend(requests::run(requests, &self.bridge.tree.borrow(), &self.virtuals.borrow(), self.attach.get(), tx));
        }
        self.bridge.requests.borrow_mut().splice(0..0, waiting);
        for call in calls {
            if let requests::Request::Content(call) = call {
                content::run_call(self, call, tx);
            }
        }
        for id in changes.focus {
            let key = self.bridge.tree.borrow().get(id).map(|n| key_of(n, id));
            if let Some(key) = key {
                tx.focus(key, true);
            }
        }
        self.run_calls(tx);
        if let Some(wait) = self.js.next_wake() {
            tx.wake_after_key(ENGINE_WAKE, wait);
        }
    }
}

/// The engine's one wake. Each poll moves it: without a key, every frame of an animation would leave
/// its own behind, and an app at rest would be polled for each of them.
const ENGINE_WAKE: rune::WakeKey = rune::WakeKey::new(u64::from_be_bytes(*b"rune-eff"));

pub(crate) fn error_card(message: &str, env: &Env) -> El {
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

pub struct App {
    pub title: &'static str,
    pub size: (f32, f32),
    /// The app's JavaScript, bundled for QuickJS. Unused on the web, where the page runs it.
    pub bundle: &'static str,
    pub options: Options,
    /// Web: the id of the page's `<canvas>` to draw in, inline at its parent's width, instead of
    /// a full-window canvas of Rune's own. Ignored on native.
    pub canvas: Option<String>,
}

impl App {
    pub fn new(title: &'static str, size: (f32, f32), bundle: &'static str) -> Self {
        Self { title, size, bundle, options: Options::default(), canvas: None }
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn bytecode(mut self, bytes: &'static [u8]) -> Self {
        self.options.bytecode = bytes;
        self
    }

    /// The page's engine runs the source on the web.
    #[cfg(target_arch = "wasm32")]
    pub fn bytecode(self, _bytes: &'static [u8]) -> Self {
        self
    }

    /// Adds host functions (a platform layer, app-specific natives).
    #[cfg(not(target_arch = "wasm32"))]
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

fn on_key(s: &mut EffectUi, ev: &rune::KeyEvent, tx: &mut Tx) -> bool {
    s.global_key(ev, tx)
}

pub fn spec(app: App) -> AppSpec<EffectUi> {
    STARTED.with(|s| *s.borrow_mut() = Some((app.bundle, app.options.clone())));
    AppSpec { setup: Some(setup), poll: Some(poll), on_key: Some(on_key), ..AppSpec::new(app.title, app.size, init, view) }
}

/// The Rune app that runs `app`, with the hooks that bring app-level events (focus, close
/// requests, power, opened links, displays, the menu bar) to it.
pub fn app(mut app: App) -> rune::App<EffectUi> {
    let canvas = app.canvas.take();
    #[cfg(not(target_arch = "wasm32"))]
    system_languages(&mut app.options);
    let (in_window_menus, flash_wait) = (app.options.in_window_menus, app.options.flash_wait);
    let services = std::mem::take(&mut app.options.services);
    // iOS: a tap on a notification that launched the app needs the delegate before launch ends.
    rune_notify::prepare();
    let rune_app = install(rune::App::new(spec(app)), in_window_menus).flash_wait(flash_wait);
    let mut rune_app = system::services(rune_app, &services);
    if let Some(id) = canvas {
        rune_app = rune_app.canvas_id(id);
    }
    rune_app
}

/// `Intl` and `navigator` follow the system's languages, unless the app chose a locale.
#[cfg(not(target_arch = "wasm32"))]
fn system_languages(options: &mut Options) {
    if options.languages.is_empty() {
        options.languages = rune_i18n::system_languages();
    }
    if options.locale == Options::default().locale
        && let Some(first) = options.languages.first()
    {
        options.locale = first.clone();
    }
}

pub fn run(app: App) {
    if let Some(id) = app.options.single_instance.as_deref()
        && !rune::single_instance(id)
    {
        return;
    }
    self::app(app).run();
}

/// The app `rune_effect_build::bundle("app/main.ts", "app.js")` built into `OUT_DIR`, with its
/// bytecode: `rune_effect::run(rune_effect::bundled_app!("Title", (480.0, 360.0)))`.
#[macro_export]
macro_rules! bundled_app {
    ($title:expr, $size:expr) => {
        $crate::App::new($title, $size, include_str!(concat!(env!("OUT_DIR"), "/app.js")))
            .bytecode(include_bytes!(concat!(env!("OUT_DIR"), "/app.js.bc")))
    };
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod native_tests;
