//! `markdown` (rune-kit's Markdown: streaming, links, tasks, code, math, diagrams and images),
//! `math` (display LaTeX) and `note` (Markdown with facts, steps and callouts).

use std::cell::{OnceCell, RefCell};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use rune::{El, Image, ImageCache, Tx, Waker};
use rune_effect_js::Data;
use rune_kit::{Markdown, MarkdownStyle, Note};

use super::props::{flag, flag_or, num, text, utf16_of};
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
    md.render(shared.style(b.env.dark))
}
