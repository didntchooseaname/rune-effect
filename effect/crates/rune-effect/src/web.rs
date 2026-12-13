//! Web backend: the page's own JavaScript engine runs the app. The transport is the `effect_*`
//! exports below, which `@effect/ui-rune/web` turns into a `Transport`; Rust calls back through
//! the functions the app registers.

use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use js_sys::{Array, Function, Object, Promise, Reflect, Uint8Array};
use rune::Waker;
use rune_effect_js::Data;
use wasm_bindgen::JsCast;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::prelude::*;

use crate::Options;
use crate::bridge::Bridge;
use crate::requests::Request;
use crate::tree::NodeId;

pub(crate) type Callback = Function;

#[derive(Debug)]
pub(crate) struct Error(String);

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// The browser has no budgets to exceed: a throwing handler is reported and the app goes on.
pub(crate) fn fatal(_: &Error) -> bool {
    false
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = console, js_name = warn)]
    fn console_warn(m: &str);
    #[wasm_bindgen(js_namespace = console, js_name = error)]
    fn console_error(m: &str);
    #[wasm_bindgen(js_name = queueMicrotask)]
    fn queue_microtask(f: &Function);
}

pub(crate) fn warn(m: &str) {
    console_warn(&format!("[rune-effect] {m}"));
}

pub(crate) fn error(m: &str) {
    console_error(&format!("[rune-effect] {m}"));
}

thread_local! {
    // The page's script may call the exports before Rune builds the app's state, so the bridge
    // lives here rather than in `EffectUi`.
    static BRIDGE: Rc<Bridge> = Rc::new(Bridge::default());
    static WAKER: RefCell<Option<Waker>> = const { RefCell::new(None) };
    /// `input` events the model hasn't answered yet, by node.
    static ANSWERING: RefCell<HashMap<NodeId, u32>> = RefCell::new(HashMap::new());
    static ANSWERED: RefCell<Vec<NodeId>> = const { RefCell::new(Vec::new()) };
}

fn with<R>(f: impl FnOnce(&Bridge) -> R) -> R {
    BRIDGE.with(|b| f(b))
}

/// Asks Rune to poll: work the page's script did outside a Rust call waits for it.
fn wake() {
    if let Some(w) = WAKER.with_borrow(Clone::clone) {
        w();
    }
}

fn request(r: Request) {
    with(|b| b.request(r));
    wake();
}

pub(crate) struct Js;

impl Js {
    pub(crate) fn start(_bundle: &str, _options: &Options) -> (Self, Rc<Bridge>, Option<String>) {
        (Self, BRIDGE.with(Rc::clone), None)
    }

    pub(crate) fn set_waker(&self, waker: Waker) {
        WAKER.set(Some(waker));
    }

    pub(crate) fn dispatch(&self, f: Callback, id: NodeId, event: &str, payload: &Data) -> Result<u32, Error> {
        answer(f.call3(&JsValue::NULL, &id.into(), &event.into(), &to_js(payload)))
    }

    pub(crate) fn emit(&self, f: Callback, event: &str, payload: &Data) -> Result<u32, Error> {
        answer(f.call2(&JsValue::NULL, &event.into(), &to_js(payload)))
    }

    /// The browser runs the app's timers and promises itself.
    pub(crate) fn advance(&self, _now: f64) -> Result<(), Error> {
        Ok(())
    }

    pub(crate) fn next_wake(&self) -> Option<Duration> {
        None
    }

    /// The browser collects on its own.
    pub(crate) fn collect(&self) {}

    /// An `input` event on `id` is about to go to the app: until the model answers it, the
    /// user's text stands over values the app sent before.
    pub(crate) fn input_begin(&self, id: NodeId) {
        ANSWERING.with_borrow_mut(|n| *n.entry(id).or_default() += 1);
    }

    /// The model answers an `input` event in a microtask (the renderer's flush) after the
    /// dispatch returns, while Rune may poll and take more keys first. A microtask queued now
    /// runs after that flush; once a node's last event is answered it goes back to `poll`.
    pub(crate) fn input_end(&self, id: NodeId) -> bool {
        let answered = Closure::once_into_js(move || {
            let left = ANSWERING.with_borrow_mut(|n| {
                let left = n.get_mut(&id).map_or(0, |c| {
                    *c -= 1;
                    *c
                });
                if left == 0 {
                    n.remove(&id);
                }
                left
            });
            if left == 0 {
                ANSWERED.with_borrow_mut(|ids| ids.push(id));
                wake();
            }
        });
        queue_microtask(answered.unchecked_ref());
        false
    }

