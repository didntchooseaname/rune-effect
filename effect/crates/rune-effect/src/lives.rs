use std::collections::HashMap;

use rune::{El, Live};
use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::tree::NodeId;

#[derive(Clone)]
enum Slot {
    One(Live<f32>),
    Two(Live<[f32; 2]>),
    Four(Live<[f32; 4]>),
}

/// How many numbers a live prop carries.
fn width(prop: Prop) -> usize {
    match prop {
        Prop::Translate => 2,
        Prop::LiveMotionBlur => 4,
        _ => 1,
    }
}

/// What setting a live prop asks of the mirror.
#[derive(Debug, PartialEq)]
pub(crate) enum Change {
    /// The element doesn't bind this prop yet: it must be built again.
    Bound,
    /// A bound value moved; the frame shows it without a rebuild.
    Moved,
    Same,
    Removed,
}

/// The live values of the mirror's elements, by node and prop. An element binds each once,
/// and later changes reach the frame through Rune without rebuilding the view.
#[derive(Default)]
pub(crate) struct Lives {
    slots: HashMap<NodeId, Vec<(Prop, Slot)>>,
}

fn value_of(prop: Prop, v: &Data) -> Result<Option<[f32; 4]>, String> {
    let finite = |n: f64| (n.is_finite()).then_some(n as f32);
    let one = |n: f32| [n, 0.0, 0.0, 0.0];
    match (prop, v) {
        (_, Data::Nil) => Ok(None),
        (Prop::Translate, Data::List(l)) if l.len() == 2 => match (l[0].as_f32(), l[1].as_f32()) {
            (Some(x), Some(y)) => Ok(Some([x, y, 0.0, 0.0])),
            _ => Err("`translate` must be [x, y]".into()),
        },
        (Prop::Translate, _) => Err(format!("`translate` must be [x, y], got {}", v.kind())),
        // `[dx, dy]` or `[dx, dy, degrees, scale]` over one open shutter.
        (Prop::LiveMotionBlur, Data::List(l)) if l.len() == 2 || l.len() == 4 => {
            let n: Vec<f32> = l.iter().filter_map(Data::as_f32).filter(|n| n.is_finite()).collect();
            match n.as_slice() {
                [x, y] => Ok(Some([*x, *y, 0.0, 0.0])),
                [x, y, a, k] => Ok(Some([*x, *y, a.to_radians(), *k])),
                _ => Err("`liveMotionBlur` must be finite numbers".into()),
            }
        }
        (Prop::LiveMotionBlur, _) => Err(format!("`liveMotionBlur` must be [dx, dy] or [dx, dy, angle, scale], got {}", v.kind())),
        (Prop::Rotate | Prop::LiveRotateY, Data::Num(n)) => {
            finite(*n).map(|n| Some(one(n.to_radians()))).ok_or_else(|| format!("`{}` must be finite", prop.name()))
        }
        (Prop::Scale | Prop::WFrac | Prop::HFrac, Data::Num(n)) if *n >= 0.0 => {
            finite(*n).map(|n| Some(one(n))).ok_or_else(|| format!("`{}` must be finite", prop.name()))
        }
        (Prop::Opacity, Data::Num(n)) => finite(*n).map(|n| Some(one(n.clamp(0.0, 1.0)))).ok_or_else(|| "`opacity` must be finite".into()),
        _ => Err(format!("`{}` must be a non-negative number, got {}", prop.name(), v.kind())),
    }
}

impl Lives {
    /// Sets `prop` of node `id` to `v`.
    pub(crate) fn set(&mut self, id: NodeId, prop: Prop, v: &Data) -> Result<Change, String> {
        let value = value_of(prop, v)?;
        let slots = self.slots.entry(id).or_default();
        let at = slots.iter().position(|(p, _)| *p == prop);
        let Some(value) = value else {
            let Some(at) = at else { return Ok(Change::Same) };
            slots.remove(at);
            if slots.is_empty() {
                self.slots.remove(&id);
            }
            return Ok(Change::Removed);
        };
        let [a, b, ..] = value;
        let moved = match at.map(|i| &slots[i].1) {
            Some(Slot::One(l)) => l.set(a),
            Some(Slot::Two(l)) => l.set([a, b]),
            Some(Slot::Four(l)) => l.set(value),
            None => {
                let slot = match width(prop) {
                    2 => Slot::Two(Live::new([a, b])),
                    4 => Slot::Four(Live::new(value)),
                    _ => Slot::One(Live::new(a)),
                };
                slots.push((prop, slot));
                return Ok(Change::Bound);
            }
        };
        Ok(if moved { Change::Moved } else { Change::Same })
    }

    /// The translate of node `id`, which a native gesture moves; bound on first use.
    pub(crate) fn translate(&mut self, id: NodeId) -> (Live<[f32; 2]>, bool) {
        let slots = self.slots.entry(id).or_default();
        if let Some((_, Slot::Two(l))) = slots.iter().find(|(p, _)| *p == Prop::Translate) {
            return (l.clone(), false);
        }
        let live = Live::new([0.0, 0.0]);
        slots.push((Prop::Translate, Slot::Two(live.clone())));
        (live, true)
    }

    #[cfg(test)]
    pub(crate) fn has(&self, id: NodeId, prop: Prop) -> bool {
        self.slots.get(&id).is_some_and(|s| s.iter().any(|(p, _)| *p == prop))
    }

    #[cfg(test)]
    pub(crate) fn get(&self, id: NodeId, prop: Prop) -> Option<Data> {
        let (_, slot) = self.slots.get(&id)?.iter().find(|(p, _)| *p == prop)?;
        let list = |n: &[f32]| Data::List(n.iter().map(|n| Data::Num(f64::from(*n))).collect());
        Some(match slot {
            Slot::One(l) if matches!(prop, Prop::Rotate | Prop::LiveRotateY) => Data::Num(f64::from(l.get().to_degrees())),
            Slot::One(l) => Data::Num(f64::from(l.get())),
            Slot::Two(l) => list(&l.get()),
            Slot::Four(l) => {
                let [x, y, a, k] = l.get();
                list(&[x, y, a.to_degrees(), k])
            }
        })
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.slots.remove(&id);
    }

    /// Binds node `id`'s live values to `e`. A fill fraction grows from the start unless the
    /// element sets its own `origin`.
    pub(crate) fn bind(&self, id: NodeId, mut e: El, has_origin: bool) -> El {
        let Some(slots) = self.slots.get(&id) else { return e };
        for (prop, slot) in slots {
            e = match (prop, slot) {
                (Prop::Translate, Slot::Two(l)) => e.live_offset(l),
                (Prop::Opacity, Slot::One(l)) => e.live_opacity(l),
                (Prop::Scale, Slot::One(l)) => e.live_scale(l),
                (Prop::Rotate, Slot::One(l)) => e.live_rotation(l),
                (Prop::LiveRotateY, Slot::One(l)) => e.live_rotate_y(l),
                (Prop::LiveMotionBlur, Slot::Four(l)) => e.live_motion_blur_affine(l),
                (Prop::WFrac, Slot::One(l)) => {
                    let e = if has_origin { e } else { e.origin(0.0, 0.5) };
                    e.live_w_frac(l)
                }
                (Prop::HFrac, Slot::One(l)) => {
                    let e = if has_origin { e } else { e.origin(0.5, 1.0) };
                    e.live_h_frac(l)
                }
                _ => e,
            };
        }
        e
    }
}

#[cfg(test)]
#[path = "lives_tests.rs"]
mod tests;
