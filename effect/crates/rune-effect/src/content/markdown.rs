//! `markdown` (rune-kit's Markdown: streaming, links, tasks, code, math, diagrams and images),
//! `math` (display LaTeX) and `note` (Markdown with facts, steps and callouts).

use std::cell::{OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use rune::{El, Image, ImageCache, Tx, Waker};
use rune_effect_js::Data;
use rune_kit::search::Fold;
use rune_kit::{Case, Highlight, Markdown, MarkdownStyle, Note};

use super::props::{byte_of, flag, flag_or, num, text, utf16_of};
use crate::style::values::{self, field, field_num};
use super::{Build, emit, prevented};
use crate::HostState;
use crate::protocol::{Event, Prop, Tag};
use crate::tree::{NodeId, Tree};

/// Images in Markdown decode at most this wide, in points.
const IMAGE_PT: f32 = 720.0;

#[derive(Default)]
struct NodeImages {
    images: HashMap<String, Image>,
    ready: usize,
}

#[derive(Default)]
pub(crate) struct Shared {
    cache: Option<Rc<ImageCache>>,
    images: RefCell<HashMap<NodeId, Rc<RefCell<NodeImages>>>>,
    drawn: RefCell<HashSet<NodeId>>,
    styles: OnceCell<Box<[MarkdownStyle; 2]>>,
    #[cfg(feature = "math")]
    math: rune_kit::math::Client,
}

impl Shared {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        #[cfg(feature = "math")]
        self.math.set_waker(waker.clone());
        self.cache = Some(Rc::new(ImageCache::new(waker)));
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.images.get_mut().remove(&id);
        self.drawn.get_mut().remove(&id);
    }

    pub(crate) fn style(&self, dark: bool) -> &MarkdownStyle {
        let styles = self.styles.get_or_init(|| Box::new([MarkdownStyle::neutral(false), MarkdownStyle::neutral(true)]));
        &styles[usize::from(dark)]
    }

    /// Markdown nodes to draw again: an image settled, or math finished rendering.
    pub(crate) fn poll(&self, tree: &Tree) -> Vec<NodeId> {
        let mut out = Vec::new();
        for (id, images) in self.images.borrow().iter() {
            let mut images = images.borrow_mut();
            let ready = images.images.values().filter(|i| i.is_ready()).count();
            if ready != images.ready {
                images.ready = ready;
                out.push(*id);
            }
        }
        #[cfg(feature = "math")]
        if self.math.changed() {
            out.extend(self.drawn.borrow().iter().copied().filter(|id| tree.get(*id).is_some()));
        }
        let _ = tree;
        out.sort_unstable();
        out.dedup();
        out
    }

    /// The `images` lookup for one node: loads a source the first time it is asked for.
    fn images(&self, id: NodeId) -> impl Fn(&str) -> Option<Image> + 'static {
        let cache = self.cache.clone();
        let mine = self.images.borrow_mut().entry(id).or_default().clone();
        move |src: &str| {
            let cache = cache.as_ref()?;
            let mut mine = mine.borrow_mut();
            let image = mine.images.entry(src.to_owned()).or_insert_with(|| cache.url(src.strip_prefix("file://").unwrap_or(src), IMAGE_PT, 2.0));
            Some(image.clone())
        }
    }
}

