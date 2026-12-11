use std::time::Duration;

use rune::{
    Drag, El, GesturePhase, MagnifyEvent, PointerEvent, PointerKind, PointerMetrics, RotateEvent, TouchEvent, TouchPhase, Tx,
};
use rune_effect_js::Data;

use crate::protocol::{Event, EventMask, Prop, answer};
use crate::style::gestures::key_actions;
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

fn num(n: f32) -> Data {
    Data::Num(n.into())
}

/// The device behind a pointer event and, when the hardware reports them, a pen's or a
/// finger's pressure, tilt and contact size.
pub(crate) fn telemetry(kind: PointerKind, id: u64, metrics: Option<PointerMetrics>) -> Vec<(&'static str, Data)> {
    let kind = match kind {
        PointerKind::Mouse => "mouse",
        PointerKind::Touch => "touch",
        PointerKind::Pen => "pen",
    };
    let mut out = vec![("pointerType", Data::str(kind)), ("pointerId", Data::Num(id as f64))];
    let Some(m) = metrics else { return out };
    if let Some(p) = m.pressure {
        out.push(("pressure", num(p)));
    }
    out.extend([("tiltX", num(m.tilt_x)), ("tiltY", num(m.tilt_y)), ("twist", num(m.twist))]);
    if let Some([w, h]) = m.contact_size {
        out.extend([("contactWidth", num(w)), ("contactHeight", num(h))]);
    }
    if let Some(p) = m.tangential_pressure {
        out.push(("tangentialPressure", num(p)));
    }
    out.extend([("eraser", Data::Bool(m.eraser)), ("barrel", Data::Bool(m.barrel))]);
    out
}

