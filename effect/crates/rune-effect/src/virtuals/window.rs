use std::ops::Range;

/// The items of one axis an app should hold for the `visible` ones: a viewport's worth plus
/// `overscan` on each side. `None` while what it was last asked for still covers half a
/// viewport plus `overscan` around them, so a scroll asks again only every half viewport.
pub(crate) fn ask(visible: &Range<usize>, count: usize, overscan: usize, asked: &Range<usize>) -> Option<Range<usize>> {
    if count == 0 {
        return (!asked.is_empty()).then_some(0..0);
    }
    let len = visible.len().max(1);
    let around = |pad: usize| visible.start.saturating_sub(pad).min(count)..(visible.end + pad).min(count);
    let need = around(len / 2 + overscan);
    if asked.start <= need.start && need.end <= asked.end {
        return None;
    }
    Some(around(len + overscan))
}

/// One axis laid out by the app at known sizes: `size` each, or `sizes[index]`.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Axis {
    pub(crate) count: usize,
    pub(crate) size: f32,
    pub(crate) sizes: Option<Vec<f32>>,
}

impl Axis {
    fn size_of(&self, i: usize) -> f32 {
        self.sizes.as_ref().and_then(|s| s.get(i).copied()).unwrap_or(self.size).max(0.0)
    }

    /// Where item `i` starts along the axis.
    pub(crate) fn start(&self, i: usize) -> f32 {
        match &self.sizes {
            None => i as f32 * self.size.max(0.0),
            Some(_) => (0..i.min(self.count)).map(|j| self.size_of(j)).sum(),
        }
    }

    fn index_at(&self, offset: f32) -> usize {
        if self.sizes.is_none() {
            return (offset.max(0.0) / self.size.max(1.0)) as usize;
        }
        let mut at = 0.0;
        for i in 0..self.count {
            at += self.size_of(i);
            if at > offset {
                return i;
            }
        }
        self.count.saturating_sub(1)
    }

    /// The items a viewport `viewport` long at `offset` shows.
    pub(crate) fn visible(&self, offset: f32, viewport: f32) -> Range<usize> {
        if self.count == 0 {
            return 0..0;
        }
        let last = self.count - 1;
        let first = self.index_at(offset).min(last);
        let end = self.index_at(offset + viewport - 0.5).clamp(first, last) + 1;
        first..end
    }
}
