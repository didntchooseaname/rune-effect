//! `markdown` (rune-kit's Markdown: streaming, links, tasks, code, math, diagrams and images),
//! `math` (display LaTeX) and `note` (Markdown with facts, steps and callouts).

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::rc::Rc;

use rune::{El, Image, ImageCache, PillStyle, RevealUnit, Tx, Waker};
use rune_effect_js::Data;
use rune_kit::markdown::{Dialect, find_with};
use rune_kit::search::Fold;
use rune_kit::{Case, Highlight, Markdown, MarkdownStyle, Note, TextLink};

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
    styles: super::ByKit<MarkdownStyle>,
    plain_keys: super::ByKit<MarkdownStyle>,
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

    /// Markdown's look in the kit content draws with (`Content::kit`).
    pub(crate) fn style(&self, dark: bool, contrast: bool, scale: f32) -> Rc<MarkdownStyle> {
        self.styles.get((dark, contrast, scale.to_bits()), || MarkdownStyle::from_kit(&super::neutral_kit(dark, contrast, scale)))
    }

    /// The same look with shortcut code spans drawn as code rather than keycaps.
    fn plain_keys(&self, dark: bool, contrast: bool, scale: f32) -> Rc<MarkdownStyle> {
        self.plain_keys.get((dark, contrast, scale.to_bits()), || (*self.style(dark, contrast, scale)).clone().shortcut_keycaps(false))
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
    let dialect = dialect(n.prop(Prop::Dialect));
    let marks = if tag == Tag::Markdown { highlights(b, &source, dialect) } else { Vec::new() };
    let mut md = Markdown::new(source)
        .dialect(dialect)
        .streaming(flag(n, Prop::Streaming))
        .selectable(flag_or(n, Prop::Selectable, true))
        .images(shared.images(id));
    if let Some(Data::List(l)) = n.prop(Prop::LinkTargets) {
        let prefixes: Vec<String> = l.iter().filter_map(super::props::data_text).collect();
        md = md.link_targets(move |url: &str| prefixes.iter().any(|p| url.starts_with(p.as_str())));
    }
    let patterns = text_links(n.prop(Prop::TextLinks));
    if !patterns.is_empty() {
        md = md.text_links(patterns.clone(), move |run: &str| link_run(run, &patterns));
    }
    if let Some(fade) = num(n, Prop::Reveal) {
        md = md.reveal(fade);
    }
    if n.prop(Prop::RevealUnit).and_then(Data::as_str) == Some("grapheme") {
        md = md.reveal_unit(RevealUnit::Grapheme);
    }
    if let Some(on) = n.prop(Prop::StreamingMotion).and_then(Data::as_bool) {
        md = md.streaming_motion(on);
    }
    let pills = link_pills(b);
    if !pills.is_empty() {
        let ready = shared.images.borrow().get(&id).map_or(0, |i| i.borrow().ready);
        md = md.link_pill_key((format!("{:?}", n.prop(Prop::LinkPills)), ready));
        let images = shared.images(id);
        md = md.link_pill(move |url: &str| {
            let (_, style, image) = pills.iter().find(|(prefix, ..)| url.starts_with(prefix.as_str()))?;
            Some((*style, image.as_deref().and_then(&images).map(|i| i.pixels().clone())))
        });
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
    let keycaps = n.prop(Prop::ShortcutKeycaps).and_then(Data::as_bool).unwrap_or(true);
    let (dark, contrast, scale) = (b.env.dark, b.env.increased_contrast, b.env.text_scale);
    let style = if keycaps { shared.style(dark, contrast, scale) } else { shared.plain_keys(dark, contrast, scale) };
    md.render(&style)
}

/// `linkPills`: the links drawn as chips, by destination prefix, each with its look and a picture
/// at its start.
fn link_pills<S>(b: &Build<S>) -> Vec<(String, PillStyle, Option<String>)> {
    let Some(Data::List(l)) = b.n.prop(Prop::LinkPills) else { return Vec::new() };
    let c = |v: &Data, k: &str| field(v, k).and_then(|x| values::color(b.env, x));
    l.iter()
        .filter_map(|v| {
            let prefix = field(v, "prefix").and_then(super::props::data_text)?;
            let mut style = PillStyle::new();
            if let Some(fill) = c(v, "fill") {
                style = style.bg(fill);
            }
            if let Some(color) = c(v, "color") {
                style = style.fg(color);
            }
            if let Some(ring) = c(v, "ring") {
                style = style.ring(ring, field_num(v, "ringWidth").unwrap_or(1.0));
            }
            if let Some(r) = field_num(v, "radius") {
                style = style.radius(r);
            }
            let image = field(v, "image").and_then(Data::as_str).filter(|s| !s.is_empty()).map(str::to_owned);
            Some((prefix, style, image))
        })
        .collect()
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
fn highlights<S>(b: &Build<S>, source: &str, dialect: Dialect) -> Vec<(Vec<Range<usize>>, Highlight)> {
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
        for (i, ranges) in find_with(source, query, case, dialect).into_iter().enumerate() {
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
    let matches = find_with(source, query, case(args.get("case").and_then(Data::as_str)), dialect(args.get("dialect")));
    let each = |ranges: Vec<Range<usize>>| Data::List(ranges.into_iter().map(|r| Data::List(vec![at(r.start), at(r.end)])).collect());
    Ok(Data::List(matches.into_iter().map(each).collect()))
}

/// `dialect`: how the source parses (autolinks, hard breaks, raw HTML as text, math suffixes).
fn dialect(v: Option<&Data>) -> Dialect {
    let d = Dialect::new();
    let Some(v) = v else { return d };
    let on = |k: &str, default: bool| field(v, k).and_then(Data::as_bool).unwrap_or(default);
    d.autolink(on("autolink", true)).hard_breaks(on("hardBreaks", false)).html_as_text(on("htmlAsText", false)).math_allow_suffix(on("mathAllowSuffix", false))
}

/// A `textLinks` pattern: every occurrence of a text, or a prefix and the word after it.
#[derive(Clone, Debug, Hash, PartialEq)]
enum Pattern {
    Text { text: String, target: String, label: Option<String> },
    Prefix { prefix: String, target: String },
}

/// The most `textLinks` patterns a document takes.
const MAX_PATTERNS: usize = 256;

fn text_links(v: Option<&Data>) -> Vec<Pattern> {
    let Some(Data::List(l)) = v else { return Vec::new() };
    let s = |p: &Data, k: &str| field(p, k).and_then(super::props::data_text);
    l.iter()
        .take(MAX_PATTERNS)
        .filter_map(|p| {
            let target = s(p, "target")?;
            match (s(p, "text"), s(p, "prefix")) {
                (Some(text), _) if !text.is_empty() => Some(Pattern::Text { text, target, label: s(p, "label") }),
                (_, Some(prefix)) if !prefix.is_empty() => Some(Pattern::Prefix { prefix, target }),
                _ => None,
            }
        })
        .collect()
}

fn word_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '-' | '/')
}

/// The links `patterns` find in one run of text. A prefix starts a word and links the word after
/// it to its target followed by that word (`#` and `issue:` link `#42` to `issue:42`).
fn link_run(run: &str, patterns: &[Pattern]) -> Vec<TextLink> {
    let mut out = Vec::new();
    for p in patterns {
        match p {
            Pattern::Text { text, target, label } => {
                for (at, m) in run.match_indices(text.as_str()) {
                    let link = TextLink::new(at..at + m.len(), target.clone());
                    out.push(match label {
                        Some(l) => link.text(l.clone()),
                        None => link,
                    });
                }
            }
            Pattern::Prefix { prefix, target } => {
                for (at, _) in run.match_indices(prefix.as_str()) {
                    if run[..at].chars().next_back().is_some_and(word_char) {
                        continue;
                    }
                    let rest = &run[at + prefix.len()..];
                    let mut word = rest.find(|c: char| !word_char(c)).map_or(rest, |end| &rest[..end]);
                    // A word ends before trailing hyphens and slashes, as a sentence does.
                    word = word.trim_end_matches(['-', '/']);
                    if !word.is_empty() {
                        out.push(TextLink::new(at..at + prefix.len() + word.len(), format!("{target}{word}")));
                    }
                }
            }
        }
    }
    out
}
