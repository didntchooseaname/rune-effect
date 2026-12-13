use std::cell::RefCell;
use std::collections::HashMap;

use rune::machine::Effects;
use rune::{
    CloseResponse, ColorScheme, Cursor, Cx, El, MacTabbingMode, MacWindowOptions, ResizeEdge, SharedWindowSpec, Spring,
    Tx, WindowBackdrop, WindowHandle, WindowPlacement,
};
use rune_effect_js::Data;

use super::{flag, number, text};
use crate::protocol::{Event as UiEvent, Prop, answer};
use crate::tree::NodeId;
use crate::{EffectUi, HostState, key_of};

/// The key the app names the main window by.
pub(crate) const MAIN: &str = "main";

/// A `window` element's options.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Spec {
    title: String,
    size: (f32, f32),
    min: Option<(f32, f32)>,
    max: Option<(f32, f32)>,
    position: Option<(f64, f64)>,
    always_on_top: bool,
    full_screen: bool,
    maximized: bool,
    resizable: bool,
    decorations: bool,
    transparent: bool,
    backdrop: WindowBackdrop,
    scheme: ColorScheme,
    keep_awake: bool,
    aspect: Option<(f32, f32)>,
    exclude_capture: bool,
    click_through: bool,
    represented_file: Option<String>,
    document_edited: bool,
    skip_taskbar: bool,
    tabbing: Option<String>,
    tabbing_mode: Option<MacTabbingMode>,
    /// The frame's top-left and size, title bar and borders included.
    outer_frame: Option<(f64, f64, f32, f32)>,
    animated_paused: bool,
    opacity: Option<f32>,
    /// The content frame `[x, y, width, height]` it moves and resizes to on `spring`.
    frame: Option<[f32; 4]>,
    /// What opacity and frame changes move on; `None` lands them at once.
    spring: Option<Spring>,
    view: ViewFlags,
}

/// What a window's view asks of Rune on every run.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct ViewFlags {
    keyboard_focus_only: bool,
    no_focus_rescue: bool,
    disabled_cursor: Option<Cursor>,
}

impl ViewFlags {
    pub(crate) fn ask<S>(self, cx: &mut Cx<S>) {
        if self.keyboard_focus_only {
            cx.keyboard_focus_only();
        }
        if self.no_focus_rescue {
            cx.no_focus_rescue();
        }
        if let Some(cursor) = self.disabled_cursor {
            cx.disabled_cursor(cursor);
        }
    }
}

fn pair(v: &Data, w: &str, h: &str) -> Option<(f32, f32)> {
    Some((number(v, w)? as f32, number(v, h)? as f32))
}

fn backdrop(s: Option<&str>) -> Option<WindowBackdrop> {
    Some(match s? {
        "none" => WindowBackdrop::None,
        "mica" => WindowBackdrop::Mica,
        "micaAlt" => WindowBackdrop::MicaAlt,
        "acrylic" => WindowBackdrop::Acrylic,
        "blur" => WindowBackdrop::Blur,
        _ => return None,
    })
}

fn tabbing_mode(s: Option<&str>) -> Option<MacTabbingMode> {
    Some(match s? {
        "automatic" => MacTabbingMode::Automatic,
        "preferred" => MacTabbingMode::Preferred,
        "disallowed" => MacTabbingMode::Disallowed,
        _ => return None,
    })
}

/// `{ x, y, width, height }`.
fn frame(f: &Data) -> Option<(f64, f64, f32, f32)> {
    let (w, h) = pair(f, "width", "height").filter(|(w, h)| *w >= 0.0 && *h >= 0.0)?;
    Some((number(f, "x")?, number(f, "y")?, w, h))
}

/// `"instant"`, or `"<secs>[:<bounce>]"`; Rune's default spring without one.
fn spring(v: Option<&Data>) -> Result<Option<Spring>, String> {
    match v {
        None | Some(Data::Nil) => Ok(Some(rune::tok::motion::DEFAULT)),
        Some(Data::Str(s)) if &**s == "instant" => Ok(None),
        Some(Data::Str(s)) => crate::style::values::spring(s).map(Some),
        Some(other) => Err(format!("`window.spring` can't be {}", other.kind())),
    }
}

