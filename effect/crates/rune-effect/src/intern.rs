use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

use rune::{CursorImage, Icon};

// Rune takes icon bodies, font names, OpenType settings and cursor pictures as `&'static`.
// Each distinct value an app sends is leaked once and reused, up to these totals.
const MAX_ENTRIES: usize = 1024;
const MAX_BYTES: usize = 8 << 20;

#[derive(Default)]
struct Pool {
    strs: HashSet<&'static str>,
    icons: HashMap<(&'static str, u32), &'static Icon>,
    cursors: Vec<(&'static [u8], [u32; 2], CursorImage)>,
    entries: usize,
    bytes: usize,
}

impl Pool {
    fn room(&mut self, bytes: usize) -> bool {
        if self.entries >= MAX_ENTRIES || self.bytes + bytes > MAX_BYTES {
            return false;
        }
        self.entries += 1;
        self.bytes += bytes;
        true
    }

    fn str(&mut self, s: &str) -> Option<&'static str> {
        if let Some(s) = self.strs.get(s) {
            return Some(s);
        }
        if !self.room(s.len()) {
            return None;
        }
        let leaked: &'static str = Box::leak(s.into());
        self.strs.insert(leaked);
        Some(leaked)
    }
}

thread_local! {
    static POOL: RefCell<Pool> = RefCell::default();
}

/// `s` as a string that lives as long as the process, or `None` once the pool is full.
pub(crate) fn str(s: &str) -> Option<&'static str> {
    POOL.with_borrow_mut(|p| p.str(s))
}

/// An icon drawing the SVG `body`: a root `<svg viewBox>` element, or the inner elements of a
/// square `0 0 view view` box.
pub(crate) fn icon(body: &str, view: f32) -> Option<&'static Icon> {
    POOL.with_borrow_mut(|p| {
        let body = p.str(body)?;
        let view = if body.trim_start().starts_with("<svg") { 0.0 } else { view };
        if let Some(icon) = p.icons.get(&(body, view.to_bits())) {
            return Some(*icon);
        }
        if !p.room(std::mem::size_of::<Icon>()) {
            return None;
        }
        let icon: &'static Icon = Box::leak(Box::new(Icon { name: "rune-effect", view, body }));
        p.icons.insert((body, view.to_bits()), icon);
        Some(icon)
    })
}

/// A cursor drawing `png` (at 2x) with its hot spot at `hot` points from its top-left.
pub(crate) fn cursor(png: &[u8], hot: [f32; 2]) -> Option<CursorImage> {
    POOL.with_borrow_mut(|p| {
        let key = hot.map(f32::to_bits);
        if let Some((_, _, image)) = p.cursors.iter().find(|(bytes, h, _)| *bytes == png && *h == key) {
            return Some(*image);
        }
        if !p.room(png.len()) {
            return None;
        }
        let bytes: &'static [u8] = Box::leak(png.into());
        let image = CursorImage::png(bytes, hot);
        p.cursors.push((bytes, key, image));
        Some(image)
    })
}

#[cfg(test)]
#[path = "intern_tests.rs"]
mod tests;