    /// Whether an `input` event on `id` waits for the model: its value isn't the model's yet.
    pub(crate) fn answering(&self, id: NodeId) -> bool {
        ANSWERING.with_borrow(|n| n.contains_key(&id))
    }

    pub(crate) fn answered_inputs(&self) -> Vec<NodeId> {
        ANSWERED.take()
    }
}

fn answer(result: Result<JsValue, JsValue>) -> Result<u32, Error> {
    match result {
        Ok(v) => Ok(v.as_f64().map_or(0, |n| n as u32)),
        Err(e) => Err(Error(describe(&e))),
    }
}

fn describe(e: &JsValue) -> String {
    if let Some(stack) = Reflect::get(e, &"stack".into()).ok().and_then(|s| s.as_string()) {
        return stack;
    }
    if let Some(e) = e.dyn_ref::<js_sys::Error>() {
        return e.to_string().into();
    }
    e.as_string().unwrap_or_else(|| format!("{e:?}"))
}

fn from_js(value: &JsValue, depth: usize) -> Data {
    if depth > Data::MAX_DEPTH {
        return Data::Nil;
    }
    if let Some(b) = value.as_bool() {
        return Data::Bool(b);
    }
    if let Some(n) = value.as_f64() {
        return Data::Num(n);
    }
    if let Some(s) = value.as_string() {
        return Data::Str(s.into());
    }
    if let Some(bytes) = value.dyn_ref::<Uint8Array>() {
        return Data::Bytes(bytes.to_vec().into());
    }
    if Array::is_array(value) {
        return Data::List(Array::from(value).iter().map(|v| from_js(&v, depth + 1)).collect());
    }
    if value.is_object() && !value.is_function() {
        let entries = Object::entries(value.unchecked_ref());
        let fields = entries.iter().map(|entry| {
            let entry: Array = entry.unchecked_into();
            (Arc::from(entry.get(0).as_string().unwrap_or_default()), from_js(&entry.get(1), depth + 1))
        });
        return Data::Map(fields.collect());
    }
    Data::Nil
}

fn to_js(data: &Data) -> JsValue {
    match data {
        Data::Nil => JsValue::UNDEFINED,
        Data::Bool(b) => JsValue::from_bool(*b),
        Data::Num(n) => JsValue::from_f64(*n),
        Data::Str(s) => JsValue::from_str(s),
        Data::Bytes(b) => Uint8Array::from(&b[..]).into(),
        Data::List(items) => items.iter().map(to_js).collect::<Array>().into(),
        Data::Map(fields) => {
            let o = Object::new();
            for (k, v) in fields {
                let _ = Reflect::set(&o, &JsValue::from_str(k), &to_js(v));
            }
            o.into()
        }
    }
}

/// Settles one JS promise; dropped unsettled, it rejects as the native engine's does.
pub(crate) struct Completer {
    settle: Option<(Function, Function)>,
}

impl Completer {
    fn promise() -> (Promise, Self) {
        let mut settle = None;
        let promise = Promise::new(&mut |resolve, reject| settle = Some((resolve, reject)));
        (promise, Self { settle })
    }

    pub(crate) fn resolve(mut self, value: Data) {
        if let Some((resolve, _)) = self.settle.take() {
            let _ = resolve.call1(&JsValue::UNDEFINED, &to_js(&value));
        }
    }

    pub(crate) fn settle(mut self, outcome: Result<Data, String>) {
        match outcome {
            Ok(value) => self.resolve(value),
            Err(message) => {
                if let Some((_, reject)) = self.settle.take() {
                    let _ = reject.call1(&JsValue::UNDEFINED, &js_sys::Error::new(&message));
                }
            }
        }
    }
}

impl Drop for Completer {
    fn drop(&mut self) {
        if let Some((_, reject)) = self.settle.take() {
            let _ = reject.call1(&JsValue::UNDEFINED, &js_sys::Error::new("operation dropped"));
        }
    }
}

