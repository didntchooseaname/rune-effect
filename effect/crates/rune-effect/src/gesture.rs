//! Drags Rune runs itself for an element with a `gesture` prop, telling the app at the points
//! that change something (a press, a new step, the end) instead of at every pointer move.

use std::collections::HashMap;

use rune::machine::Effects;
use rune::{Drag, Phase, Tx};
use rune_effect_js::Data;

use crate::protocol::{Event, Prop};
use crate::tree::NodeId;
use crate::{EffectUi, HostState};

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Axis {
    X,
    Y,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Kind {
    /// A slider's control: the point under the pointer, in `steps` parts of the element.
    Steps { axis: Axis, steps: f32 },
    /// A sorted row: the travel, in units of the row's own size.
    Unit { axis: Axis, slop: f32 },
    /// A swiped panel: its translate follows the travel, clamped.
    Follow { axis: Axis, min: f32, max: f32, slop: f32 },
    /// A scrollbar thumb: the travel scrolls a viewport.
    Scroll { axis: Axis, viewport: String, ratio: f32 },
}

pub(crate) fn kind(v: &Data) -> Option<Kind> {
    let num = |k: &str| match v.get(k) {
        Some(Data::Num(n)) if !n.is_nan() => Some(*n as f32),
        _ => None,
    };
    let axis = if v.get("axis").and_then(Data::as_str) == Some("y") { Axis::Y } else { Axis::X };
    let slop = num("slop").unwrap_or(4.0).max(0.0);
    if let Some(steps) = num("steps").filter(|n| *n > 0.0) {
        return Some(Kind::Steps { axis, steps });
    }
    if v.get("unit") == Some(&Data::Bool(true)) {
        return Some(Kind::Unit { axis, slop });
    }
    if let Some(Data::List(l)) = v.get("follow")
        && let (Some(Data::Num(min)), Some(Data::Num(max))) = (l.first(), l.get(1))
    {
        return Some(Kind::Follow { axis, min: *min as f32, max: *max as f32, slop });
    }
    let viewport = v.get("scroll").and_then(Data::as_str)?;
    Some(Kind::Scroll { axis, viewport: viewport.to_owned(), ratio: num("ratio").unwrap_or(1.0) })
}

/// Whether the gesture `v` moves its element's translate.
pub(crate) fn follows(v: &Data) -> bool {
    matches!(kind(v), Some(Kind::Follow { .. }))
}

/// One drag of a gesture.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) enum State {
    #[default]
    Idle,
    /// Pressed, and not yet past the slop.
    Pressed { grab: [f32; 2] },
    /// The app last heard of step `at`.
    Moving { at: i64, grab: [f32; 2] },
}

