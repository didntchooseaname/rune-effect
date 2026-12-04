use std::collections::HashMap;
use std::sync::Arc;

use rune::{El, Image, ImageCache, PixelsWrap, SurfaceFit, Waker};
use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::tree::{Node, NodeId};

/// SVG sources rasterize at this many device pixels per point.
const SCALE: f32 = 2.0;

/// `imageWrap`: where one copy of the picture sits, and how copies fill the rest.
pub(crate) fn wrap_of(v: &Data) -> Option<([f32; 4], PixelsWrap)> {
    let rect = crate::style::values::field(v, "rect").and_then(crate::style::values::nums::<4>).filter(|r| r[2] > 0.0 && r[3] > 0.0)?;
    let wrap = match crate::style::values::field(v, "mode").map(Data::as_str) {
        None | Some(Some("repeat")) => PixelsWrap::Repeat,
        Some(Some("mirror")) => PixelsWrap::Mirror,
        Some(Some("extend")) => PixelsWrap::Extend,
        _ => return None,
    };
    Some((rect, wrap))
}

struct Entry {
    src: Data,
    image: Image,
    reported: bool,
}

/// Images of `image` elements, decoded by Rune off the main thread. Each reports `load` once,
/// on the first poll after it settles.
#[derive(Default)]
pub(crate) struct Images {
    cache: Option<ImageCache>,
    entries: HashMap<NodeId, Entry>,
}

impl Images {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        self.cache = Some(ImageCache::new(waker));
    }

    pub(crate) fn image(&mut self, id: NodeId, src: &Data, size_pt: f32) -> Option<&Image> {
        if self.entries.get(&id).is_none_or(|e| e.src != *src) {
            let cache = self.cache.get_or_insert_with(|| ImageCache::new(Arc::new(|| {})));
            let image = match src {
                Data::Bytes(b) => cache.load(b.clone()),
                Data::Str(s) => cache.url(s.strip_prefix("file://").unwrap_or(s), size_pt, SCALE),
                _ => {
                    self.entries.remove(&id);
                    return None;
                }
            };
            self.entries.insert(id, Entry { src: src.clone(), image, reported: false });
        }
        self.entries.get(&id).map(|e| &e.image)
    }

    pub(crate) fn element(&mut self, id: NodeId, n: &Node) -> El {
        let side = |p: Prop| n.prop(p).and_then(Data::as_f32).unwrap_or(0.0);
        let size_pt = side(Prop::W).max(side(Prop::H)).max(16.0);
        let e = rune::el();
        let Some(image) = n.prop(Prop::Src).and_then(|src| self.image(id, src, size_pt)) else { return e };
        if let Some(tile) = n.prop(Prop::Tile).and_then(crate::style::values::nums::<2>) {
            return e.pixels_tile(image.pixels(), tile);
        }
        if let Some((rect, wrap)) = n.prop(Prop::ImageWrap).and_then(wrap_of) {
            return e.pixels_wrap(image.pixels(), rect, wrap);
        }
        match n.prop(Prop::Fit).and_then(Data::as_str) {
            Some("contain") => e.pixels_fit(image.pixels(), SurfaceFit::Fit),
            Some("cover") => e.pixels_fit(image.pixels(), SurfaceFit::Fill),
            _ => e.pixels(image.pixels()),
        }
    }

    /// `load` payloads of the images that settled since the last call.
    pub(crate) fn settled(&mut self) -> Vec<(NodeId, Data)> {
        let mut out = Vec::new();
        for (&id, e) in &mut self.entries {
            if e.reported || !e.image.is_ready() {
                continue;
            }
            e.reported = true;
            let [w, h] = e.image.size().unwrap_or([0, 0]);
            let status = if e.image.error().is_some() { "error" } else { "loaded" };
            out.push((
                id,
                Data::map([("status", Data::str(status)), ("width", Data::Num(w.into())), ("height", Data::Num(h.into()))]),
            ));
        }
        out.sort_by_key(|(id, _)| *id);
        out
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.entries.remove(&id);
    }
}
