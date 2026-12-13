//! Content elements: rune-kit's Markdown, code, diagrams, charts, tables, trees, zoom, rich
//! text, media and widgets. Each lives in its own module behind its Cargo feature; without it
//! the tag draws a note naming the feature.

// Without the kit, much of what the content elements share has no user.
#![cfg_attr(not(all(feature = "kit", feature = "media", feature = "spell")), allow(dead_code, unused_variables, irrefutable_let_patterns))]

#[cfg(feature = "kit")]
mod ansi;
mod calls;
mod editor;
mod lottie;
mod props;
mod rich_text;

#[cfg(feature = "kit")]
mod chart;
#[cfg(feature = "media")]
mod clip;
#[cfg(feature = "code")]
mod code;
#[cfg(feature = "code")]
mod diff;
#[cfg(feature = "markdown")]
mod markdown;
#[cfg(feature = "media")]
mod media;
#[cfg(feature = "mermaid")]
mod mermaid;
#[cfg(feature = "media")]
mod pcm;
#[cfg(feature = "kit")]
mod pickers;
#[cfg(feature = "kit")]
mod preview;
#[cfg(feature = "media")]
mod recording;
#[cfg(feature = "kit")]
mod search;
#[cfg(feature = "spell")]
mod spell;
#[cfg(feature = "kit")]
mod table;
#[cfg(feature = "media")]
mod thumbnail;
#[cfg(feature = "kit")]
mod tree_view;
#[cfg(feature = "media")]
mod voice;
#[cfg(feature = "kit")]
mod widgets;
#[cfg(feature = "kit")]
mod zoom;

use std::cell::RefCell;
use std::collections::HashMap;
#[cfg(feature = "kit")]
use std::rc::Rc;

use rune::{El, Tx, Waker};
use rune_effect_js::Data;

use crate::protocol::{Event, Prop, Tag, answer};
use crate::style::Env;
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

pub(crate) use calls::{Call, run as run_call};
pub(crate) use editor::{input_payload, new_edit, set_value, value_of};

/// Whether `tag` is drawn by this module.
pub(crate) fn is_content(tag: Tag) -> bool {
    matches!(
        tag,
        Tag::Markdown
            | Tag::Code
            | Tag::CodeEditor
            | Tag::Diff
            | Tag::Mermaid
            | Tag::Math
            | Tag::Note
            | Tag::BarChart
            | Tag::LineChart
            | Tag::Table
            | Tag::Tree
            | Tag::ImageZoom
            | Tag::ZoomPan
            | Tag::RichText
            | Tag::Video
            | Tag::Audio
            | Tag::Badge
            | Tag::Keybind
            | Tag::Spinner
            | Tag::Loader
            | Tag::ProgressCircle
            | Tag::RollingText
            | Tag::Card
            | Tag::ColorPicker
            | Tag::SplitPane
            | Tag::ImagePreview
            | Tag::PreviewFrame
            | Tag::Thumbnail
            | Tag::Skeleton
            | Tag::Callout
            | Tag::DescriptionList
            | Tag::Lottie
            | Tag::AnsiLog
            | Tag::NumberPad
            | Tag::WheelPicker
    )
}

/// Editors read live `TextEdit` state, as inputs do: never memoized, keys go to the field.
pub(crate) fn is_editor(tag: Tag) -> bool {
    matches!(tag, Tag::CodeEditor | Tag::RichText)
}

/// The events a content element wires itself, which an element's common handlers leave to it:
/// an editor's keys, a rich text pill's press, a preview's keys and closing, a callout's close
/// button and a split pane's overlay.
pub(crate) fn own_events(tag: Tag) -> crate::protocol::EventMask {
    match tag {
        Tag::CodeEditor => Event::KeyDown.bit(),
        Tag::RichText => Event::KeyDown.bit() | Event::Press.bit(),
        Tag::ImagePreview | Tag::PreviewFrame => Event::KeyDown.bit() | Event::Dismiss.bit(),
        Tag::Callout | Tag::SplitPane => Event::Dismiss.bit(),
        _ => 0,
    }
}

/// The state content elements keep between frames, by node.
pub(crate) enum Entry {
    Editor(editor::Editor),
    #[cfg(feature = "kit")]
    Table(Box<table::TableEntry>),
    #[cfg(feature = "kit")]
    Tree(Box<tree_view::TreeEntry>),
    #[cfg(feature = "kit")]
    Zoom(zoom::ZoomEntry),
    #[cfg(feature = "kit")]
    Chart(chart::ChartEntry),
    #[cfg(feature = "kit")]
    Color(widgets::ColorEntry),
    #[cfg(feature = "code")]
    Diff(Box<diff::DiffEntry>),
    #[cfg(feature = "media")]
    Media(media::MediaEntry),
    #[cfg(feature = "kit")]
    Preview(Box<preview::PreviewEntry>),
    #[cfg(feature = "media")]
    Thumb(thumbnail::ThumbEntry),
    Lottie(Box<lottie::LottieEntry>),
    #[cfg(feature = "kit")]
    Ansi(Box<ansi::AnsiEntry>),
    #[cfg(feature = "kit")]
    Wheel(Box<pickers::WheelEntry>),
}

