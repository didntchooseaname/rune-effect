use rune::{El, TextEdit, Tx, text_input};
use rune_effect_js::Data;

use crate::protocol::{Prop, Tag};
use crate::style::{self, Env, values};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

/// The field of an `input` (one line) or `textarea` (lines, Return breaks them).
pub(crate) fn element<S: HostState>(ui: &EffectUi, id: NodeId, n: &Node, env: &Env) -> El {
    let style = style::text_style(&n.props, env);
    let edit = ui.edits.get(&id).unwrap_or(&ui.scratch);
    let mut e = text_input(edit, style).on_edit(move |s: &mut S| s.effect_ui_mut().edit_mut(id));
    if let Some(Data::Str(p)) = n.prop(Prop::Placeholder) {
        let color = n.prop(Prop::PlaceholderColor).and_then(|v| values::color(env, v));
        e = e.placeholder(p.to_string(), color.or_else(|| env.color("text-secondary")).unwrap_or(env.text_color()));
    }
    if n.prop(Prop::Secure) == Some(&Data::Bool(true)) {
        e = e.secure();
        if n.prop(Prop::Revealed) == Some(&Data::Bool(true)) {
            e = e.revealed(true);
        }
    }
    if let Some(v) = n.prop(Prop::TextDecoration) {
        e = e.text_decorations(crate::rich::decorations(v, &edit.text, 0, env));
    }
    if n.tag() == Some(Tag::Textarea) {
        match n.prop(Prop::ReturnInsertsNewline).and_then(Data::as_bool) {
            // Rune's own keys: Return breaks the line and primary+Return submits, or (false)
            // Return submits and Shift+Return breaks it. `submit` is attached with the handlers.
            Some(on) => e = e.return_inserts_newline(on),
            // Return breaks the line; a `keydown` handler can still take it (to send, say).
            None => {
                e = e.on_submit(move |s: &mut S, tx: &mut Tx| {
                    s.effect_ui_mut().edit_mut(id).insert("\n");
                    s.effect_ui_mut().input_changed(id, tx);
                });
            }
        }
        if let Some(rows) = n.prop(Prop::MinRows).and_then(Data::as_f32).filter(|r| *r >= 1.0) {
            e = e.min_h(rows.floor() * style.line_px());
        }
    } else {
        e = e.single_line();
    }
    if let Some(ranges) = n.prop(Prop::NoWrapRanges) {
        e = e.no_wrap_ranges(no_wrap(&edit.text, ranges));
    }
    if let Some(ranges) = n.prop(Prop::SpellcheckSkip) {
        e = e.spellcheck_skip(no_wrap(&edit.text, ranges));
    }
    e
}

/// `noWrapRanges` and `spellcheckSkip`: `[start, end]` pairs in UTF-16 code units, as bytes of `text`.
pub(crate) fn no_wrap(text: &str, ranges: &Data) -> Vec<std::ops::Range<usize>> {
    let Data::List(l) = ranges else { return Vec::new() };
    let at = |i: f32| values::utf16_to_byte(text, i.max(0.0) as usize);
    l.iter().filter_map(values::nums::<2>).map(|[a, b]| at(a)..at(b)).filter(|r| r.start < r.end).collect()
}

/// A `textarea` with `maxRows` grows with its text up to that many lines, then scrolls.
pub(crate) fn grow(e: El, n: &Node, key: &str) -> El {
    let Some(max) = n.prop(Prop::MaxRows).and_then(Data::as_f32).filter(|r| *r >= 1.0) else { return e };
    let min = n.prop(Prop::MinRows).and_then(Data::as_f32).unwrap_or(1.0).max(1.0);
    let mut outer = rune::auto_grow(e, min as usize, max as usize).key(format!("{key}-rows"));
    // The viewport takes the width the field asks for.
    if let Some(Data::Num(w)) = n.prop(Prop::W) {
        outer = outer.w(*w as f32);
    }
    if let Some(Data::Num(g)) = n.prop(Prop::Grow) {
        outer = outer.grow(*g as f32);
    }
    outer
}

/// Whether the node is an `input` or a `textarea`, whose `TextEdit` this module sets up.
pub(crate) fn is_field(n: &Node) -> bool {
    matches!(n.tag(), Some(Tag::Input | Tag::Textarea))
}

/// Sets what a node's props ask of its `TextEdit`: one line or several, masked, shown.
pub(crate) fn configure(edit: &mut TextEdit, n: &Node) {
    edit.set_single_line(n.tag() != Some(Tag::Textarea));
    let secure = n.prop(Prop::Secure) == Some(&Data::Bool(true));
    if edit.is_secure() != secure {
        edit.set_secure(secure);
    }
    edit.set_revealed(secure && n.prop(Prop::Revealed) == Some(&Data::Bool(true)));
}

/// `selection`: `[start, end]` in UTF-16 code units, as the DOM's `selectionStart` and `selectionEnd`.
pub(crate) fn select(edit: &mut TextEdit, v: &Data) {
    if let Some([a, b]) = values::nums::<2>(v) {
        let at = |i: f32| values::utf16_to_byte(&edit.text, i.max(0.0) as usize);
        let (a, b) = (at(a), at(b));
        edit.set_selection(a, b);
    }
}

/// The `select` payload of a field: its selection in UTF-16 code units, and the selected text
/// unless the field is secure.
pub(crate) fn selection(edit: &TextEdit) -> Data {
    let (a, b) = edit.range();
    let at = |i: usize| Data::Num(values::byte_to_utf16(&edit.text, i) as f64);
    let text = if edit.is_secure() { Data::Nil } else { Data::str(edit.selected()) };
    Data::map([("start", at(a)), ("end", at(b)), ("text", text)])
}

#[cfg(test)]
#[path = "inputs_tests.rs"]
mod tests;