pub(crate) fn build<S: HostState>(b: &Build<S>, tag: Tag) -> El {
    let (n, id) = (b.n, b.id);
    let shared = &b.ui.content.markdown;
    shared.drawn.borrow_mut().insert(id);
    let source = text(n, Prop::Source).unwrap_or_default();
    if tag == Tag::Note {
        return Note::new(&source).key(&b.key).build(b.kit());
    }
    let source = if tag == Tag::Math { format!("$$\n{}\n$$", source.trim()) } else { source };
    let tasks = b.wants(Event::Toggle).then(|| source.clone());
    let marks = if tag == Tag::Markdown { highlights(b, &source) } else { Vec::new() };
    let mut md = Markdown::new(source)
        .streaming(flag(n, Prop::Streaming))
        .selectable(flag_or(n, Prop::Selectable, true))
        .images(shared.images(id));
    if let Some(fade) = num(n, Prop::Reveal) {
        md = md.reveal(fade);
    }
    // A link opens unless the app's `link` handler prevents it, as a page's links do.
    md = md.on_link_tx(move |s: &mut S, href: &str, tx: &mut Tx| {
        if !prevented(emit(s, id, Event::Link, Data::map([("href", Data::str(href))]), tx)) {
            let _ = tx.open_url(href);
        }
    });
    md = match tasks {
        Some(source) => md.on_task_tx(move |s: &mut S, block: &str, offset: usize, checked: bool, tx: &mut Tx| {
            let offset = Data::Num(utf16_of(&source, offset) as f64);
            let payload = Data::map([("block", Data::str(block)), ("offset", offset), ("checked", Data::Bool(checked))]);
            emit(s, id, Event::Toggle, payload, tx);
        }),
        None => md.tasks_read_only(),
    };
    if !marks.is_empty() {
        md = md.highlights(marks);
    }
    md.render(shared.style(b.env.dark))
}

fn case(s: Option<&str>) -> Case {
    match s {
        Some("sensitive") => Case::Sensitive,
        Some("folded") => Case::Folded(Fold::default()),
        _ => Case::Insensitive,
    }
}

/// `highlightText` (every match, the `current`th as the current one) and `highlights` (ranges of
/// the source in UTF-16 indices), each reachable by scrolling to `<id>-match-<n>`.
fn highlights<S>(b: &Build<S>, source: &str) -> Vec<(Vec<Range<usize>>, Highlight)> {
    let mut out: Vec<(Vec<Range<usize>>, Highlight)> = Vec::new();
    let key = |n: usize| format!("{}-match-{n}", b.key);
    let paint = |mut h: Highlight, v: &Data| {
        if let Some(c) = field(v, "color").and_then(|c| values::color(b.env, c)) {
            h = h.bg(c);
        }
        if let Some(c) = field(v, "fg").and_then(|c| values::color(b.env, c)) {
            h = h.fg(c);
        }
        if let Some(r) = field_num(v, "radius") {
            h = h.radius(r);
        }
        h
    };
    if let Some(v) = b.n.prop(Prop::HighlightText) {
        let query = v.as_str().or_else(|| field(v, "text").and_then(Data::as_str)).unwrap_or("");
        let current = field_num(v, "current").filter(|n| *n >= 0.0).map(|n| n as usize);
        let case = case(field(v, "case").and_then(Data::as_str));
        for (i, ranges) in rune_kit::markdown::find(source, query, case).into_iter().enumerate() {
            let h = if current == Some(i) { Highlight::current() } else { Highlight::new() };
            let h = paint(h, v).key(key(out.len()));
            out.push((ranges, h));
        }
    }
    if let Some(Data::List(l)) = b.n.prop(Prop::Highlights) {
        for v in l {
            let (Some(start), Some(end)) = (field_num(v, "start"), field_num(v, "end")) else { continue };
            let range = byte_of(source, start.max(0.0) as usize)..byte_of(source, end.max(0.0) as usize);
            let h = if field(v, "current").and_then(Data::as_bool) == Some(true) { Highlight::current() } else { Highlight::new() };
            let h = paint(h, v).key(key(out.len()));
            out.push((vec![range], h));
        }
    }
    out
}

/// `RuneContent.findMarkdown`: where `query` shows in the rendered `source`, as each match's
/// source ranges (`[start, end]` in UTF-16 indices), skipping markup.
pub(crate) fn find(args: &Data) -> Result<Data, String> {
    let source = args.get("source").and_then(Data::as_str).ok_or("findMarkdown needs a `source`")?;
    let query = args.get("query").and_then(Data::as_str).unwrap_or("");
    let at = |b: usize| Data::Num(utf16_of(source, b) as f64);
    let matches = rune_kit::markdown::find(source, query, case(args.get("case").and_then(Data::as_str)));
    let each = |ranges: Vec<Range<usize>>| Data::List(ranges.into_iter().map(|r| Data::List(vec![at(r.start), at(r.end)])).collect());
    Ok(Data::List(matches.into_iter().map(each).collect()))
}