#[derive(Default)]
pub(crate) struct Content {
    pub(crate) entries: HashMap<NodeId, Entry>,
    pub(crate) fallback: Fallback,
    /// Events found while drawing (a diagram that doesn't parse), sent on the next poll.
    reports: RefCell<Vec<(NodeId, Event, Data)>>,
    /// Nodes whose drawing changed outside their props, rebuilt on the next poll.
    stale: Vec<NodeId>,
    waker: Option<Waker>,
    #[cfg(feature = "kit")]
    kits: ByKit<rune_kit::Kit>,
    #[cfg(feature = "markdown")]
    pub(crate) markdown: markdown::Shared,
    #[cfg(feature = "media")]
    recording: recording::Recording,
    #[cfg(feature = "media")]
    pcm: pcm::Pcm,
    lottie: Option<rune::LottieCache>,
}

/// What a lens reads for a node that is gone: rows still mounted can ask once after it's freed.
#[derive(Default)]
pub(crate) struct Fallback {
    #[cfg(feature = "kit")]
    pub(crate) table: rune_kit::TableState,
    #[cfg(feature = "kit")]
    pub(crate) tree: rune_kit::TreeModel<tree_view::Item>,
    #[cfg(feature = "kit")]
    pub(crate) stage: rune_kit::StageZoom,
    #[cfg(feature = "kit")]
    pub(crate) pan: rune_kit::ZoomPan,
    #[cfg(feature = "kit")]
    pub(crate) preview: rune_kit::ImageZoom,
    #[cfg(feature = "code")]
    pub(crate) diff: rune_kit::diff::DiffState,
    #[cfg(feature = "kit")]
    pub(crate) ansi: rune_kit::AnsiLog,
    #[cfg(feature = "kit")]
    pub(crate) wheel: rune_kit::WheelPickerState,
}

impl Content {
    pub(crate) fn set_waker(&mut self, waker: Waker) {
        #[cfg(feature = "markdown")]
        self.markdown.set_waker(waker.clone());
        self.waker = Some(waker);
    }

    pub(crate) fn forget(&mut self, id: NodeId) {
        self.entries.remove(&id);
        #[cfg(feature = "markdown")]
        self.markdown.forget(id);
    }

    #[cfg(feature = "kit")]
    /// The kit content draws with: light or dark, with the system's increased contrast, and its
    /// text at `scale` times the kit's own.
    pub(crate) fn kit(&self, dark: bool, contrast: bool, scale: f32) -> Rc<rune_kit::Kit> {
        self.kits.get((dark, contrast, scale.to_bits()), || neutral_kit(dark, contrast, scale))
    }

    #[cfg_attr(not(feature = "mermaid"), allow(dead_code))]
    pub(crate) fn report(&self, id: NodeId, event: Event, payload: Data) {
        self.reports.borrow_mut().push((id, event, payload));
        if let Some(w) = &self.waker {
            w();
        }
    }

    pub(crate) fn stale(&mut self, id: NodeId) {
        if !self.stale.contains(&id) {
            self.stale.push(id);
        }
    }
}

/// rune-kit's neutral kit, light or dark, with more contrast, its text at `scale` times its own.
#[cfg(feature = "kit")]
pub(crate) fn neutral_kit(dark: bool, contrast: bool, scale: f32) -> rune_kit::Kit {
    let kit = rune_kit::Kit::neutral(dark);
    let kit = if contrast { kit.increased_contrast() } else { kit };
    if (scale - 1.0).abs() < 1e-6 { kit } else { kit.with_text_scale(scale) }
}

/// Light or dark, increased contrast, and the text scale's bits.
#[cfg(feature = "kit")]
pub(crate) type KitKey = (bool, bool, u32);

/// What is built from a kit, by `KitKey`: light and dark, with and without more contrast, for a
/// text scale and the one before it. Older ones are dropped.
#[cfg(feature = "kit")]
pub(crate) struct ByKit<T>(RefCell<std::collections::VecDeque<(KitKey, Rc<T>)>>);

#[cfg(feature = "kit")]
impl<T> Default for ByKit<T> {
    fn default() -> Self {
        ByKit(RefCell::new(std::collections::VecDeque::new()))
    }
}

#[cfg(feature = "kit")]
impl<T> ByKit<T> {
    const KEPT: usize = 8;

