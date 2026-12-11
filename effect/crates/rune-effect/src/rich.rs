use std::ops::Range;

use rune::{
    Color, DecorationLine, DecorationStyle, Direction, El, Link, LinkPaint, PillStyle, Span, SpanFamily, TextCase, TextDecoration, TextHelp,
    TextHighlight,
};
use rune_effect_js::Data;

use crate::protocol::{Event, Prop, Tag};
use crate::style::{Env, values, weight};
use crate::tree::{Kind, Node, NodeId, Tree};

/// A `text` element's string and what its `span` children (and its own range props) mark in it.
#[derive(Default)]
pub(crate) struct Rich {
    pub(crate) text: String,
    spans: Vec<Span>,
    links: Vec<Link>,
    strikes: Vec<(usize, usize, Option<Color>)>,
    overlines: Vec<(usize, usize, Option<Color>)>,
    isolates: Vec<(Range<usize>, Direction)>,
    families: Vec<(Range<usize>, String)>,
    rings: Vec<(usize, usize, Color, f32)>,
    no_wrap: Vec<Range<usize>>,
    features: Vec<(Range<usize>, String)>,
    highlights: Vec<TextHighlight>,
    pills: Vec<(Range<usize>, PillStyle)>,
    double_underlines: Vec<(usize, usize, Option<Color>)>,
    double_strikes: Vec<(usize, usize, Option<Color>)>,
    baselines: Vec<(Range<usize>, f32)>,
    cases: Vec<(Range<usize>, TextCase)>,
    spoken: Vec<(Range<usize>, String)>,
    concealed: Vec<Range<usize>>,
    replaced: Vec<(Range<usize>, String)>,
    helps: Vec<TextHelp>,
    decorations: Vec<TextDecoration>,
}

impl Rich {
    pub(crate) fn of(tree: &Tree, id: NodeId, env: &Env) -> Self {
        let mut rich = Rich::default();
        if let Some(n) = tree.get(id) {
            for &c in &n.children {
                rich.push(tree, c, env);
            }
            let whole = 0..rich.text.len();
            rich.decorate(n, whole, env);
            rich.highlight(n, env);
        }
        rich
    }

    fn push(&mut self, tree: &Tree, id: NodeId, env: &Env) {
        let Some(n) = tree.get(id) else { return };
        match &n.kind {
            Kind::Text(t) => self.text.push_str(t),
            Kind::Element(Tag::Span) if n.prop(Prop::Hidden) != Some(&Data::Bool(true)) => {
                let start = self.text.len();
                for &c in &n.children {
                    self.push(tree, c, env);
                }
                let range = start..self.text.len();
                if !range.is_empty() {
                    self.span(id, n, range, env);
                }
            }
            _ => {}
        }
    }

    /// What a `span` sets over `range`.
    fn span(&mut self, id: NodeId, n: &Node, range: Range<usize>, env: &Env) {
        let color = |p: Prop| n.prop(p).and_then(|v| values::color(env, v));
        let plain = Span::new(range.start, range.end);
        let mut s = plain.clone();
        for (p, v) in &n.props {
            match (p, v) {
                (Prop::Color, v) => s.color = values::color(env, v),
                (Prop::Weight, Data::Num(w)) => s.weight = Some(*w as f32),
                (Prop::Weight, Data::Str(w)) => s.weight = weight(w),
                (Prop::Italic, Data::Bool(b)) => s.italic = *b,
                (Prop::Mono, Data::Bool(b)) => s.mono = *b,
                (Prop::Size, Data::Num(z)) if *z > 0.0 => s.size = Some(*z as f32),
                (Prop::Fill, v) => s.bg = values::color(env, v),
                (Prop::Pad, Data::Num(pad)) => s.bg_pad = *pad as f32,
                _ => {}
            }
        }
        if s != plain {
            self.spans.push(s);
        }
        // A span with `pillStyle` draws as one chip that never splits across lines.
        if let Some(look) = n.prop(Prop::PillStyle) {
            let paint = |k: &str| values::field(look, k).and_then(|c| values::color(env, c));
            let style = paint("fill").map_or(PillStyle::new(), |c| PillStyle::new().bg(c));
            self.pills.push((range.clone(), paint("color").map_or(style, |c| style.fg(c))));
        }
        self.decorate(n, range.clone(), env);
        if let Some(d) = n.prop(Prop::Dir).and_then(Data::as_str).and_then(direction) {
            self.isolates.push((range.clone(), d));
        }
        if let Some(c) = color(Prop::Outline) {
            let width = n.prop(Prop::OutlineWidth).and_then(Data::as_f32).unwrap_or(1.0);
            self.rings.push((range.start, range.end, c, width));
        }
        if n.prop(Prop::NoWrap) == Some(&Data::Bool(true)) {
            self.no_wrap.push(range.clone());
        }
        if let Some(Data::Str(f)) = n.prop(Prop::Family) {
            self.families.push((range.clone(), f.to_string()));
        }
        if let Some(Data::Str(f)) = n.prop(Prop::Features) {
            self.features.push((range.clone(), f.to_string()));
        }
        self.project(n, &range);
        let pressable = n.events & Event::Press.bit() != 0;
        let href = n.prop(Prop::Href).and_then(Data::as_str).filter(|h| !h.is_empty());
        if pressable || href.is_some() {
            let mut link = Link::new(range, id.to_string());
            if let Some(h) = href {
                link = link.href(h);
            }
            if let Some(r) = n.prop(Prop::Role).and_then(Data::as_str).and_then(crate::style::role) {
                link = link.role(r);
            }
            if let Some(Data::Str(l)) = n.prop(Prop::Label) {
                link = link.label(l.to_string());
            }
            if let Some(Data::Str(h)) = n.prop(Prop::Help) {
                link = link.help(h.to_string());
            }
            if let Some(c) = color(Prop::Hover) {
                link = link.hover(LinkPaint::new().bg(c));
            }
            if let Some(c) = color(Prop::Press) {
                link = link.pressed(LinkPaint::new().bg(c));
            }
            self.links.push(link);
        } else if let Some(Data::Str(h)) = n.prop(Prop::Help) {
            self.helps.push(TextHelp::new(range, h.to_string()));
        }
    }

