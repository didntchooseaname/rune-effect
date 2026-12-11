use std::collections::HashMap;
use std::sync::Arc;

use rune::{AnimationControl, El, Image, ImageCache, Pixels, PixelsWrap, SurfaceFit, Waker};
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
    control: Option<Control>,
}

/// An animated picture the app steers with `playing`, `rate` and `loop`, and what it last set.
struct Control {
    handle: AnimationControl,
    pixels: Pixels,
    playing: bool,
    rate: f32,
    looping: bool,
}

/// The pixels an entry draws: its own, or a view steered by the node's playback props. Each is
/// passed on only when it changes, so a finished picture doesn't restart on another rebuild.
fn steer(entry: &mut Entry, n: &Node) -> Pixels {
    let playing = n.prop(Prop::Playing).and_then(Data::as_bool);
    let rate = n.prop(Prop::Rate).and_then(Data::as_f32).filter(|r| *r > 0.0);
    let looping = n.prop(Prop::Loop).and_then(Data::as_bool);
    if entry.control.is_none() && playing.is_none() && rate.is_none() && looping.is_none() {
        return entry.image.pixels().clone();
    }
    let image = &entry.image;
    let c = entry.control.get_or_insert_with(|| {
        let handle = AnimationControl::new();
        let pixels = image.controlled(&handle);
        Control { handle, pixels, playing: true, rate: 1.0, looping: true }
    });
    let (playing, rate, looping) = (playing.unwrap_or(true), rate.unwrap_or(1.0), looping.unwrap_or(true));
    if c.looping != looping {
        c.handle.set_looping(looping);
        c.looping = looping;
    }
    if (c.rate - rate).abs() > f32::EPSILON {
        c.handle.set_rate(rate);
        c.rate = rate;
    }
    if c.playing != playing {
        if playing {
            c.handle.play();
        } else {
            c.handle.pause();
        }
        c.playing = playing;
    }
    c.pixels.clone()
}

/// A picture a `shader` samples, and how it fits the element (stretched across it when `None`).
pub(crate) type ShaderTexture = (Pixels, Option<SurfaceFit>);

/// The source of one `shaderTextures` entry: a URL, a file path or bytes, or `{ src, fit }`.
pub(crate) fn texture_src(v: &Data) -> Option<&Data> {
    let src = match v {
        Data::Map(_) => crate::style::values::field(v, "src")?,
        v => v,
    };
    match src {
        Data::Str(s) if !s.is_empty() => Some(src),
        Data::Bytes(_) => Some(src),
        _ => None,
    }
}

/// How one `shaderTextures` entry fits: `"contain"`, `"cover"`, or stretched across the element.
fn texture_fit(v: &Data) -> Option<SurfaceFit> {
    match crate::style::values::field(v, "fit")?.as_str()? {
        "contain" => Some(SurfaceFit::Fit),
        "cover" => Some(SurfaceFit::Fill),
        _ => None,
    }
}

/// Whether `v` is a `shaderTextures` entry: a source, or `{ src, fit }` with `fit` one of
/// `"fill"` (the default), `"contain"` or `"cover"`.
pub(crate) fn is_texture(v: &Data) -> bool {
    texture_src(v).is_some()
        && match v {
            Data::Map(fields) => fields.iter().all(|(k, x)| match &**k {
                "src" => true,
                "fit" => matches!(x, Data::Nil) || matches!(x.as_str(), Some("fill" | "contain" | "cover")),
                _ => false,
            }),
            _ => true,
        }
}

/// Starts loading `src` (bytes, a file path or a URL), SVGs drawn for `size_pt` points.
fn load(cache: &ImageCache, src: &Data, size_pt: f32) -> Option<Image> {
    match src {
        Data::Bytes(b) => Some(cache.load(b.clone())),
        Data::Str(s) => Some(cache.url(s.strip_prefix("file://").unwrap_or(s), size_pt, SCALE)),
        _ => None,
    }
}

