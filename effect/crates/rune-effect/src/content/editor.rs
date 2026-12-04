//! What code and rich text editors share with inputs: their value, as the app sees it, and a
//! controlled selection.

use rune::{TextEdit, Tx};
use rune_effect_js::Data;

use super::props::{byte_of, utf16_of};
use super::{Entry, emit};
use crate::protocol::{Event, Prop, Tag};
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

#[derive(Default)]
pub(crate) struct Editor {
    /// The `selection` prop last applied, so an unchanged prop doesn't move the caret back.
    selection: Option<Data>,
}

pub(crate) fn new_edit(tag: Option<Tag>) -> TextEdit {
    match tag {
        Some(Tag::RichText) => TextEdit::new("").rich(),
        _ => TextEdit::new(""),
    }
}

/// Puts the app's value in the editor: plain text, or HTML for rich text.
pub(crate) fn set_value(tag: Option<Tag>, edit: &mut TextEdit, value: &str) {
    if tag == Some(Tag::RichText) {
        if edit.to_html() == value {
            return;
        }
        let mut next = TextEdit::from_html(value);
        next.focused = edit.focused;
        let len = next.text.len();
        next.set_selection(edit.anchor.min(len), edit.focus.min(len));
        *edit = next;
    } else if edit.text != value {
        edit.replace_text(value.to_owned());
    }
}

/// The editor's value as the app sees it: its text, or HTML for rich text.
pub(crate) fn value_of(tag: Option<Tag>, edit: &TextEdit) -> String {
    match tag {
        Some(Tag::RichText) => edit.to_html(),
        _ => edit.text.clone(),
    }
}

fn caret(edit: &TextEdit) -> [(&'static str, Data); 2] {
    [
        ("anchor", Data::Num(utf16_of(&edit.text, edit.anchor) as f64)),
        ("focus", Data::Num(utf16_of(&edit.text, edit.focus) as f64)),
    ]
}

/// The `input` payload: the value, with the selection for code and the plain text for rich text.
pub(crate) fn input_payload(tag: Option<Tag>, edit: &TextEdit) -> Data {
    let value = ("value", Data::str(&value_of(tag, edit)));
    match tag {
        Some(Tag::RichText) => Data::map([value, ("text", Data::str(&edit.text))]),
        Some(Tag::CodeEditor) => {
            let [a, f] = caret(edit);
            Data::map([value, a, f])
        }
        _ => Data::map([value]),
    }
}

/// The `select` payload: the selection in UTF-16 indices, and for rich text the formatting at it.
pub(crate) fn select_payload(tag: Option<Tag>, edit: &TextEdit) -> Data {
    let [a, f] = caret(edit);
    if tag != Some(Tag::RichText) {
        return Data::map([a, f]);
    }
    let marks = super::rich_text::active_marks(edit);
    let block = super::rich_text::block_name(edit.current_block());
    let link = edit.active_link().map_or(Data::Nil, Data::str);
    Data::map([a, f, ("marks", Data::List(marks)), ("block", Data::str(&block)), ("link", link)])
}

pub(crate) fn sync(ui: &mut EffectUi, id: NodeId, n: &Node, tag: Tag) {
    let edit = ui.edits.entry(id).or_insert_with(|| new_edit(Some(tag)));
    let Entry::Editor(state) = ui.content.entries.entry(id).or_insert_with(|| Entry::Editor(Editor::default())) else {
        return;
    };
    let want = n.prop(Prop::Selection).cloned();
    if want == state.selection {
        return;
    }
    if let Some(Data::List(l)) = &want
        && let (Some(a), Some(f)) = (l.first().and_then(Data::as_f32), l.get(1).and_then(Data::as_f32))
    {
        let (a, f) = (byte_of(&edit.text, a as usize), byte_of(&edit.text, f as usize));
        if (edit.anchor, edit.focus) != (a, f) {
            edit.set_selection(a, f);
        }
    }
    state.selection = want;
}

/// The editor's caret or selection moved.
pub(crate) fn selected<S: HostState>(s: &mut S, id: NodeId, tx: &mut Tx) {
    let ui = s.effect_ui();
    let tag = ui.bridge.tree.borrow().get(id).and_then(Node::tag);
    let Some(edit) = ui.edits.get(&id) else { return };
    let payload = select_payload(tag, edit);
    emit(s, id, Event::Select, payload, tx);
}