    /// What a span changes of how its range draws or reads without changing the text: its
    /// baseline, case, what a screen reader says for it, and what it shows instead.
    fn project(&mut self, n: &Node, range: &Range<usize>) {
        if let Some(pt) = n.prop(Prop::BaselineOffset).and_then(Data::as_f32).filter(|pt| *pt != 0.0) {
            self.baselines.push((range.clone(), pt));
        }
        match n.prop(Prop::TextCase).and_then(Data::as_str) {
            Some("upper") => self.cases.push((range.clone(), TextCase::Uppercase)),
            Some("lower") => self.cases.push((range.clone(), TextCase::Lowercase)),
            _ => {}
        }
        if let Some(Data::Str(t)) = n.prop(Prop::A11yText) {
            self.spoken.push((range.clone(), t.to_string()));
        }
        if n.prop(Prop::Conceal) == Some(&Data::Bool(true)) {
            self.concealed.push(range.clone());
        }
        if let Some(Data::Str(t)) = n.prop(Prop::ReplaceWith) {
            self.replaced.push((range.clone(), t.to_string()));
        }
    }

    /// `underline`, `strike` and `overline` over `range`: `true` in the text's colour, or a colour.
    fn decorate(&mut self, n: &Node, range: Range<usize>, env: &Env) {
        let line = |p: Prop| match n.prop(p) {
            Some(Data::Bool(true)) => Some(None),
            Some(v) => values::color(env, v).map(Some),
            None => None,
        };
        if range.is_empty() {
            return;
        }
        if let Some(c) = line(Prop::Underline) {
            let mut s = Span::new(range.start, range.end);
            s.underline = Some(c.or_else(|| n.prop(Prop::Color).and_then(|v| values::color(env, v))).unwrap_or_else(|| env.text_color()));
            self.spans.push(s);
        }
        if let Some(c) = line(Prop::Strike) {
            self.strikes.push((range.start, range.end, c));
        }
        if let Some(c) = line(Prop::Overline) {
            self.overlines.push((range.start, range.end, c));
        }
        if let Some(c) = line(Prop::DoubleUnderline) {
            self.double_underlines.push((range.start, range.end, c));
        }
        if let Some(c) = line(Prop::DoubleStrike) {
            self.double_strikes.push((range.start, range.end, c));
        }
        if let Some(v) = n.prop(Prop::TextDecoration) {
            let own = &self.text[range.clone()];
            self.decorations.extend(decorations(v, own, range.start, env));
        }
    }

    /// `highlights` (UTF-16 ranges) and `highlightText` (every match, ignoring ASCII case).
    fn highlight(&mut self, n: &Node, env: &Env) {
        let paint = |v: &Data, range: Range<usize>| {
            let bg = values::field(v, "color").and_then(|c| values::color(env, c)).unwrap_or_else(|| default_mark(env));
            let mut h = TextHighlight::new(range, bg);
            h.fg = values::field(v, "fg").and_then(|c| values::color(env, c));
            if let Some(r) = values::field_num(v, "radius") {
                h.radius = r.max(0.0);
            }
            h
        };
        if let Some(Data::List(l)) = n.prop(Prop::Highlights) {
            for h in l {
                let (Some(a), Some(b)) = (values::field_num(h, "start"), values::field_num(h, "end")) else { continue };
                let (a, b) = (values::utf16_to_byte(&self.text, a.max(0.0) as usize), values::utf16_to_byte(&self.text, b.max(0.0) as usize));
                if a < b {
                    self.highlights.push(paint(h, a..b));
                }
            }
        }
        let query = match n.prop(Prop::HighlightText) {
            Some(Data::Str(q)) => Some((q.to_string(), Data::Nil)),
            Some(v @ Data::Map(_)) => values::field(v, "text").and_then(Data::as_str).map(|q| (q.to_owned(), v.clone())),
            _ => None,
        };
        if let Some((q, look)) = query.filter(|(q, _)| !q.is_empty()) {
            let (lower, q) = (self.text.to_ascii_lowercase(), q.to_ascii_lowercase());
            for (at, m) in lower.match_indices(&q).take(512) {
                self.highlights.push(paint(&look, at..at + m.len()));
            }
        }
    }

