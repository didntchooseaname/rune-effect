//! `imageZoom` (rune-kit's `Stage`: an image with zoom controls) and `zoomPan` (rune-kit's
//! `Canvas`: any children, zoomed and panned). The host keeps the zoom and the pane's size.

use rune::{El, Tx, col, el};
use rune_effect_js::Data;
use rune_kit::{Canvas, Stage, StageZoom, ZoomPan};

use super::props::{pair, str};
use super::{Build, Content, Entry};
use crate::protocol::{Prop, Tag};
use crate::tree::NodeId;
use crate::{EffectUi, HostState};

pub(crate) enum Zoom {
    Stage(StageZoom),
    Pan(ZoomPan),
}

pub(crate) struct ZoomEntry {
    zoom: Zoom,
    size: [f32; 2],
}

pub(crate) fn sync(content: &mut Content, id: NodeId, tag: Tag) {
    content.entries.entry(id).or_insert_with(|| {
        let zoom = if tag == Tag::ZoomPan { Zoom::Pan(ZoomPan::new()) } else { Zoom::Stage(StageZoom::default()) };
        Entry::Zoom(ZoomEntry { zoom, size: [0.0, 0.0] })
    });
}

fn entry(ui: &EffectUi, id: NodeId) -> Option<&ZoomEntry> {
    match ui.content.entries.get(&id) {
        Some(Entry::Zoom(z)) => Some(z),
        _ => None,
    }
}

fn stage_mut(ui: &mut EffectUi, id: NodeId) -> &mut StageZoom {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Zoom(ZoomEntry { zoom: Zoom::Stage(z), .. })) => z,
        _ => &mut ui.content.fallback.stage,
    }
}

fn pan_mut(ui: &mut EffectUi, id: NodeId) -> &mut ZoomPan {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Zoom(ZoomEntry { zoom: Zoom::Pan(z), .. })) => z,
        _ => &mut ui.content.fallback.pan,
    }
}

/// The pane's laid-out size, which the zoom fits to: one frame late on its first layout.
fn measured<S: HostState>(id: NodeId, child: El) -> El {
    el().w_full().h_full().child(child).on_layout_tx(move |s: &mut S, [_, _, w, h]: [f32; 4], _: &mut Tx| {
        let ui = s.effect_ui_mut();
        let changed = matches!(ui.content.entries.get(&id), Some(Entry::Zoom(z)) if z.size != [w, h]);
        if changed && let Some(Entry::Zoom(z)) = super::entry_mut(ui, id) {
            z.size = [w, h];
        }
    })
}

pub(crate) fn stage<S: HostState>(b: &Build<S>) -> El {
    let id = b.id;
    let size = entry(b.ui, id).map_or([0.0, 0.0], |z| z.size);
    let image = b.n.prop(Prop::Src).and_then(|src| b.ui.images.borrow_mut().image(id, src, size[0].max(size[1]).max(256.0)).cloned());
    let natural = image.as_ref().filter(|i| i.is_ready() && i.error().is_none()).and_then(|i| i.size());
    let content = match (image, natural, entry(b.ui, id)) {
        (Some(image), Some([w, h]), Some(ZoomEntry { zoom: Zoom::Stage(zoom), .. })) if size[0] > 0.0 => {
            let picture = el().pixels(image.pixels());
            let mut stage = Stage::new(move |s: &mut S| stage_mut(s.effect_ui_mut(), id), [w as f32, h as f32], picture);
            if let Some(label) = str(b.n, Prop::Label) {
                stage = stage.labels("Zoom in", "Zoom out", "Fit", label.to_owned());
            }
            stage.build(zoom, b.kit(), size)
        }
        _ => el(),
    };
    col().w_full().h_full().child(measured::<S>(id, content))
}

pub(crate) fn canvas<S: HostState>(b: &Build<S>, children: Vec<El>) -> El {
    let id = b.id;
    let size = entry(b.ui, id).map_or([0.0, 0.0], |z| z.size);
    let content_size = pair(b.n, Prop::ContentSize).unwrap_or([size[0].max(1.0), size[1].max(1.0)]);
    let inner = col().w(content_size[0]).h(content_size[1]).children(children);
    let content = match entry(b.ui, id) {
        Some(ZoomEntry { zoom: Zoom::Pan(zoom), .. }) if size[0] > 0.0 => {
            let mut canvas = Canvas::new(move |s: &mut S| pan_mut(s.effect_ui_mut(), id), content_size, inner).key(format!("{}-canvas", b.key));
            if let Some(label) = str(b.n, Prop::Label) {
                canvas = canvas.label(label.to_owned());
            }
            canvas.build(zoom, size)
        }
        _ => el(),
    };
    col().w_full().h_full().child(measured::<S>(id, content))
}

/// `RuneContent.zoom`: `in`, `out` or `fit`.
pub(crate) fn command(ui: &mut EffectUi, id: NodeId, args: &Data, tx: &mut Tx) -> Result<Data, String> {
    let action = args.get("action").and_then(Data::as_str).unwrap_or("");
    let factor = match action {
        "in" => 1.25,
        "out" => 0.8,
        "fit" => 1.0,
        other => return Err(format!("unknown zoom `{other}`")),
    };
    match ui.content.entries.get(&id) {
        Some(Entry::Zoom(ZoomEntry { zoom: Zoom::Stage(_), .. })) => {
            let zoom = stage_mut(ui, id);
            if action == "fit" { zoom.reset(tx) } else { zoom.zoom_by(factor, tx) }
        }
        Some(Entry::Zoom(ZoomEntry { zoom: Zoom::Pan(_), .. })) => {
            let zoom = pan_mut(ui, id);
            if action == "fit" { zoom.fit(tx) } else { zoom.zoom_by(factor, tx) }
        }
        _ => return Err("zoom needs an imageZoom or zoomPan element".into()),
    }
    Ok(Data::Nil)
}
