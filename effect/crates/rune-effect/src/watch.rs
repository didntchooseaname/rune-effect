//! Element events on Rune's finer hooks: crossing a visibility threshold, wheel deltas before
//! any scroll view takes them, key releases and dropped text.

use rune::{El, GesturePhase, IntersectionEntry, IntersectionSpec, KeyEvent, Tx, WheelEvent};
use rune_effect_js::Data;

use crate::HostState;
use crate::protocol::{Event, Prop, Tag, answer};
use crate::style::values;
use crate::tree::{Node, NodeId};

fn num(n: f32) -> Data {
    Data::Num(n.into())
}

fn rect([x, y, w, h]: [f32; 4]) -> Data {
    Data::map([("x", num(x)), ("y", num(y)), ("width", num(w)), ("height", num(h))])
}

/// Points around the root: one for every side, or `[top, right, bottom, left]`.
fn margin(v: &Data) -> Option<[f32; 4]> {
    v.as_f32().map(|m| [m; 4]).or_else(|| values::nums::<4>(v))
}

/// The visible fractions (0 to 1) whose crossing reports: one, or up to 32.
fn thresholds(v: &Data) -> Option<Vec<f32>> {
    let fraction = |t: &Data| t.as_f32().filter(|t| (0.0..=1.0).contains(t));
    match v {
        Data::List(l) if l.len() <= 32 => l.iter().map(fraction).collect(),
        v => fraction(v).map(|t| vec![t]),
    }
}

/// `intersection`: `{ root, margin, thresholds }`, as an `IntersectionObserver` takes them.
pub(crate) fn check(v: &Data) -> Result<(), String> {
    let Data::Map(fields) = v else { return Err(format!("`intersection` must be {{ root, margin, thresholds }}, got {}", v.kind())) };
    for (k, x) in fields {
        let ok = match (&**k, x) {
            (_, Data::Nil) => true,
            ("root", Data::Str(s)) => !s.is_empty(),
            ("margin", x) => margin(x).is_some(),
            ("thresholds", x) => thresholds(x).is_some(),
            _ => false,
        };
        if !ok {
            return Err(format!("`intersection.{k}` is not valid, got {}", x.kind()));
        }
    }
    Ok(())
}

fn spec(v: &Data) -> IntersectionSpec {
    let mut spec = IntersectionSpec::new();
    if let Some(root) = values::field(v, "root").and_then(Data::as_str) {
        spec = spec.root(root);
    }
    if let Some(m) = values::field(v, "margin").and_then(margin) {
        spec = spec.root_margin(m);
    }
    if let Some(t) = values::field(v, "thresholds").and_then(thresholds) {
        spec = spec.thresholds(&t);
    }
    spec
}

fn intersection_payload(entry: &IntersectionEntry) -> Data {
    Data::map([
        ("intersecting", Data::Bool(entry.is_intersecting)),
        ("ratio", num(entry.intersection_ratio)),
        ("rect", rect(entry.intersection_rect)),
        ("target", rect(entry.target_rect)),
        ("root", rect(entry.root_rect)),
    ])
}

fn wheel_payload(w: &WheelEvent) -> Data {
    let phase = match w.phase {
        GesturePhase::Began => "began",
        GesturePhase::Moved => "moved",
        GesturePhase::Ended => "ended",
    };
    let maybe = |v: Option<f32>| v.map_or(Data::Nil, num);
    Data::map([
        ("dx", num(w.dx)),
        ("dy", num(w.dy)),
        ("x", num(w.x)),
        ("y", num(w.y)),
        ("phase", Data::str(phase)),
        ("momentum", Data::Bool(w.momentum)),
        ("precise", Data::Bool(w.precise)),
        ("notch", Data::Bool(w.notch)),
        ("touch", Data::Bool(w.touch)),
        ("ticks", maybe(w.ticks)),
        ("unroutedDy", maybe(w.unrouted_dy)),
        ("page", Data::Bool(w.page)),
        ("shift", Data::Bool(w.mods.shift)),
        ("ctrl", Data::Bool(w.mods.ctrl)),
        ("alt", Data::Bool(w.mods.alt)),
        ("meta", Data::Bool(w.mods.logo)),
        ("mod", Data::Bool(w.mods.cmd)),
    ])
}

fn dispatch<S: HostState>(s: &mut S, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
    s.effect_ui_mut().dispatch_handler(id, event, payload, tx)
}

/// `intersection`, `wheel` and `keyup`, and `drop` with text for an element with `dropText`. A
/// `wheel` or `keyup` handler that prevents its default takes the input from what is around.
pub(crate) fn attach<S: HostState>(mut e: El, id: NodeId, n: &Node, mask: u64, tag: Tag) -> El {
    let has = |ev: Event| mask & ev.bit() != 0;
    if has(Event::Intersection) {
        let options = n.prop(Prop::Intersection).map(spec).unwrap_or_default();
        e = e.on_intersection(options, move |s: &mut S, entry: IntersectionEntry, tx: &mut Tx| {
            dispatch(s, id, Event::Intersection, intersection_payload(&entry), tx);
        });
    }
    if has(Event::Wheel) {
        e = e.on_wheel(move |s: &mut S, w: WheelEvent, tx: &mut Tx| {
            dispatch(s, id, Event::Wheel, wheel_payload(&w), tx) & answer::PREVENTED != 0
        });
    }
    if has(Event::KeyUp) {
        let editable = matches!(tag, Tag::Input | Tag::Textarea);
        e = e.on_key_up(move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
            let payload = crate::keys::key_payload_tx(ev, tx, editable);
            dispatch(s, id, Event::KeyUp, payload, tx) & answer::PREVENTED != 0
        });
    }
    if has(Event::Drop) && n.prop(Prop::DropText) == Some(&Data::Bool(true)) {
        e = e.on_drop_text(move |s: &mut S, text: &str, tx: &mut Tx| {
            dispatch(s, id, Event::Drop, Data::map([("paths", Data::List(Vec::new())), ("text", Data::str(text))]), tx);
        });
    }
    e
}
