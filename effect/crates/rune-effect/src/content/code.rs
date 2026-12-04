//! `code` (highlighted, selectable code) and `codeEditor` (rune-kit's `CodeEditor`, controlled:
//! `value` and `selection` in, `input`, `select` and `submit` out).

use rune::{El, Tx, col, row, text};
use rune_kit::CodeEditor;
use rune_kit::syntax::{SyntaxTheme, highlight};

use super::props::{flag, flag_or, num, points, str, text as text_prop};
use super::{Build, editor, emit, prevented};
use crate::protocol::{Event, Prop};
use crate::HostState;

pub(crate) fn view<S: HostState>(b: &Build<S>) -> El {
    let (n, k) = (b.n, b.kit());
    let source = text_prop(n, Prop::Source).unwrap_or_default();
    let language = str(n, Prop::Language);
    let theme = SyntaxTheme::from_kit(k);
    let spans = theme.spans(&highlight(language, &source), 0);
    let font = k.ty.mono;
    let lines = source.lines().count().max(1);
    let mut code = text(source).font(font).color(k.c.text_base).spans(spans).selectable(true);
    let wrap = flag(n, Prop::SoftWrap);
    code = if wrap { code.wrap() } else { code.single_line() };
    let mut body = row().items_start().gap(12.0);
    if flag(n, Prop::LineNumbers) {
        let numbers = (1..=lines).map(|i| i.to_string()).collect::<Vec<_>>().join("\n");
        body = body.child(text(numbers).font(font).color(k.c.text_weak).align(rune::Align::End).a11y_hidden());
    }
    let body = body.child(code);
    if wrap { col().child(body) } else { col().scroll_x().child(body) }
}

pub(crate) fn editor<S: HostState>(b: &Build<S>) -> El {
    let (ui, id, n) = (b.ui, b.id, b.n);
    let edit = ui.edits.get(&id).unwrap_or(&ui.scratch);
    let mut ed = CodeEditor::new(edit)
        .language_opt(str(n, Prop::Language).map(str::to_owned))
        .line_numbers(flag_or(n, Prop::LineNumbers, true))
        .wrap(flag(n, Prop::SoftWrap))
        .read_only(flag(n, Prop::ReadOnly))
        .spellcheck(flag(n, Prop::Spellcheck))
        .disabled(flag(n, Prop::Disabled))
        // The wrap width cache is keyed by label: one per element.
        .label(str(n, Prop::Label).map_or_else(|| b.key.clone(), str::to_owned))
        .width(points(n, Prop::W))
        .on_edit(rune::edit_access(move |s: &mut S| s.effect_ui_mut().edit_mut(id)))
        .on_change(move |s: &mut S, tx: &mut Tx| s.effect_ui_mut().input_changed(id, tx))
        .on_input_selection(move |s: &mut S, tx: &mut Tx| editor::selected(s, id, tx))
        .on_submit(move |s: &mut S, tx: &mut Tx| {
            let value = s.effect_ui().edit_text(id);
            emit(s, id, Event::Submit, rune_effect_js::Data::map([("value", rune_effect_js::Data::str(&value))]), tx);
        })
        .on_key(move |s: &mut S, ev: &rune::KeyEvent, tx: &mut Tx| {
            let payload = crate::keys::key_payload(ev, tx.key_repeat(), true);
            prevented(emit(s, id, Event::KeyDown, payload, tx))
        });
    if let Some(p) = str(n, Prop::Placeholder) {
        ed = ed.placeholder(p.to_owned());
    }
    if let Some(t) = num(n, Prop::TabSize) {
        ed = ed.tab_width(t.max(1.0) as usize);
    }
    if let Some(h) = points(n, Prop::H) {
        ed = ed.height(h);
    }
    ed.build(b.kit())
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "code_tests.rs"]
mod tests;
