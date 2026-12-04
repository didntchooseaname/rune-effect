//! `imagePreview` (rune-kit's `Preview`: a picture over the window with its zoom bar) and
//! `previewFrame` (rune-kit's `PreviewFrame`: what it holds, in the same frame). Both are
//! modal: they send `dismiss` (reason `close`) and their own `keydown`.

use rune::{El, KeyEvent, Tx, col, el};
use rune_effect_js::Data;
use rune_kit::{ImageZoom, Preview, PreviewFrame};

use super::props::text;
use super::{Build, Content, Entry, emit, prevented};
use crate::protocol::{Event, Prop};
use crate::tree::NodeId;
use crate::{EffectUi, HostState};

pub(crate) struct PreviewEntry {
    zoom: ImageZoom,
    size: [f32; 2],
}

pub(crate) fn sync(content: &mut Content, id: NodeId) {
    content.entries.entry(id).or_insert_with(|| Entry::Preview(Box::new(PreviewEntry { zoom: ImageZoom::new(), size: [0.0, 0.0] })));
}

fn zoom_mut(ui: &mut EffectUi, id: NodeId) -> &mut ImageZoom {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Preview(p)) => &mut p.zoom,
        _ => &mut ui.content.fallback.preview,
    }
}

/// The window's size, which the picture fits to: one frame late on its first layout.
fn measured<S: HostState>(id: NodeId, child: El) -> El {
    el().w_full().h_full().child(child).on_layout_tx(move |s: &mut S, [_, _, w, h]: [f32; 4], _: &mut Tx| {
        let ui = s.effect_ui_mut();
        let changed = matches!(ui.content.entries.get(&id), Some(Entry::Preview(p)) if p.size != [w, h]);
        if changed && let Some(Entry::Preview(p)) = super::entry_mut(ui, id) {
            p.size = [w, h];
        }
    })
}

fn closed<S: HostState>(id: NodeId) -> impl Fn(&mut S, &mut Tx) + 'static {
    move |s: &mut S, tx: &mut Tx| {
        emit(s, id, Event::Dismiss, Data::map([("reason", Data::str("close"))]), tx);
    }
}

fn keyed<S: HostState>(id: NodeId) -> impl Fn(&mut S, &KeyEvent, &mut Tx) -> bool + 'static {
    move |s: &mut S, ev: &KeyEvent, tx: &mut Tx| {
        let payload = crate::keys::key_payload(ev, tx.key_repeat(), false);
        prevented(emit(s, id, Event::KeyDown, payload, tx))
    }
}

pub(crate) fn image<S: HostState>(b: &Build<S>) -> El {
    let id = b.id;
    let Some(Entry::Preview(entry)) = b.ui.content.entries.get(&id) else { return col().w_full().h_full() };
    let size = entry.size;
    let image = b.n.prop(Prop::Src).and_then(|src| b.ui.images.borrow_mut().image(id, src, size[0].max(size[1]).max(256.0)).cloned());
    let natural = image.as_ref().filter(|i| i.is_ready() && i.error().is_none()).and_then(|i| i.size());
    let content = match (image, natural) {
        (Some(image), Some([w, h])) if size[0] > 0.0 => {
            let picture = el().pixels(image.pixels()).key(format!("{}-image", b.key));
            let mut preview = Preview::new(move |s: &mut S| zoom_mut(s.effect_ui_mut(), id), [w as f32, h as f32], picture).on_close(closed::<S>(id));
            if b.wants(Event::KeyDown) {
                preview = preview.on_key(keyed::<S>(id));
            }
            preview.build(&entry.zoom, b.kit(), size, b.env.reduced_motion)
        }
        _ => el(),
    };
    col().w_full().h_full().child(measured::<S>(id, content))
}

pub(crate) fn frame<S: HostState>(b: &Build<S>, children: Vec<El>) -> El {
    let id = b.id;
    let mut frame = PreviewFrame::new(col().children(children)).on_close(closed::<S>(id));
    if let Some(level) = text(b.n, Prop::ZoomLevel) {
        let zoom = move |action: &'static str| {
            move |s: &mut S, tx: &mut Tx| {
                emit(s, id, Event::Zoom, Data::map([("action", Data::str(action))]), tx);
            }
        };
        frame = frame.zoom(level, zoom("out"), zoom("fit"), zoom("in"));
    }
    if b.wants(Event::KeyDown) {
        frame = frame.on_key(keyed::<S>(id));
    }
    col().w_full().h_full().child(frame.build(b.kit()))
}

/// Steps the previews' glides; the ones that moved draw again.
pub(crate) fn poll(content: &mut Content, now: f64, tx: &mut Tx) -> Vec<NodeId> {
    let mut moved = Vec::new();
    for (&id, entry) in content.entries.iter_mut() {
        if let Entry::Preview(p) = entry
            && p.zoom.gliding()
            && p.zoom.poll(now, tx)
        {
            moved.push(id);
        }
    }
    moved
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "preview_tests.rs"]
mod tests;