fn scheme(s: Option<&str>) -> Option<ColorScheme> {
    Some(match s? {
        "system" => ColorScheme::System,
        "light" => ColorScheme::Light,
        "dark" => ColorScheme::Dark,
        _ => return None,
    })
}

pub(crate) fn parse(v: &Data) -> Spec {
    Spec {
        title: text(v, "title").unwrap_or_default().to_owned(),
        size: pair(v, "width", "height").unwrap_or((480.0, 360.0)),
        min: pair(v, "minWidth", "minHeight"),
        max: pair(v, "maxWidth", "maxHeight"),
        position: number(v, "x").zip(number(v, "y")),
        always_on_top: flag(v, "alwaysOnTop").unwrap_or(false),
        full_screen: flag(v, "fullScreen").unwrap_or(false),
        maximized: flag(v, "maximized").unwrap_or(false),
        resizable: flag(v, "resizable").unwrap_or(true),
        decorations: flag(v, "decorations").unwrap_or(true),
        transparent: flag(v, "transparent").unwrap_or(false),
        backdrop: backdrop(text(v, "backdrop")).unwrap_or_default(),
        scheme: scheme(text(v, "colorScheme")).unwrap_or_default(),
        keep_awake: flag(v, "keepAwake").unwrap_or(false),
        aspect: aspect(v),
        exclude_capture: flag(v, "excludeFromCapture").unwrap_or(false),
        click_through: flag(v, "clickThrough").unwrap_or(false),
        represented_file: text(v, "representedFile").map(str::to_owned),
        document_edited: flag(v, "documentEdited").unwrap_or(false),
        skip_taskbar: flag(v, "skipTaskbar").unwrap_or(false),
        tabbing: text(v, "tabbingIdentifier").map(str::to_owned),
        tabbing_mode: tabbing_mode(text(v, "tabbingMode")),
        outer_frame: v.get("outerFrame").and_then(frame),
        animated_paused: flag(v, "pauseAnimatedImages").unwrap_or(false),
        opacity: number(v, "opacity").map(|o| o as f32),
        frame: v.get("frame").and_then(frame).map(|(x, y, w, h)| [x as f32, y as f32, w, h]),
        spring: spring(v.get("spring")).unwrap_or(Some(rune::tok::motion::DEFAULT)),
        view: ViewFlags {
            keyboard_focus_only: flag(v, "keyboardFocusOnly").unwrap_or(false),
            no_focus_rescue: flag(v, "noFocusRescue").unwrap_or(false),
            disabled_cursor: text(v, "disabledCursor").and_then(crate::style::cursor),
        },
    }
}

/// `aspectRatio: [width, height]`, or nothing for a free one.
fn aspect(v: &Data) -> Option<(f32, f32)> {
    match v.get("aspectRatio") {
        Some(Data::List(l)) if l.len() == 2 => Some((l[0].as_f32()?, l[1].as_f32()?)).filter(|(w, h)| *w > 0.0 && *h > 0.0),
        _ => None,
    }
}

/// Validates a `window` prop or a `windowUpdate` patch.
pub(crate) fn check(v: &Data) -> Result<(), String> {
    let Data::Map(fields) = v else { return Err(format!("`window` must be an object, got {}", v.kind())) };
    for (k, v) in fields {
        let fits = match &**k {
            "window" | "title" => matches!(v, Data::Str(_)),
            "width" | "height" | "minWidth" | "minHeight" | "maxWidth" | "maxHeight" => {
                matches!(v, Data::Num(n) if n.is_finite() && *n >= 0.0)
            }
            "x" | "y" => matches!(v, Data::Num(n) if n.is_finite()),
            "alwaysOnTop" | "fullScreen" | "maximized" | "resizable" | "decorations" | "transparent" | "keepAwake" | "center"
            | "excludeFromCapture" | "clickThrough" | "documentEdited" | "skipTaskbar" | "pauseAnimatedImages" | "keyboardFocusOnly"
            | "noFocusRescue" => matches!(v, Data::Bool(_)),
            "disabledCursor" => v.as_str().and_then(crate::style::cursor).is_some(),
            "representedFile" | "tabbingIdentifier" => matches!(v, Data::Str(_)),
            "tabbingMode" => tabbing_mode(v.as_str()).is_some(),
            "outerFrame" | "frame" => frame(v).is_some(),
            "opacity" => matches!(v, Data::Num(n) if n.is_finite()),
            "spring" => {
                spring(Some(v))?;
                true
            }
            "aspectRatio" => matches!(v, Data::List(l) if l.len() == 2 && l.iter().all(|n| n.as_f32().is_some_and(|n| n > 0.0))),
            "backdrop" => backdrop(v.as_str()).is_some(),
            "colorScheme" => scheme(v.as_str()).is_some(),
            _ => return Err(format!("`window` has no option `{k}`")),
        };
        if !fits && !matches!(v, Data::Nil) {
            return Err(format!("`window.{k}` can't be {}", v.kind()));
        }
    }
    Ok(())
}