/// Where the pointer is on the element, and how far it travelled since the press.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) struct Point {
    pub(crate) x: f32,
    pub(crate) y: f32,
    pub(crate) w: f32,
    pub(crate) h: f32,
    pub(crate) dx: f32,
    pub(crate) dy: f32,
    pub(crate) rtl: bool,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Input {
    /// `grab`: where the scrolled viewport stood.
    Down { at: Point, grab: [f32; 2] },
    Move(Point),
    Up,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Effect {
    /// The app hears this phase of the drag.
    Report,
    Follow([f32; 2]),
    ScrollTo([f32; 2]),
}

fn along(axis: Axis, x: f32, y: f32) -> f32 {
    match axis {
        Axis::X => x,
        Axis::Y => y,
    }
}

fn on(axis: Axis, n: f32) -> [f32; 2] {
    match axis {
        Axis::X => [n, 0.0],
        Axis::Y => [0.0, n],
    }
}

/// The step of a slider's control under the pointer.
fn step_under(axis: Axis, steps: f32, p: Point) -> i64 {
    let fraction = match axis {
        Axis::X if p.rtl => 1.0 - p.x / p.w.max(1.0),
        Axis::X => p.x / p.w.max(1.0),
        Axis::Y => 1.0 - p.y / p.h.max(1.0),
    };
    (fraction.clamp(0.0, 1.0) * steps).round() as i64
}

pub(crate) fn step(kind: &Kind, state: &mut State, input: Input) -> Effects<Effect> {
    match (*state, input) {
        (_, Input::Down { at, grab }) => {
            *state = match kind {
                Kind::Steps { axis, steps } => State::Moving { at: step_under(*axis, *steps, at), grab },
                _ => State::Pressed { grab },
            };
            Effects::one(Effect::Report)
        }
        (State::Idle, _) => Effects::none(),
        (_, Input::Up) => {
            *state = State::Idle;
            match kind {
                Kind::Follow { .. } => Effects::two(Effect::Follow([0.0, 0.0]), Effect::Report),
                _ => Effects::one(Effect::Report),
            }
        }
        (State::Pressed { grab } | State::Moving { grab, .. }, Input::Move(p)) => {
            let travel = |axis| along(axis, p.dx, p.dy);
            let last = match *state {
                State::Moving { at, .. } => Some(at),
                _ => None,
            };
            let mut effects = Effects::none();
            let at = match kind {
                Kind::Steps { axis, steps } => Some(step_under(*axis, *steps, p)),
                Kind::Unit { axis, slop } => {
                    let t = travel(*axis);
                    (last.is_some() || t.abs() >= *slop).then(|| (t / along(*axis, p.w, p.h).max(1.0)).round() as i64)
                }
                Kind::Follow { axis, min, max, slop } => {
                    let t = travel(*axis).clamp(*min, (*max).max(*min));
                    effects.push(Effect::Follow(on(*axis, t)));
                    // Only the first move past the slop reaches the app.
                    (last.is_some() || t.abs() >= *slop).then_some(0)
                }
                Kind::Scroll { axis, ratio, .. } => {
                    let to = on(*axis, travel(*axis) * ratio);
                    effects.push(Effect::ScrollTo([grab[0] + to[0], grab[1] + to[1]]));
                    None
                }
            };
            if let Some(at) = at {
                *state = State::Moving { at, grab };
                if last != Some(at) {
                    let mut out = Effects::one(Effect::Report);
                    out.extend(effects);
                    return out;
                }
            }
            effects
        }
    }
}

#[derive(Default)]
pub(crate) struct Gestures {
    states: HashMap<NodeId, State>,
    /// Where elements with a gesture sit in the window, for drags their children start.
    rects: HashMap<NodeId, [f32; 4]>,
}

impl Gestures {
    pub(crate) fn place(&mut self, id: NodeId, rect: [f32; 4]) {
        self.rects.insert(id, rect);
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.states.remove(&id);
        self.rects.remove(&id);
    }
}

fn drag_payload_at(phase: Phase, p: Point) -> Data {
    let phase = match phase {
        Phase::Down => "down",
        Phase::Move => "move",
        Phase::Up => "up",
    };
    Data::map([
        ("phase", Data::str(phase)),
        ("x", Data::Num(p.x.into())),
        ("y", Data::Num(p.y.into())),
        ("width", Data::Num(p.w.into())),
        ("height", Data::Num(p.h.into())),
        ("dx", Data::Num(p.dx.into())),
        ("dy", Data::Num(p.dy.into())),
        ("rtl", Data::Bool(p.rtl)),
    ])
}

fn point(d: &Drag) -> Point {
    Point { x: d.x, y: d.y, w: d.w, h: d.h, dx: d.dx, dy: d.dy, rtl: d.direction() == rune::Direction::Rtl }
}

/// A plain `drag`'s payload, with the pointer's velocity in points per second, the modifiers
/// held when it went down, when it happened, how an `up` ended and the device behind it.
pub(crate) fn drag_payload(d: &Drag) -> Data {
    let mut payload = drag_payload_at(d.phase, point(d));
    let ([vx, vy], mods) = (d.velocity(), d.press_mods());
    crate::pointer::extend(
        &mut payload,
        [
            ("vx", Data::Num(vx.into())),
            ("vy", Data::Num(vy.into())),
            ("shift", Data::Bool(mods.shift)),
            ("ctrl", Data::Bool(mods.ctrl)),
            ("alt", Data::Bool(mods.alt)),
            ("meta", Data::Bool(mods.logo)),
            ("mod", Data::Bool(mods.cmd)),
            ("time", Data::Num(d.time())),
            ("cancelled", Data::Bool(d.cancelled())),
            ("escaped", Data::Bool(d.escaped())),
        ],
    );
    crate::pointer::extend(&mut payload, crate::pointer::telemetry(d.pointer_kind(), d.pointer_id(), d.metrics()));
    payload
}

/// The element with a gesture that a drag on `id` (focusable, so it takes presses itself)
/// belongs to: Rune gives a drag only to the element pressed.
pub(crate) fn owner(tree: &crate::tree::Tree, id: NodeId) -> Option<NodeId> {
    let mut at = tree.get(id)?.parent;
    for _ in 0..4 {
        let p = at?;
        let n = tree.get(p)?;
        if n.events & Event::Drag.bit() != 0 && n.prop(Prop::Gesture).and_then(kind).is_some_and(|k| matches!(k, Kind::Steps { .. })) {
            return Some(p);
        }
        at = n.parent;
    }
    None
}

/// A drag that started on a child of `owner`, run as one on `owner`, whose gesture it is.
pub(crate) fn drag_through<S: HostState>(s: &mut S, owner: NodeId, d: &mut Drag, tx: &mut Tx) {
    let rect = s.effect_ui().gestures.rects.get(&owner).copied();
    let Some([x, y, w, h]) = rect else { return };
    let [px, py] = d.window_point();
    let at = Point { x: px - x, y: py - y, w, h, ..point(d) };
    run(s, owner, d.phase, at, tx);
}

/// Attaches the drag of an element with a gesture, or of a focusable child of a slider's control
/// (which takes the press itself); returns the events left for the usual handlers.
pub(crate) fn attach<S: HostState>(mut e: rune::El, tree: &crate::tree::Tree, id: NodeId, n: &crate::tree::Node) -> (rune::El, crate::protocol::EventMask) {
    let drags = n.events & Event::Drag.bit() != 0;
    if let (true, Some(k)) = (drags, n.prop(Prop::Gesture).and_then(kind)) {
        e = e.on_drag(move |s: &mut S, d: &mut Drag, tx: &mut Tx| drag(s, id, d, tx));
        // Where it sits, for drags its children start; a `layout` handler records it too.
        if matches!(k, Kind::Steps { .. }) && n.events & Event::Layout.bit() == 0 {
            e = e.on_layout_tx(move |s: &mut S, rect: [f32; 4], tx: &mut Tx| {
                s.effect_ui_mut().gestures.place(id, rect);
                tx.live_only();
            });
        }
        return (e, n.events & !Event::Drag.bit());
    }
    if !drags
        && n.prop(Prop::Focusable) == Some(&Data::Bool(true))
        && let Some(owner) = owner(tree, id)
    {
        e = e.on_drag(move |s: &mut S, d: &mut Drag, tx: &mut Tx| drag_through(s, owner, d, tx));
    }
    (e, n.events)
}

/// Runs one phase of a drag on node `id`, whose `gesture` prop says how.
pub(crate) fn drag<S: HostState>(s: &mut S, id: NodeId, d: &mut Drag, tx: &mut Tx) {
    run(s, id, d.phase, point(d), tx);
}

fn run<S: HostState>(s: &mut S, id: NodeId, phase: Phase, at: Point, tx: &mut Tx) {
    let ui = s.effect_ui_mut();
    let kind = ui.bridge.tree.borrow().get(id).and_then(|n| n.prop(Prop::Gesture)).and_then(kind);
    let Some(kind) = kind else { return };
    let input = match phase {
        Phase::Down => Input::Down { at, grab: grab(ui, &kind) },
        Phase::Move => Input::Move(at),
        Phase::Up => Input::Up,
    };
    let mut state = ui.gestures.states.remove(&id).unwrap_or_default();
    let effects = step(&kind, &mut state, input);
    if state != State::Idle {
        ui.gestures.states.insert(id, state);
    }
    let mut reported = false;
    for effect in effects {
        match effect {
            Effect::Report => {
                reported = true;
                ui.dispatch_handler(id, Event::Drag, drag_payload_at(phase, at), tx);
            }
            Effect::Follow(to) => {
                let (live, bound) = ui.bridge.lives.borrow_mut().translate(id);
                live.set(to);
                if bound {
                    ui.bridge.tree.borrow_mut().touch(id);
                    reported = true;
                }
            }
            Effect::ScrollTo([x, y]) => {
                if let Kind::Scroll { viewport, .. } = &kind {
                    tx.scroll_to_instant(viewport.clone(), x, y);
                }
            }
        }
    }
    if !reported {
        tx.live_only();
    }
}

/// Where the viewport a thumb scrolls stands as the drag starts.
fn grab(ui: &EffectUi, kind: &Kind) -> [f32; 2] {
    let Kind::Scroll { viewport, .. } = kind else { return [0.0, 0.0] };
    let tree = ui.bridge.tree.borrow();
    tree.find_key(viewport).and_then(|id| ui.scrolls.borrow().offset(id)).unwrap_or([0.0, 0.0])
}

#[cfg(test)]
#[path = "gesture_tests.rs"]
mod tests;
