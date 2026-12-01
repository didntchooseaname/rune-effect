use icu_list::ListFormatter;
use icu_list::options::{ListFormatterOptions, ListLength};
use icu_locale_core::Locale;

use super::parts::{Pieces, Sink};
use super::{Error, Natives, State, data_error, js, locale};

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("lfNew", |ctx, s: &State, args| {
        let (key, tag, kind, style) = (args.str(0)?, args.str(1)?, args.str(2)?, args.str(3)?);
        js(ctx, s.lf.borrow_mut().id(key, || ListFormat::new(&tag, &kind, &style))?)
    })?;
    n.def("lfFormat", |ctx, s: &State, args| {
        let f = s.lf.borrow().get(args.id(0)?)?;
        js(ctx, f.format(&args.strings(1)?).text())
    })?;
    n.def("lfParts", |ctx, s: &State, args| {
        let f = s.lf.borrow().get(args.id(0)?)?;
        f.format(&args.strings(1)?).to_js(ctx, None)
    })
}

pub(crate) struct ListFormat {
    formatter: ListFormatter,
}

impl ListFormat {
    /// `kind` is `conjunction`, `disjunction` or `unit`; `style` is `long`, `short` or `narrow`.
    pub(crate) fn new(tag: &str, kind: &str, style: &str) -> Result<Self, Error> {
        let locale: Locale = locale::parse(tag)?;
        let length = match style {
            "short" => ListLength::Short,
            "narrow" => ListLength::Narrow,
            _ => ListLength::Wide,
        };
        let options = ListFormatterOptions::default().with_length(length);
        let prefs = (&locale).into();
        let formatter = match kind {
            "disjunction" => ListFormatter::try_new_or(prefs, options),
            "unit" => ListFormatter::try_new_unit(prefs, options),
            _ => ListFormatter::try_new_and(prefs, options),
        };
        Ok(Self { formatter: formatter.map_err(data_error)? })
    }

    pub(crate) fn format(&self, items: &[String]) -> Pieces {
        let sink = Sink::of(&self.formatter.format(items.iter()));
        let mut out = Pieces::default();
        let mut at = 0;
        let mut elements: Vec<_> = sink.spans.iter().filter(|s| s.part.value == "element").collect();
        elements.sort_by_key(|s| s.start);
        for e in elements {
            out.push("literal", &sink.text[at..e.start]);
            out.0.push(super::parts::Piece { kind: "element", text: sink.text[e.start..e.end].to_owned(), source: None });
            at = e.end;
        }
        out.push("literal", &sink.text[at..]);
        out
    }
}

#[cfg(test)]
#[path = "list_tests.rs"]
mod tests;
