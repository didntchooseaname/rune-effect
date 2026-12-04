//! `mermaid`: one of rune-mermaid's 17 diagram types, drawn natively. A source nothing draws
//! from reports `error` and shows itself as code.

use rune::{El, text};
use rune_effect_js::Data;

use super::Build;
use super::props::text as text_prop;
use crate::HostState;
use crate::protocol::{Event, Prop};

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let source = text_prop(b.n, Prop::Source).unwrap_or_default();
    let style = b.ui.content.markdown.style(b.env.dark);
    match rune_kit::mermaid::try_render(&source, style) {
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