    pub(crate) fn has_links(&self) -> bool {
        !self.links.is_empty()
    }

    /// The text element, its spans and marks applied.
    pub(crate) fn element(self) -> El {
        let mut e = if self.spans.is_empty() { rune::text(self.text) } else { rune::rich(self.text, self.spans) };
        for link in self.links {
            e = e.link(link);
        }
        if !self.strikes.is_empty() {
            e = e.strikes(self.strikes);
        }
        if !self.overlines.is_empty() {
            e = e.overlines(self.overlines);
        }
        for (r, d) in self.isolates {
            e = e.isolate(r, d);
        }
        if !self.rings.is_empty() {
            e = e.span_rings(self.rings);
        }
        if !self.no_wrap.is_empty() {
            e = e.no_wrap_ranges(self.no_wrap);
        }
        for (r, f) in self.families {
            e = e.span_family(r, SpanFamily::named(f));
        }
        for (r, f) in self.features {
            e = e.span_features_css(r, &f);
        }
        if !self.highlights.is_empty() {
            e = e.text_highlights(self.highlights);
        }
        if !self.pills.is_empty() {
            e = e.pills(self.pills);
        }
        if !self.double_underlines.is_empty() {
            e = e.double_underlines(self.double_underlines);
        }
        if !self.double_strikes.is_empty() {
            e = e.double_strikes(self.double_strikes);
        }
        for (r, pt) in self.baselines {
            e = e.span_baseline_offset(r, pt);
        }
        if !self.cases.is_empty() {
            e = e.text_case_ranges(self.cases);
        }
        for (r, said) in self.spoken {
            e = e.a11y_replace(r, said);
        }
        if !self.concealed.is_empty() {
            e = e.conceal(self.concealed);
        }
        if !self.replaced.is_empty() {
            e = e.replace_ranges(self.replaced);
        }
        if !self.helps.is_empty() {
            e = e.text_helps(self.helps);
        }
        if !self.decorations.is_empty() {
            e = e.text_decorations(self.decorations);
        }
        e
    }
}

/// `textDecoration` over `text`, which starts at byte `base` of what is drawn: one line or a list.
/// `start` and `end` are UTF-16 offsets into `text` and default to all of it.
pub(crate) fn decorations(v: &Data, text: &str, base: usize, env: &Env) -> Vec<TextDecoration> {
    let one = |v: &Data| -> Option<TextDecoration> {
        let line = match values::field(v, "line").and_then(Data::as_str)? {
            "underline" => DecorationLine::Underline,
            "overline" => DecorationLine::Overline,
            "line-through" => DecorationLine::Strikethrough,
            _ => return None,
        };
        let style = match values::field(v, "style").and_then(Data::as_str) {
            None | Some("solid") => DecorationStyle::Solid,
            Some("double") => DecorationStyle::Double,
            Some("dotted") => DecorationStyle::Dotted,
            Some("dashed") => DecorationStyle::Dashed,
            Some("wavy") => DecorationStyle::Wavy,
            Some(_) => return None,
        };
        let at = |k: &str, or: usize| values::field_num(v, k).map_or(or, |i| values::utf16_to_byte(text, i.max(0.0) as usize));
        let (a, b) = (at("start", 0), at("end", text.len()));
        let mut d = TextDecoration::new(base + a..base + b.max(a), line).style(style);
        if let Some(c) = values::field(v, "color").and_then(|c| values::color(env, c)) {
            d = d.color(c);
        }
        if let Some(t) = values::field_num(v, "thickness") {
            d = d.thickness(t);
        }
        if let Some(o) = values::field_num(v, "offset") {
            d = d.offset(o);
        }
        Some(d)
    };
    match v {
        Data::List(l) => l.iter().filter_map(one).collect(),
        v => one(v).into_iter().collect(),
    }
}

fn default_mark(env: &Env) -> Color {
    rune::color::hex(if env.dark { "#8a6d0066" } else { "#ffd60a80" }).unwrap_or(Color::TRANSPARENT)
}

pub(crate) fn direction(s: &str) -> Option<Direction> {
    match s {
        "ltr" => Some(Direction::Ltr),
        "rtl" => Some(Direction::Rtl),
        "auto" => Some(Direction::Auto),
        _ => None,
    }
}

#[cfg(test)]
#[path = "rich_tests.rs"]
mod tests;