#[wasm_bindgen]
pub fn effect_create(id: f64, tag: u32) {
    with(|b| b.create(id, tag));
}

#[wasm_bindgen]
pub fn effect_create_text(id: f64, text: String) {
    with(|b| b.create_text(id, text));
}

#[wasm_bindgen]
pub fn effect_set_text(id: f64, text: String) {
    with(|b| b.set_text(id, text));
}

#[wasm_bindgen]
pub fn effect_prop(id: f64, prop: u32, value: JsValue) {
    with(|b| b.prop(id, prop, from_js(&value, 0)));
}

#[wasm_bindgen]
pub fn effect_live(id: f64, prop: u32, value: JsValue) {
    with(|b| b.live(id, prop, from_js(&value, 0)));
}

#[wasm_bindgen]
pub fn effect_prop_named(id: f64, name: String, value: JsValue) {
    with(|b| b.prop_named(id, name, from_js(&value, 0)));
}

#[wasm_bindgen]
pub fn effect_events(id: f64, low: f64, high: f64) {
    with(|b| b.events(id, low, high));
}

#[wasm_bindgen]
pub fn effect_insert(parent: f64, id: f64, before: f64) {
    with(|b| b.insert(parent, id, before));
}

#[wasm_bindgen]
pub fn effect_remove(id: f64) {
    with(|b| b.remove(id));
}

#[wasm_bindgen]
pub fn effect_commit() {
    with(Bridge::commit);
    wake();
}

#[wasm_bindgen]
pub fn effect_register(dispatch: Function) {
    with(|b| *b.dispatch.borrow_mut() = Some(dispatch));
}

#[wasm_bindgen]
pub fn effect_listen(listener: Function) {
    with(|b| *b.global.borrow_mut() = Some(listener));
    // Window events queued before the app listened go out on the next poll.
    wake();
}

#[wasm_bindgen]
pub fn effect_quit() {
    request(Request::Quit);
}

#[wasm_bindgen]
pub fn effect_title(title: String) {
    request(Request::Title(title));
}

#[wasm_bindgen]
pub fn effect_focus(id: f64) {
    with(|b| b.focus(id));
    wake();
}

#[wasm_bindgen]
pub fn effect_blur() {
    request(Request::Blur);
}

#[wasm_bindgen]
pub fn effect_scroll_into_view(id: f64) {
    with(|b| b.scroll_into_view(id));
    wake();
}

#[wasm_bindgen]
pub fn effect_measure(id: f64) -> Promise {
    let (promise, done) = Completer::promise();
    with(|b| b.measure(id, done));
    wake();
    promise
}

#[wasm_bindgen]
pub fn effect_content(op: String, id: f64, args: JsValue) -> Promise {
    let (promise, done) = Completer::promise();
    with(|b| b.content(op, id, from_js(&args, 0), done));
    wake();
    promise
}

#[wasm_bindgen]
pub fn effect_scroll_to(id: f64, x: f64, y: f64, smooth: bool) {
    with(|b| b.scroll_to(id, x, y, smooth));
    wake();
}

#[wasm_bindgen]
pub fn effect_act(id: f64, action: String, arg: JsValue) {
    with(|b| b.act(id, action, from_js(&arg, 0)));
    wake();
}

#[wasm_bindgen]
pub fn effect_scroll_to_item(id: f64, index: f64, align: String, smooth: bool, offset: Option<f64>) {
    with(|b| b.scroll_to_item(id, index, &align, smooth, offset));
    wake();
}

#[wasm_bindgen]
pub fn effect_copy(text: String) {
    request(Request::Copy(text));
}

#[wasm_bindgen]
pub fn effect_paste() -> Promise {
    let (promise, done) = Completer::promise();
    request(Request::Paste(done));
    promise
}

#[wasm_bindgen]
pub fn effect_open_url(url: String) {
    request(Request::OpenUrl(url));
}

#[wasm_bindgen]
pub fn effect_announce(text: String, assertive: bool) {
    request(Request::Announce(text, assertive));
}

#[wasm_bindgen]
pub fn effect_call(op: u32, args: JsValue) -> Promise {
    let (promise, done) = Completer::promise();
    with(|b| b.call(op, from_js(&args, 0), done));
    wake();
    promise
}
