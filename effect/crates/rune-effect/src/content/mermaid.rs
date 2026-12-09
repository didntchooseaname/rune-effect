//! `mermaid`: one of rune-mermaid's 17 diagram types, drawn natively. A source nothing draws
//! from reports `error` and shows itself as code.

use rune::{El, text};
use rune_effect_js::Data;

use super::Build;
use super::props::text as text_prop;
use crate::protocol::{Event, Prop};
use crate::{EffectUi, HostState};

/// `RuneContent.mermaidSvg`: `{ source, dark, bare }` to a self-contained SVG document, in the
/// window's appearance unless `dark` says; `bare` leaves out the card around it.
pub(crate) fn svg(ui: &EffectUi, args: &Data) -> Result<Data, String> {
    let source = args.get("source").and_then(Data::as_str).ok_or("mermaidSvg needs a `source`")?;
    let dark = args.get("dark").and_then(Data::as_bool).unwrap_or_else(|| ui.seen.get().is_some_and(|s| s.dark));
    let style = ui.content.markdown.style(dark, false, crate::style::text_scale(&ui.options.text));
    let svg = if args.get("bare").and_then(Data::as_bool) == Some(true) {
        rune_kit::mermaid::try_svg_bare(source, &style)
    } else {
        rune_kit::mermaid::try_svg(source, &style)
    };
    svg.map(|s| Data::str(&s)).map_err(|e| e.to_string())
}

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let source = text_prop(b.n, Prop::Source).unwrap_or_default();
    let style = b.ui.content.markdown.style(b.env.dark, b.env.increased_contrast, b.env.text_scale);
    match rune_kit::mermaid::try_render(&source, &style) {
        Ok(el) => el,
        Err(e) => {
            if b.wants(Event::Error) {
                b.ui.content.report(b.id, Event::Error, Data::map([("message", Data::str(&e.to_string()))]));
            }
            let k = b.kit();
            text(source).font(k.ty.mono).color(k.c.text_weak).selectable(true)
        }
    }
}
