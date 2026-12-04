use std::collections::HashMap;

use rune::{El, Live};
use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::tree::NodeId;

#[derive(Clone)]
enum Slot {
    One(Live<f32>),
    Two(Live<[f32; 2]>),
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

fn value_of(prop: Prop, v: &Data) -> Result<Option<[f32; 2]>, String> {
    let finite = |n: f64| (n.is_finite()).then_some(n as f32);
    match (prop, v) {
        (_, Data::Nil) => Ok(None),
        (Prop::Translate, Data::List(l)) if l.len() == 2 => match (l[0].as_f32(), l[1].as_f32()) {
            (Some(x), Some(y)) => Ok(Some([x, y])),
            _ => Err("`translate` must be [x, y]".into()),
        },
        (Prop::Translate, _) => Err(format!("`translate` must be [x, y], got {}", v.kind())),
        (Prop::Rotate, Data::Num(n)) => finite(*n).map(|n| Some([n.to_radians(), 0.0])).ok_or_else(|| "`rotate` must be finite".into()),
        (Prop::Scale | Prop::WFrac | Prop::HFrac, Data::Num(n)) if *n >= 0.0 => {
            finite(*n).map(|n| Some([n, 0.0])).ok_or_else(|| format!("`{}` must be finite", prop.name()))
        }
        (Prop::Opacity, Data::Num(n)) => finite(*n).map(|n| Some([n.clamp(0.0, 1.0), 0.0])).ok_or_else(|| "`opacity` must be finite".into()),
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
        match at.map(|i| &slots[i].1) {
            Some(Slot::One(l)) => Ok(if l.set(value[0]) { Change::Moved } else { Change::Same }),
            Some(Slot::Two(l)) => Ok(if l.set(value) { Change::Moved } else { Change::Same }),
            None => {
                let slot = if prop == Prop::Translate { Slot::Two(Live::new(value)) } else { Slot::One(Live::new(value[0])) };
                slots.push((prop, slot));
                Ok(Change::Bound)
            }
        }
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
        Some(match slot {
            Slot::One(l) if prop == Prop::Rotate => Data::Num(f64::from(l.get().to_degrees())),
            Slot::One(l) => Data::Num(f64::from(l.get())),
            Slot::Two(l) => Data::List(l.get().iter().map(|n| Data::Num(f64::from(*n))).collect()),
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