/// The size in points an element's pictures are drawn for.
fn size_pt(n: &Node) -> f32 {
    let side = |p: Prop| n.prop(p).and_then(Data::as_f32).unwrap_or(0.0);
    side(Prop::W).max(side(Prop::H)).max(16.0)
}

/// Images of `image` elements, decoded by Rune off the main thread. Each reports `load` once,
/// on the first poll after it settles.
#[derive(Default)]
pub(crate) struct Images {
    cache: Option<ImageCache>,
    entries: HashMap<NodeId, Entry>,
    /// The pictures elements' shaders sample, by element and slot, with their source.
    textures: HashMap<(NodeId, usize), (Data, Image)>,
}

impl Images {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        self.cache = Some(ImageCache::new(waker));
    }

    pub(crate) fn image(&mut self, id: NodeId, src: &Data, size_pt: f32) -> Option<&Image> {
        if self.entries.get(&id).is_none_or(|e| e.src != *src) {
            let cache = self.cache.get_or_insert_with(|| ImageCache::new(Arc::new(|| {})));
            let Some(image) = load(cache, src, size_pt) else {
                self.entries.remove(&id);
                return None;
            };
            self.entries.insert(id, Entry { src: src.clone(), image, reported: false, control: None });
        }
        self.entries.get(&id).map(|e| &e.image)
    }

    /// The pictures the `shader` of `n` samples (`shaderTextures`), each loaded once per source.
    pub(crate) fn shader_textures(&mut self, id: NodeId, n: &Node) -> Vec<ShaderTexture> {
        let Some(Data::List(list)) = n.prop(Prop::ShaderTextures) else { return Vec::new() };
        let list = &list[..list.len().min(rune::MAX_SHADER_TEXTURES)];
        self.textures.retain(|&(node, slot), _| node != id || slot < list.len());
        let cache = self.cache.get_or_insert_with(|| ImageCache::new(Arc::new(|| {})));
        let mut out = Vec::with_capacity(list.len());
        for (slot, v) in list.iter().enumerate() {
            let Some(src) = texture_src(v) else { continue };
            if self.textures.get(&(id, slot)).is_none_or(|(had, _)| had != src)
                && let Some(image) = load(cache, src, size_pt(n))
            {
                self.textures.insert((id, slot), (src.clone(), image));
            }
            if let Some((_, image)) = self.textures.get(&(id, slot)) {
                out.push((image.pixels().clone(), texture_fit(v)));
            }
        }
        out
    }

    pub(crate) fn element(&mut self, id: NodeId, n: &Node) -> El {
        let size_pt = size_pt(n);
        let e = rune::el();
        if n.prop(Prop::Src).and_then(|src| self.image(id, src, size_pt)).is_none() {
            return e;
        }
        let Some(entry) = self.entries.get_mut(&id) else { return e };
        let pixels = steer(entry, n);
        if let Some(tile) = n.prop(Prop::Tile).and_then(crate::style::values::nums::<2>) {
            return e.pixels_tile(&pixels, tile);
        }
        if let Some((rect, wrap)) = n.prop(Prop::ImageWrap).and_then(wrap_of) {
            return e.pixels_wrap(&pixels, rect, wrap);
        }
        match n.prop(Prop::Fit).and_then(Data::as_str) {
            Some("contain") => e.pixels_fit(&pixels, SurfaceFit::Fit),
            Some("cover") => e.pixels_fit(&pixels, SurfaceFit::Fill),
            _ => e.pixels(&pixels),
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
            let duration = e.image.duration().map_or(Data::Nil, Data::Num);
            out.push((
                id,
                Data::map([
                    ("status", Data::str(status)),
                    ("width", Data::Num(w.into())),
                    ("height", Data::Num(h.into())),
                    ("frames", Data::Num(e.image.frame_count() as f64)),
                    ("duration", duration),
                ]),
            ));
        }
        out.sort_by_key(|(id, _)| *id);
        out
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.entries.remove(&id);
        self.textures.retain(|&(node, _), _| node != id);
    }
}