/// Adds `fields` to a map payload.
pub(crate) fn extend(payload: &mut Data, fields: impl IntoIterator<Item = (&'static str, Data)>) {
    if let Data::Map(map) = payload {
        map.extend(fields.into_iter().map(|(k, v)| (k.into(), v)));
    }
}

pub(crate) fn pointer_payload(p: &PointerEvent) -> Data {
    let mut payload = Data::map([
        ("x", num(p.x)),
        ("y", num(p.y)),
        ("width", num(p.w)),
        ("height", num(p.h)),
        ("windowX", num(p.window_x)),
        ("windowY", num(p.window_y)),
        ("pressing", Data::Bool(p.pressing)),
    ]);
    extend(&mut payload, telemetry(p.pointer_kind(), p.pointer_id(), p.metrics()));
    payload
}

fn touch_payload(t: &TouchEvent) -> Data {
    let phase = match t.phase {
        TouchPhase::Started => "started",
        TouchPhase::Moved => "moved",
        TouchPhase::Ended => "ended",
        TouchPhase::Cancelled => "cancelled",
    };
    let mut payload = Data::map([
        ("phase", Data::str(phase)),
        ("touchId", Data::Num(t.id as f64)),
        ("x", num(t.x)),
        ("y", num(t.y)),
        ("width", num(t.w)),
        ("height", num(t.h)),
        ("startX", num(t.start_x)),
        ("startY", num(t.start_y)),
        ("windowX", num(t.window_x)),
        ("windowY", num(t.window_y)),
        ("time", Data::Num(t.time)),
    ]);
    extend(&mut payload, telemetry(t.pointer_kind(), t.pointer_id(), t.metrics()));
    payload
}

fn phase(p: GesturePhase) -> Data {
    Data::str(match p {
        GesturePhase::Began => "began",
        GesturePhase::Moved => "moved",
        GesturePhase::Ended => "ended",
    })
}

fn magnify_payload(m: &MagnifyEvent) -> Data {
    Data::map([
        ("delta", num(m.delta)),
        ("x", num(m.x)),
        ("y", num(m.y)),
        ("phase", phase(m.phase)),
        ("cancelled", Data::Bool(m.cancelled)),
        ("wheel", Data::Bool(m.wheel)),
    ])
}

fn rotate_payload(r: &RotateEvent) -> Data {
    Data::map([
        ("degrees", num(r.degrees)),
        ("x", num(r.x)),
        ("y", num(r.y)),
        ("phase", phase(r.phase)),
        ("cancelled", Data::Bool(r.cancelled)),
    ])
}

fn dispatch<S: HostState>(s: &mut S, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
    s.effect_ui_mut().dispatch_handler(id, event, payload, tx)
}

/// Long presses, pressed state, raw touches, pinches and rotations, keymap actions, finished
/// animations and settled scroll snaps.
pub(crate) fn attach<S: HostState>(mut e: El, ui: &EffectUi, id: NodeId, n: &Node, mask: EventMask) -> El {
    let has = |ev: Event| mask & ev.bit() != 0;
    if has(Event::LongPress) {
        e = e.on_long_press(move |s: &mut S, p: PointerEvent, tx: &mut Tx| {
            let mut payload = pointer_payload(&p);
            extend(&mut payload, [("phase", Data::str("press"))]);
            dispatch(s, id, Event::LongPress, payload, tx);
        });
        if n.prop(Prop::LongPressDrag) == Some(&Data::Bool(true)) {
            e = e.on_long_press_drag(move |s: &mut S, d: &mut Drag, tx: &mut Tx| {
                dispatch(s, id, Event::LongPress, crate::gesture::drag_payload(d), tx);
            });
        }
        if let Some(secs) = n.prop(Prop::LongPressDelay).and_then(Data::as_f32).filter(|s| *s > 0.0 && *s <= 60.0) {
            e = e.long_press_delay(Duration::from_secs_f32(secs));
        }
    }
    if has(Event::Pressing) {
        e = e.on_pressing_change(move |s: &mut S, pressing: bool, tx: &mut Tx| {
            dispatch(s, id, Event::Pressing, Data::map([("pressing", Data::Bool(pressing))]), tx);
        });
    }
    // Preventing a started touch's default claims the finger until it ends.
    if has(Event::Touch) {
        e = e.on_touch(move |s: &mut S, t: TouchEvent, tx: &mut Tx| {
            dispatch(s, id, Event::Touch, touch_payload(&t), tx) & answer::PREVENTED != 0
        });
    }
    // Preventing a pinch's or a rotation's default takes it, a phased one until it ends. A
    // two-finger double tap (macOS smart magnify) is a `magnify` with `smart`.
    if has(Event::Magnify) {
        e = e.on_magnify(move |s: &mut S, m: MagnifyEvent, tx: &mut Tx| {
            dispatch(s, id, Event::Magnify, magnify_payload(&m), tx) & answer::PREVENTED != 0
        });
        e = e.on_smart_magnify(move |s: &mut S, x: f32, y: f32, tx: &mut Tx| {
            let payload = Data::map([("smart", Data::Bool(true)), ("x", num(x)), ("y", num(y))]);
            dispatch(s, id, Event::Magnify, payload, tx) & answer::PREVENTED != 0
        });
    }
    if has(Event::Rotate) {
        e = e.on_rotate(move |s: &mut S, r: RotateEvent, tx: &mut Tx| {
            dispatch(s, id, Event::Rotate, rotate_payload(&r), tx) & answer::PREVENTED != 0
        });
    }
    // A keymap's action bubbles from the focused element: one that gives a message consumes it.
    if has(Event::Action) {
        for action in n.prop(Prop::KeyActions).map(key_actions).unwrap_or_default() {
            let payload = Data::map([("name", Data::str(&action)), ("keymap", Data::Bool(true))]);
            e = e.on_action_id(action, move |s: &mut S, tx: &mut Tx| {
                dispatch(s, id, Event::Action, payload.clone(), tx) & answer::HANDLED != 0
            });
        }
    }
    if has(Event::AnimComplete) {
        e = e.on_anim_complete(move |s: &mut S, token: u64, finished: bool, tx: &mut Tx| {
            let payload = Data::map([("token", Data::Num(token as f64)), ("finished", Data::Bool(finished))]);
            dispatch(s, id, Event::AnimComplete, payload, tx);
        });
    }
    // Rune reports a settled snap without a transaction: it reaches the app on the next poll.
    if has(Event::ScrollSnap) {
        let scrolls = ui.scrolls.clone();
        e = e.on_scroll_snap_if(move |_: &mut S, key: Option<&str>| {
            scrolls.borrow_mut().snap(id, key);
            false
        });
    }
    e
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "pointer_tests.rs"]
mod tests;