    pub(crate) fn get(&self, key: KitKey, make: impl FnOnce() -> T) -> Rc<T> {
        if let Some((_, v)) = self.0.borrow().iter().find(|(k, _)| *k == key) {
            return v.clone();
        }
        let v = Rc::new(make());
        let mut kept = self.0.borrow_mut();
        if kept.len() >= Self::KEPT {
            kept.pop_front();
        }
        kept.push_back((key, v.clone()));
        v
    }
}

/// What a content element is drawn from.
pub(crate) struct Build<'a, S> {
    pub(crate) ui: &'a EffectUi,
    /// The app's state, for components that read it while they build (tables, trees, diffs).
    pub(crate) state: Option<&'a S>,
    pub(crate) id: NodeId,
    pub(crate) n: &'a Node,
    pub(crate) env: &'a Env,
    pub(crate) key: String,
    #[cfg(feature = "kit")]
    kit: std::cell::OnceCell<Rc<rune_kit::Kit>>,
}

impl<'a, S> Build<'a, S> {
    pub(crate) fn new(ui: &'a EffectUi, state: Option<&'a S>, id: NodeId, n: &'a Node, env: &'a Env, key: String) -> Self {
        Build {
            ui,
            state,
            id,
            n,
            env,
            key,
            #[cfg(feature = "kit")]
            kit: std::cell::OnceCell::new(),
        }
    }

    pub(crate) fn wants(&self, event: Event) -> bool {
        self.n.events & event.bit() != 0
    }

    /// The kit for the environment: light or dark, its contrast, and the app's text size.
    #[cfg(feature = "kit")]
    pub(crate) fn kit(&self) -> &rune_kit::Kit {
        self.kit.get_or_init(|| self.ui.content.kit(self.env.dark, self.env.increased_contrast, self.env.text_scale))
    }
}

/// Draws the content element `b` names; `children` are its drawn children, for those that hold
/// some (`zoomPan`, `card`, `splitPane`).
pub(crate) fn element<S: HostState>(b: &Build<S>, children: Vec<El>) -> El {
    let Some(tag) = b.n.tag() else { return rune::el() };
    match tag {
        Tag::RichText => rich_text::build(b),
        Tag::Lottie => lottie::build(b),
        #[cfg(feature = "kit")]
        Tag::AnsiLog => ansi::build(b),
        #[cfg(feature = "kit")]
        Tag::NumberPad => pickers::number_pad(b),
        #[cfg(feature = "kit")]
        Tag::WheelPicker => pickers::wheel(b),
        #[cfg(feature = "markdown")]
        Tag::Markdown | Tag::Math | Tag::Note => markdown::build(b, tag),
        #[cfg(feature = "code")]
        Tag::Code => code::view(b),
        #[cfg(feature = "code")]
        Tag::CodeEditor => code::editor(b),
        #[cfg(feature = "code")]
        Tag::Diff => diff::build(b),
        #[cfg(feature = "mermaid")]
        Tag::Mermaid => mermaid::build(b),
        #[cfg(feature = "kit")]
        Tag::BarChart | Tag::LineChart => chart::build(b, tag),
        #[cfg(feature = "kit")]
        Tag::Table => table::build(b),
        #[cfg(feature = "kit")]
        Tag::Tree => tree_view::build(b),
        #[cfg(feature = "kit")]
        Tag::ImageZoom => zoom::stage(b),
        #[cfg(feature = "kit")]
        Tag::ZoomPan => zoom::canvas(b, children),
        #[cfg(feature = "media")]
        Tag::Video | Tag::Audio => media::build(b),
        #[cfg(feature = "media")]
        Tag::Thumbnail => thumbnail::build(b),
        #[cfg(feature = "kit")]
        Tag::ImagePreview => preview::image(b),
        #[cfg(feature = "kit")]
        Tag::PreviewFrame => preview::frame(b, children),
        #[cfg(feature = "kit")]
        Tag::Badge
        | Tag::Keybind
        | Tag::Spinner
        | Tag::Loader
        | Tag::ProgressCircle
        | Tag::RollingText
        | Tag::Card
        | Tag::ColorPicker
        | Tag::SplitPane
        | Tag::Skeleton
        | Tag::Callout
        | Tag::DescriptionList => widgets::build(b, tag, children),
        _ => missing(b, tag),
    }
}

/// A tag whose Cargo feature this build left out.
fn missing<S>(b: &Build<S>, tag: Tag) -> El {
    let feature = match tag {
        Tag::Markdown | Tag::Note => "markdown",
        Tag::Math => "math",
        Tag::Mermaid => "mermaid",
        Tag::Code | Tag::CodeEditor | Tag::Diff => "code",
        Tag::Video | Tag::Audio | Tag::Thumbnail => "media",
        _ => "kit",
    };
    let note = format!("<{}> needs rune-effect's `{feature}` feature", tag.name());
    rune::text(note).font(b.env.text).color(b.env.color("text-secondary").unwrap_or(b.env.text_color()))
}

