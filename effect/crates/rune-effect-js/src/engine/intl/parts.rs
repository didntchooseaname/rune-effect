use std::fmt;

use rquickjs::{Array, Ctx, Object};
use writeable::{Part, PartsWrite, TryWriteable, Writeable};

use super::{Error, Out};

/// Collects formatted text with the byte spans of each annotated part.
#[derive(Default, Debug)]
pub(crate) struct Sink {
    pub(crate) text: String,
    pub(crate) spans: Vec<Span>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Span {
    pub(crate) start: usize,
    pub(crate) end: usize,
    pub(crate) part: Part,
}

impl fmt::Write for Sink {
    fn write_str(&mut self, s: &str) -> fmt::Result {
        self.text.push_str(s);
        Ok(())
    }
}

impl PartsWrite for Sink {
    type SubPartsWrite = Self;

    fn with_part(&mut self, part: Part, mut f: impl FnMut(&mut Self) -> fmt::Result) -> fmt::Result {
        let start = self.text.len();
        f(self)?;
        if self.text.len() > start {
            self.spans.push(Span { start, end: self.text.len(), part });
        }
        Ok(())
    }
}

impl Sink {
    pub(crate) fn of(w: &impl Writeable) -> Self {
        let mut sink = Self::default();
        // Writing to a String cannot fail.
        let _ = w.write_to_parts(&mut sink);
        sink
    }

    /// Splits the text into runs labeled with the innermost span that `keep` accepts.
    pub(crate) fn segments(&self, keep: impl Fn(&Span) -> bool) -> Vec<(usize, usize, Option<Span>)> {
        let spans: Vec<Span> = self.spans.iter().filter(|s| keep(s)).copied().collect();
        let inner = |at: usize| spans.iter().filter(|s| s.start <= at && at < s.end).min_by_key(|s| s.end - s.start).copied();
        let step = |at: usize| at + self.text[at..].chars().next().map_or(1, char::len_utf8);
        let mut out = Vec::new();
        let mut i = 0;
        while i < self.text.len() {
            let current = inner(i);
            let mut j = step(i);
            while j < self.text.len() && inner(j) == current {
                j = step(j);
            }
            out.push((i, j, current));
            i = j;
        }
        out
    }

    pub(crate) fn try_of<W: TryWriteable>(w: &W) -> Result<Self, Error> {
        let mut sink = Self::default();
        match w.try_write_to_parts(&mut sink) {
            Ok(Ok(())) => Ok(sink),
            _ => Err(Error::Range("value cannot be formatted with this pattern".into())),
        }
    }
}

/// One `{ type, value }` entry of a `formatToParts` result.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Piece {
    pub(crate) kind: &'static str,
    pub(crate) text: String,
    pub(crate) source: Option<&'static str>,
}

#[derive(Default, Debug, PartialEq, Eq)]
pub(crate) struct Pieces(pub(crate) Vec<Piece>);

impl Pieces {
    pub(crate) fn push(&mut self, kind: &'static str, text: &str) {
        self.push_with(kind, text, None);
    }

    pub(crate) fn push_with(&mut self, kind: &'static str, text: &str, source: Option<&'static str>) {
        if text.is_empty() {
            return;
        }
        if let Some(last) = self.0.last_mut()
            && last.kind == kind
            && last.source == source
            && (kind == "literal" || kind == "currency" || kind == "compact")
        {
            last.text.push_str(text);
            return;
        }
        self.0.push(Piece { kind, text: text.to_owned(), source });
    }

    pub(crate) fn text(&self) -> String {
        self.0.iter().map(|p| p.text.as_str()).collect()
    }

    /// `[{ type, value, [extra.0]: extra.1 }]`
    pub(crate) fn to_js<'js>(&self, ctx: &Ctx<'js>, extra: Option<(&str, &str)>) -> Out<'js> {
        let a = Array::new(ctx.clone())?;
        for (i, p) in self.0.iter().enumerate() {
            let o = Object::new(ctx.clone())?;
            o.set("type", p.kind)?;
            o.set("value", p.text.as_str())?;
            if let Some(source) = p.source {
                o.set("source", source)?;
            }
            if let Some((k, v)) = extra
                && p.kind != "literal"
            {
                o.set(k, v)?;
            }
            a.set(i, o)?;
        }
        Ok(a.into_value())
    }
}

/// Splits affix text so whitespace and bidi marks stay literals around the symbols.
/// `sign` is the displayed sign symbol and its part type; it is matched once.
pub(crate) fn push_affix(out: &mut Pieces, text: &str, symbol: &'static str, sign: &mut Option<(&str, &'static str)>) {
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let pending = sign.filter(|(s, _)| !s.is_empty());
        if is_literal_char(c) {
            out.push("literal", &rest[..c.len_utf8()]);
            rest = &rest[c.len_utf8()..];
        } else if let Some((s, kind)) = pending
            && rest.starts_with(s)
        {
            out.push(kind, s);
            rest = &rest[s.len()..];
            *sign = None;
        } else {
            let end = rest
                .char_indices()
                .find(|&(i, c)| i > 0 && (is_literal_char(c) || pending.is_some_and(|(s, _)| rest[i..].starts_with(s))))
                .map_or(rest.len(), |(i, _)| i);
            let kind = if symbol == "percentSign" && !rest[..end].chars().any(is_percent) { "literal" } else { symbol };
            out.push(kind, &rest[..end]);
            rest = &rest[end..];
        }
    }
}

pub(crate) fn is_literal_char(c: char) -> bool {
    c.is_whitespace() || matches!(c, '\u{200e}' | '\u{200f}' | '\u{061c}' | '\u{202f}' | '\u{a0}' | '(' | ')')
}

fn is_percent(c: char) -> bool {
    matches!(c, '%' | '٪' | '‰' | '؉' | '﹪' | '％')
}
