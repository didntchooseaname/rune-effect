//! `firstOffset` of a list Rune measures: Rune reads where the list stands (its anchor) once it
//! has laid it out, and the `rows` payload goes out with it.

use rune::Tx;
use rune_effect_js::Data;

use super::el::row_key;
use crate::EffectUi;
use crate::protocol::Event;
use crate::render::key_of;
use crate::tree::NodeId;

/// Sets `firstOffset` from Rune's anchor: the key of the first row that shows and how far its
/// start is below the viewport's (negative once the viewport starts inside it). An anchor on
/// another row, or none, leaves the payload as it is.
pub(crate) fn with_anchor(mut payload: Data, first: &str, anchor: Option<(String, f32)>) -> Data {
    let Some((_, at)) = anchor.filter(|(key, at)| key == first && at.is_finite()) else { return payload };
    if let Data::Map(fields) = &mut payload {
        let into = Data::Num(f64::from(-at));
        match fields.iter_mut().find(|(k, _)| &**k == "firstOffset") {
            Some((_, v)) => *v = into,
            None => fields.push(("firstOffset".into(), into)),
        }
    }
    payload
}

/// Queues an anchor read for each list's `rows` payload, which goes out once Rune answers in
/// this frame; returns the payloads to send now (before the first view there is no read).
pub(crate) fn read(ui: &EffectUi, rows: Vec<(NodeId, Data)>, tx: &mut Tx) -> Vec<(NodeId, Data)> {
    let Some(attach) = ui.attach.get() else { return rows };
    let tree = ui.bridge.tree.borrow();
    let mut now = Vec::new();
    for (id, payload) in rows {
        let wants = tree.get(id).filter(|n| n.events & Event::Rows.bit() != 0);
        let first = payload.get("first").and_then(Data::as_f32).filter(|f| *f >= 0.0);
        match (wants, first) {
            (Some(n), Some(first)) => {
                let first = row_key(&tree, id, first as usize);
                (attach.rows)(tx, key_of(n, id), id, first, payload);
            }
            _ => now.push((id, payload)),
        }
    }
    now
}