/// A placeholder for a component that reads the app's state, drawn by `EffectUi::view` for a
/// state type other than `EffectUi` (use `EffectUi::view_in`).
#[cfg(feature = "kit")]
pub(crate) fn needs_state<S>(b: &Build<S>) -> El {
    let note = format!("<{}> needs `EffectUi::view_in` with the app's state", b.n.tag().map_or("?", Tag::name));
    rune::text(note).font(b.env.text).color(b.env.text_color())
}

/// Checks a content prop's value; `None` for props this module doesn't own.
pub(crate) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    props::check(prop, v)
}

/// Brings a content node's state up to date with its props.
pub(crate) fn sync(ui: &mut EffectUi, id: NodeId) {
    let bridge = ui.bridge.clone();
    let tree = bridge.tree.borrow();
    let Some(n) = tree.get(id) else { return };
    let Some(tag) = n.tag() else { return };
    match tag {
        Tag::CodeEditor | Tag::RichText => editor::sync(ui, id, n, tag),
        Tag::Lottie => lottie::sync(&mut ui.content, id, n),
        #[cfg(feature = "kit")]
        Tag::AnsiLog => ansi::sync(&mut ui.content, id, n),
        #[cfg(feature = "kit")]
        Tag::WheelPicker => pickers::sync_wheel(&mut ui.content, id, n),
        #[cfg(feature = "kit")]
        Tag::Table => table::sync(&mut ui.content, id, n),
        #[cfg(feature = "kit")]
        Tag::Tree => tree_view::sync(&mut ui.content, id, n),
        #[cfg(feature = "kit")]
        Tag::ImageZoom | Tag::ZoomPan => zoom::sync(&mut ui.content, id, tag),
        #[cfg(feature = "kit")]
        Tag::BarChart | Tag::LineChart => chart::sync(&mut ui.content, id),
        #[cfg(feature = "code")]
        Tag::Diff => diff::sync(&mut ui.content, id, n),
        #[cfg(feature = "media")]
        Tag::Video | Tag::Audio => media::sync(&mut ui.content, id, n, tag),
        #[cfg(feature = "media")]
        Tag::Thumbnail => thumbnail::sync(&mut ui.content, id, n),
        #[cfg(feature = "kit")]
        Tag::ImagePreview => preview::sync(&mut ui.content, id),
        _ => {}
    }
}

/// Sends what content elements observed since the last poll; true when one must draw again.
pub(crate) fn poll(ui: &mut EffectUi, now: f64, tx: &mut Tx) -> bool {
    #[cfg_attr(not(any(feature = "markdown", feature = "kit")), allow(unused_mut))]
    let mut stale = std::mem::take(&mut ui.content.stale);
    #[cfg(feature = "markdown")]
    stale.extend(ui.content.markdown.poll(&ui.bridge.tree.borrow()));
    #[cfg(feature = "kit")]
    stale.extend(preview::poll(&mut ui.content, now, tx));
    #[cfg(not(feature = "kit"))]
    let _ = now;
    #[cfg(feature = "media")]
    let observed: Vec<(NodeId, Event, Data)> = media::poll(&mut ui.content, tx).into_iter().chain(thumbnail::poll(&mut ui.content)).collect();
    #[cfg(not(feature = "media"))]
    let observed: Vec<(NodeId, Event, Data)> = Vec::new();
    let reduced_motion = ui.seen.get().is_some_and(|s| s.reduced_motion);
    let (played, started) = lottie::poll(&mut ui.content, &ui.bridge.tree.borrow(), now, reduced_motion, tx);
    stale.extend(started);
    let reports = ui.content.reports.take();
    for id in &stale {
        ui.bridge.tree.borrow_mut().touch(*id);
    }
    for (id, event, payload) in observed.into_iter().chain(played).chain(reports) {
        if ui.wants(id, event) {
            ui.dispatch(id, event, payload, tx);
        }
    }
    !stale.is_empty()
}

/// Sends `event` to the node when its app handles it; the answer's bits, 0 otherwise.
pub(crate) fn emit<S: HostState>(s: &mut S, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
    let ui = s.effect_ui_mut();
    if !ui.wants(id, event) {
        return 0;
    }
    ui.dispatch(id, event, payload, tx)
}

/// Whether the app prevented the default of an event it was sent.
pub(crate) fn prevented(bits: u32) -> bool {
    bits & answer::PREVENTED != 0
}

/// The node's entry for a handler that changes it: its element draws again.
pub(crate) fn entry_mut(ui: &mut EffectUi, id: NodeId) -> Option<&mut Entry> {
    ui.bridge.tree.borrow_mut().touch(id);
    ui.content.entries.get_mut(&id)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests;