/// One change to a window. Some need the window's own turn (its `Tx`), the rest go through
/// its handle from anywhere.
#[derive(Clone, Debug)]
pub(crate) enum Op {
    Title(String),
    Size(f32, f32),
    Limits(Option<(f32, f32)>, Option<(f32, f32)>),
    Position(f64, f64),
    Center,
    AlwaysOnTop(bool),
    FullScreen(bool),
    Maximized(bool),
    Minimize,
    Backdrop(WindowBackdrop),
    Scheme(ColorScheme),
    KeepAwake(bool),
    Focus,
    Close,
    Badge(rune::Taskbar),
    Aspect(Option<(f32, f32)>),
    ExcludeCapture(bool),
    ClickThrough(bool),
    RepresentedFile(Option<String>),
    DocumentEdited(bool),
    /// `None` stops asking.
    Attention(Option<rune::Attention>),
    Transparent(bool),
    OuterFrame(f64, f64, f32, f32),
    Zoom,
    AnimatedImagesPaused(bool),
    Opacity(f32, Option<Spring>),
    Frame([f32; 4], Option<Spring>),
    /// The window follows the pointer until the button comes up, moving it or, from an edge,
    /// resizing it.
    Drag(Option<ResizeEdge>),
    Cursor(Option<Cursor>),
    KeyboardFocusOnly(bool),
    NoFocusRescue(bool),
    DisabledCursor(Option<Cursor>),
}

fn diff(from: &Spec, to: &Spec) -> Vec<Op> {
    let moved = to.position.filter(|p| Some(*p) != from.position);
    [
        (from.title != to.title).then(|| Op::Title(to.title.clone())),
        (from.size != to.size).then_some(Op::Size(to.size.0, to.size.1)),
        ((from.min, from.max) != (to.min, to.max)).then_some(Op::Limits(to.min, to.max)),
        moved.map(|(x, y)| Op::Position(x, y)),
        (from.always_on_top != to.always_on_top).then_some(Op::AlwaysOnTop(to.always_on_top)),
        (from.full_screen != to.full_screen).then_some(Op::FullScreen(to.full_screen)),
        (from.maximized != to.maximized).then_some(Op::Maximized(to.maximized)),
        (from.backdrop != to.backdrop).then_some(Op::Backdrop(to.backdrop)),
        (from.scheme != to.scheme).then_some(Op::Scheme(to.scheme)),
        (from.keep_awake != to.keep_awake).then_some(Op::KeepAwake(to.keep_awake)),
        (from.aspect != to.aspect).then_some(Op::Aspect(to.aspect)),
        (from.exclude_capture != to.exclude_capture).then_some(Op::ExcludeCapture(to.exclude_capture)),
        (from.click_through != to.click_through).then_some(Op::ClickThrough(to.click_through)),
        (from.represented_file != to.represented_file).then(|| Op::RepresentedFile(to.represented_file.clone())),
        (from.document_edited != to.document_edited).then_some(Op::DocumentEdited(to.document_edited)),
        (from.transparent != to.transparent).then_some(Op::Transparent(to.transparent)),
        to.outer_frame.filter(|f| Some(*f) != from.outer_frame).map(|(x, y, w, h)| Op::OuterFrame(x, y, w, h)),
        (from.animated_paused != to.animated_paused).then_some(Op::AnimatedImagesPaused(to.animated_paused)),
        to.opacity.filter(|o| Some(*o) != from.opacity).map(|o| Op::Opacity(o, to.spring)),
        to.frame.filter(|f| Some(*f) != from.frame).map(|f| Op::Frame(f, to.spring)),
        (from.view.keyboard_focus_only != to.view.keyboard_focus_only).then_some(Op::KeyboardFocusOnly(to.view.keyboard_focus_only)),
        (from.view.no_focus_rescue != to.view.no_focus_rescue).then_some(Op::NoFocusRescue(to.view.no_focus_rescue)),
        (from.view.disabled_cursor != to.view.disabled_cursor).then_some(Op::DisabledCursor(to.view.disabled_cursor)),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// The changes a `windowUpdate` names: only the options it carries.
pub(crate) fn patch(args: &Data) -> Vec<Op> {
    let spec = parse(args);
    let has = |k: &str| !matches!(args.get(k), None | Some(Data::Nil));
    let mut ops = Vec::new();
    if has("title") {
        ops.push(Op::Title(spec.title.clone()));
    }
    if has("width") && has("height") {
        ops.push(Op::Size(spec.size.0, spec.size.1));
    }
    if ["minWidth", "minHeight", "maxWidth", "maxHeight"].iter().any(|k| has(k)) {
        ops.push(Op::Limits(spec.min, spec.max));
    }
    if let Some((x, y)) = spec.position {
        ops.push(Op::Position(x, y));
    } else if flag(args, "center") == Some(true) {
        ops.push(Op::Center);
    }
    let flags = [
        ("alwaysOnTop", Op::AlwaysOnTop(spec.always_on_top)),
        ("fullScreen", Op::FullScreen(spec.full_screen)),
        ("maximized", Op::Maximized(spec.maximized)),
        ("keepAwake", Op::KeepAwake(spec.keep_awake)),
        ("excludeFromCapture", Op::ExcludeCapture(spec.exclude_capture)),
        ("clickThrough", Op::ClickThrough(spec.click_through)),
        ("documentEdited", Op::DocumentEdited(spec.document_edited)),
        ("transparent", Op::Transparent(spec.transparent)),
        ("pauseAnimatedImages", Op::AnimatedImagesPaused(spec.animated_paused)),
        ("keyboardFocusOnly", Op::KeyboardFocusOnly(spec.view.keyboard_focus_only)),
        ("noFocusRescue", Op::NoFocusRescue(spec.view.no_focus_rescue)),
    ];
    ops.extend(flags.into_iter().filter(|(k, _)| has(k)).map(|(_, op)| op));
    if has("backdrop") {
        ops.push(Op::Backdrop(spec.backdrop));
    }
    if has("colorScheme") {
        ops.push(Op::Scheme(spec.scheme));
    }
    // `null` clears these three.
    if args.get("aspectRatio").is_some() {
        ops.push(Op::Aspect(spec.aspect));
    }
    if args.get("representedFile").is_some() {
        ops.push(Op::RepresentedFile(spec.represented_file));
    }
    if args.get("disabledCursor").is_some() {
        ops.push(Op::DisabledCursor(spec.view.disabled_cursor));
    }
    if let Some((x, y, w, h)) = spec.outer_frame {
        ops.push(Op::OuterFrame(x, y, w, h));
    }
    ops.extend(spec.opacity.map(|o| Op::Opacity(o, spec.spring)));
    ops.extend(spec.frame.map(|f| Op::Frame(f, spec.spring)));
    ops
}

/// A `window` element's native window.
pub(crate) enum State {
    Open { handle: WindowHandle },
    /// Closed by the person or the system; the element stays until the app drops it.
    Closed,
}

pub(crate) enum Event {
    Changed(Vec<Op>),
    UserClosed,
    Removed,
}

pub(crate) enum Effect {
    Apply(Vec<Op>),
    Close(WindowHandle),
    /// Tell the app the window closed.
    Report,
}

pub(crate) fn step(state: &mut State, event: Event) -> Effects<Effect> {
    match (std::mem::replace(state, State::Closed), event) {
        (State::Open { handle }, Event::Changed(ops)) => {
            *state = State::Open { handle };
            if ops.is_empty() { Effects::none() } else { Effects::one(Effect::Apply(ops)) }
        }
        (State::Open { .. }, Event::UserClosed) => Effects::one(Effect::Report),
        (State::Open { handle }, Event::Removed) => Effects::one(Effect::Close(handle)),
        (State::Closed, _) => Effects::none(),
    }
}

struct Entry {
    node: NodeId,
    key: String,
    spec: Spec,
    state: State,
}

#[derive(Clone, Copy, PartialEq)]
struct Seen {
    size: [f32; 2],
    scale: f32,
}

#[derive(Default)]
pub(crate) struct Windows {
    entries: Vec<Entry>,
    /// Changes waiting for their window's turn, by key.
    ops: HashMap<String, Vec<Op>>,
    /// What views saw, by window node, and the `window` events that came of it.
    seen: RefCell<HashMap<NodeId, Seen>>,
    events: RefCell<Vec<(NodeId, Data)>>,
    /// What each window's view asks of Rune, by key, and whether that changed since the last poll.
    views: HashMap<String, ViewFlags>,
    restyled: bool,
}

impl Windows {
    pub(crate) fn view_flags(&self, key: &str) -> ViewFlags {
        self.views.get(key).copied().unwrap_or_default()
    }

    /// Whether a view flag changed, so the views run again.
    pub(crate) fn take_restyled(&mut self) -> bool {
        std::mem::take(&mut self.restyled)
    }

    pub(crate) fn restyle(&mut self) {
        self.restyled = true;
    }

    fn set_view(&mut self, key: &str, set: impl FnOnce(&mut ViewFlags)) {
        let flags = self.views.entry(key.to_owned()).or_default();
        let before = *flags;
        set(flags);
        self.restyled |= *flags != before;
    }

    pub(crate) fn node_of(&self, key: &str) -> Option<NodeId> {
        self.entries.iter().find(|e| e.key == key).map(|e| e.node)
    }

    pub(crate) fn handle(&self, key: &str) -> Option<WindowHandle> {
        if key == MAIN {
            return super::hooks::main_window();
        }
        self.entries.iter().find(|e| e.key == key).and_then(|e| match &e.state {
            State::Open { handle } => Some(handle.clone()),
            State::Closed => None,
        })
    }

    /// The key of the window `tx` runs in.
    fn here(&self, tx: &Tx) -> String {
        tx.window_key().filter(|k| self.node_of(k).is_some()).unwrap_or(MAIN).to_owned()
    }

    /// Applies what a handle can do now and keeps the rest for the window's own turn.
    pub(crate) fn queue(&mut self, key: &str, ops: Vec<Op>) {
        let handle = self.handle(key);
        let mut later = Vec::new();
        for op in ops {
            match (&handle, op) {
                (Some(h), Op::Focus) => h.focus(),
                (Some(h), Op::AlwaysOnTop(on)) => h.set_always_on_top(on),
                (Some(h), Op::Position(x, y)) => h.set_logical_position((x, y)),
                (Some(h), Op::Size(w, hh)) => h.resize((w, hh)),
                (Some(h), Op::Limits(min, max)) => h.set_size_limits(min, max),
                (Some(h), Op::Center) => h.center(),
                (Some(h), Op::Backdrop(b)) => h.set_window_backdrop(b),
                (Some(h), Op::Scheme(s)) => h.set_color_scheme(s),
                (Some(h), Op::KeepAwake(on)) => h.set_keep_awake(on),
                (Some(h), Op::Close) => h.close(),
                (Some(h), Op::Badge(t)) => h.set_taskbar(t),
                (Some(h), Op::Aspect(ratio)) => h.set_aspect_ratio(ratio),
                (Some(h), Op::ExcludeCapture(on)) => h.set_exclude_from_capture(on),
                (Some(h), Op::ClickThrough(on)) => {
                    if let Err(e) = h.set_click_through(on) {
                        crate::js::warn(&format!("window `{key}` can't let clicks through: {e}"));
                    }
                }
                (Some(h), Op::Attention(level)) => h.request_attention(level),
                (Some(h), Op::Transparent(on)) => h.set_transparent(on),
                (Some(h), Op::OuterFrame(x, y, w, hh)) => h.set_outer_frame((x, y), (w, hh)),
                (Some(h), Op::Zoom) => h.zoom(),
                (Some(h), Op::Opacity(o, spring)) => h.set_opacity(o, spring),
                (Some(h), Op::Frame(f, spring)) => h.set_frame(f, spring),
                (_, Op::KeyboardFocusOnly(on)) => self.set_view(key, |v| v.keyboard_focus_only = on),
                (_, Op::NoFocusRescue(on)) => self.set_view(key, |v| v.no_focus_rescue = on),
                (_, Op::DisabledCursor(cursor)) => self.set_view(key, |v| v.disabled_cursor = cursor),
                (_, op) => later.push(op),
            }
        }
        if !later.is_empty() {
            self.ops.entry(key.to_owned()).or_default().extend(later);
        }
    }

    pub(crate) fn take_events(&mut self) -> Vec<(NodeId, Data)> {
        self.events.take()
    }

    /// Notes a window's size and scale as its view saw them, and queues `window` events for
    /// what changed.
    pub(crate) fn observe(&self, node: NodeId, size: [f32; 2], scale: f32) -> bool {
        let now = Seen { size, scale };
        let before = self.seen.borrow_mut().insert(node, now);
        if before == Some(now) {
            return false;
        }
        let window = Data::str(self.entries.iter().find(|e| e.node == node).map_or("", |e| e.key.as_str()));
        let mut events = self.events.borrow_mut();
        if before.is_none_or(|b| b.size != size) {
            let [w, h] = size;
            let fields = [("type", Data::str("resize")), ("width", Data::Num(w.into())), ("height", Data::Num(h.into()))];
            events.push((node, Data::map(fields.into_iter().chain([("window", window.clone())]))));
        }
        if before.is_none_or(|b| b.scale != scale) {
            events.push((node, Data::map([("type", Data::str("scale")), ("scale", Data::Num(scale.into())), ("window", window)])));
        }
        true
    }
}

/// Opens a window for each shown `window` element that has none, and closes those whose
/// element went away or hid.
pub(crate) fn sync(ui: &mut EffectUi, tx: &mut Tx) {
    let shown: Vec<(NodeId, String, Spec)> = {
        let tree = ui.bridge.tree.borrow();
        tree.windows()
            .filter(|&id| tree.is_shown(id))
            .filter_map(|id| {
                let n = tree.get(id)?;
                Some((id, key_of(n, id), parse(n.prop(Prop::Window).unwrap_or(&Data::Nil))))
            })
            .collect()
    };
    let attach = ui.system.attach_table();
    let w = &mut ui.system.windows;
    let mut closing = Vec::new();
    w.entries.retain_mut(|e| {
        if shown.iter().any(|(id, ..)| *id == e.node) {
            return true;
        }
        closing.extend(step(&mut e.state, Event::Removed));
        w.seen.borrow_mut().remove(&e.node);
        w.views.remove(&e.key);
        false
    });
    for effect in closing {
        if let Effect::Close(handle) = effect {
            handle.close();
        }
    }
    for (node, key, spec) in shown {
        if let Some(e) = w.entries.iter_mut().find(|e| e.node == node) {
            let effects = step(&mut e.state, Event::Changed(diff(&e.spec, &spec)));
            e.spec = spec;
            let key = e.key.clone();
            for effect in effects {
                if let Effect::Apply(ops) = effect {
                    w.queue(&key, ops);
                }
            }
            continue;
        }
        if key == MAIN || w.node_of(&key).is_some() {
            crate::js::warn(&format!("window `{key}` is open already"));
            continue;
        }
        let Some(attach) = attach else { continue };
        let handle = (attach.open)(tx, &key, &spec);
        let mut first: Vec<Op> = [
            (spec.full_screen, Op::FullScreen(true)),
            (spec.maximized, Op::Maximized(true)),
            (spec.aspect.is_some(), Op::Aspect(spec.aspect)),
            (spec.exclude_capture, Op::ExcludeCapture(true)),
            (spec.represented_file.is_some(), Op::RepresentedFile(spec.represented_file.clone())),
            (spec.document_edited, Op::DocumentEdited(true)),
            (spec.animated_paused, Op::AnimatedImagesPaused(true)),
            (spec.view.keyboard_focus_only, Op::KeyboardFocusOnly(true)),
            (spec.view.no_focus_rescue, Op::NoFocusRescue(true)),
            (spec.view.disabled_cursor.is_some(), Op::DisabledCursor(spec.view.disabled_cursor)),
        ]
        .into_iter()
        .filter_map(|(on, op)| on.then_some(op))
        .collect();
        first.extend(spec.outer_frame.map(|(x, y, w, h)| Op::OuterFrame(x, y, w, h)));
        first.extend(spec.opacity.map(|o| Op::Opacity(o, None)));
        first.extend(spec.frame.map(|f| Op::Frame(f, None)));
        w.entries.push(Entry { node, key: key.clone(), spec, state: State::Open { handle } });
        if !first.is_empty() {
            w.queue(&key, first);
        }
    }
}

/// Carries out the changes waiting for the window `tx` runs in.
pub(crate) fn apply(ui: &mut EffectUi, tx: &mut Tx) {
    let here = ui.system.windows.here(tx);
    let Some(ops) = ui.system.windows.ops.remove(&here) else { return };
    for op in ops {
        match op {
            Op::Title(t) => tx.set_title(t),
            Op::FullScreen(on) => tx.set_full_screen(on),
            Op::Maximized(on) => {
                if tx.window_maximized() != on {
                    tx.toggle_maximized();
                }
            }
            Op::Minimize => tx.minimize(),
            Op::Size(w, h) => tx.resize_window((w, h)),
            Op::Limits(min, max) => tx.set_window_size_limits(min, max),
            Op::Center => tx.center_window(),
            Op::Backdrop(b) => tx.set_window_backdrop(b),
            Op::Scheme(s) => tx.set_color_scheme(s),
            Op::KeepAwake(on) => tx.set_keep_awake(on),
            Op::Close => tx.close_window(),
            Op::Aspect(ratio) => tx.set_window_aspect_ratio(ratio),
            Op::RepresentedFile(path) => tx.set_represented_file(path.map(std::path::PathBuf::from)),
            Op::DocumentEdited(on) => tx.set_document_edited(on),
            Op::Transparent(on) => tx.set_window_transparent(on),
            Op::AnimatedImagesPaused(paused) => tx.set_animated_images_paused(paused),
            // Without a handle (a headless run) they move on this change's own spring.
            Op::Opacity(o, _) => tx.set_window_opacity(o),
            Op::Frame(f, _) => tx.set_window_frame(f),
            Op::Drag(None) => tx.drag_window(),
            Op::Drag(Some(edge)) => tx.drag_resize_window(edge),
            Op::Cursor(cursor) => tx.set_cursor(cursor),
            // `queue` keeps these for the window's view.
            Op::KeyboardFocusOnly(_) | Op::NoFocusRescue(_) | Op::DisabledCursor(_) => {}
            // Only a handle can do these; the main window has none in a headless run.
            Op::Focus
            | Op::AlwaysOnTop(_)
            | Op::Position(..)
            | Op::Badge(_)
            | Op::ExcludeCapture(_)
            | Op::ClickThrough(_)
            | Op::Attention(_)
            | Op::OuterFrame(..)
            | Op::Zoom => {}
        }
    }
}

pub(crate) fn placement_data(p: &WindowPlacement) -> Data {
    let n = |v: f64| Data::Num(v);
    Data::map([
        ("x", n(p.position.0.into())),
        ("y", n(p.position.1.into())),
        ("width", n(f64::from(p.content_size.0) / p.scale)),
        ("height", n(f64::from(p.content_size.1) / p.scale)),
        ("scale", n(p.scale)),
        ("maximized", Data::Bool(p.maximized)),
        ("minimized", Data::Bool(p.minimized)),
        ("fullScreen", Data::Bool(p.full_screen)),
    ])
}

pub(crate) fn open<S: HostState>(tx: &mut Tx, key: &str, spec: &Spec) -> WindowHandle {
    let mut options = rune::WindowOptions::default()
        .transparent(spec.transparent)
        .borderless(!spec.decorations)
        .always_on_top(spec.always_on_top)
        .click_through(spec.click_through)
        .resizable(spec.resizable);
    options.min_size = spec.min;
    options.max_size = spec.max;
    let mac = |m: MacWindowOptions| {
        let m = match &spec.tabbing {
            Some(id) => m.tabbing_identifier(id.as_str()),
            None => m,
        };
        match spec.tabbing_mode {
            Some(mode) => m.tabbing_mode(mode),
            None => m,
        }
    };
    let options = options.macos(mac).windows(|w| w.skip_taskbar(spec.skip_taskbar));
    let window = SharedWindowSpec::new(key, spec.title.as_str(), spec.size, view::<S>)
        .options(options)
        .color_scheme(spec.scheme)
        .window_backdrop(spec.backdrop)
        .poll(poll::<S>)
        .on_key(on_key::<S>)
        .on_focus(on_focus::<S>)
        .on_close_request(close_request::<S>)
        .on_close(on_close::<S>)
        .on_placement(placement::<S>)
        .on_frame_landed(super::hooks::frame_landed::<S>);
    let window = match spec.position {
        Some(p) => window.logical_position(p),
        None => window.centered(),
    };
    let handle = tx.open_shared_window(window);
    if spec.keep_awake {
        handle.set_keep_awake(true);
    }
    handle
}

fn view<S: HostState>(s: &S, cx: &mut Cx<S>) -> El {
    s.effect_ui().window_view(cx)
}

fn poll<S: HostState>(s: &mut S, now: f64, tx: &mut Tx) -> bool {
    s.effect_ui_mut().poll(now, tx)
}

fn on_key<S: HostState>(s: &mut S, ev: &rune::KeyEvent, tx: &mut Tx) -> bool {
    s.effect_ui_mut().global_key(ev, tx)
}

pub(crate) fn on_focus<S: HostState>(s: &mut S, focused: bool, tx: &mut Tx) {
    s.effect_ui_mut().window_event(Data::map([("type", Data::str("focus")), ("focused", Data::Bool(focused))]), tx);
}

pub(crate) fn close_request<S: HostState>(s: &mut S, tx: &mut Tx) -> CloseResponse {
    let answer = s.effect_ui_mut().window_event(Data::map([("type", Data::str("closerequest"))]), tx);
    if answer & answer::PREVENTED != 0 { CloseResponse::Defer } else { CloseResponse::Close }
}

fn on_close<S: HostState>(s: &mut S, tx: &mut Tx) {
    let ui = s.effect_ui_mut();
    let Some(key) = tx.window_key().map(str::to_owned) else { return };
    let Some(e) = ui.system.windows.entries.iter_mut().find(|e| e.key == key) else { return };
    let node = e.node;
    if step(&mut e.state, Event::UserClosed).into_iter().any(|effect| matches!(effect, Effect::Report)) {
        ui.system.windows.seen.borrow_mut().remove(&node);
        ui.window_event(Data::map([("type", Data::str("close"))]), tx);
    }
}

pub(crate) fn placement<S: HostState>(s: &mut S, p: WindowPlacement, tx: &mut Tx) -> bool {
    let Data::Map(mut fields) = placement_data(&p) else { return false };
    fields.insert(0, ("type".into(), Data::str("placement")));
    s.effect_ui_mut().window_event(Data::Map(fields), tx);
    false
}

impl EffectUi {
    /// Sends a `window` event for the window `tx` runs in: to its `window` element, or to the
    /// app's listeners for the main window.
    pub(crate) fn window_event(&mut self, payload: Data, tx: &mut Tx) -> u32 {
        let here = self.system.windows.here(tx);
        let Data::Map(mut fields) = payload else { return 0 };
        fields.push(("window".into(), Data::str(&here)));
        match self.system.windows.node_of(&here) {
            Some(node) if self.wants(node, UiEvent::Window) => self.dispatch(node, UiEvent::Window, Data::Map(fields), tx),
            Some(_) => 0,
            None => self.emit("window", Data::Map(fields), tx),
        }
    }

    pub(crate) fn window_view<S: HostState>(&self, cx: &mut Cx<S>) -> El {
        let Some(node) = cx.window_key().and_then(|k| self.system.windows.node_of(k)) else { return rune::el() };
        let flags = cx.window_key().map(|k| self.system.windows.view_flags(k)).unwrap_or_default();
        flags.ask(cx);
        let env = self.env(cx);
        if let Some(e) = &self.error {
            return crate::error_card(e, &env);
        }
        let root_key = self.bridge.tree.borrow().get(node).map(|n| key_of(n, node)).unwrap_or_default();
        let size = cx.layout_size(&root_key).unwrap_or_else(|| cx.window_size().into());
        if self.system.windows.observe(node, size, cx.env().scale)
            && let Some(w) = &self.waker
        {
            w();
        }
        crate::render::surface::<S>(self, &env, node, self.state_of::<S>())
    }
}
