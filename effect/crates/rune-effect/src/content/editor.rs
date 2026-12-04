//! What code and rich text editors share with inputs: their value, as the app sees it, and a
//! controlled selection.

use rune::{Caret, TextEdit, Tx};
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

/// A caret at a UTF-16 index, or a selection `[anchor, focus]`, as byte offsets in `text`.
fn caret_of(text: &str, v: &Data) -> Option<(usize, usize)> {
    let at = |x: &Data| x.as_f32().filter(|n| n.is_finite()).map(|n| byte_of(text, n.max(0.0) as usize));
    match v {
        Data::List(l) if l.len() == 2 => Some((at(&l[0])?, at(&l[1])?)),
        v => at(v).map(|b| (b, b)),
    }
}

/// `RuneContent.carets`: adds carets above or below, at an index, sets them all or clears the
/// extra ones, in a field or an editor. Answers every caret as `[anchor, focus]` in UTF-16
/// indices, the primary first.
pub(crate) fn carets(ui: &mut EffectUi, id: NodeId, args: &Data) -> Result<Data, String> {
    if !ui.edits.contains_key(&id) {
        return Err("carets need a text field or an editor".into());
    }
    let edit = ui.edit_mut(id);
    match args.get("action").and_then(Data::as_str).unwrap_or("") {
        "above" => {
            edit.add_caret_above(None);
        }
        "below" => {
            edit.add_caret_below(None);
        }
        "clear" => {
            edit.clear_extra_carets();
        }
        "add" => {
            let (a, f) = args.get("at").and_then(|v| caret_of(&edit.text, v)).ok_or("add needs `at`")?;
            edit.add_selection(a, f);
        }
        "set" => {
            let Some(Data::List(l)) = args.get("carets") else { return Err("set needs `carets`".into()) };
            let all: Vec<Caret> = l.iter().filter_map(|v| caret_of(&edit.text, v)).map(|(a, f)| Caret::selection(a, f)).collect();
            let Some((primary, rest)) = all.split_first() else { return Err("set needs a caret".into()) };
            edit.set_carets(*primary, rest.iter().copied());
        }
        other => return Err(format!("unknown carets action `{other}`")),
    }
    let text = &edit.text;
    let at = |b: usize| Data::Num(utf16_of(text, b) as f64);
    Ok(Data::List(edit.carets().iter().map(|c| Data::List(vec![at(c.anchor), at(c.focus)])).collect()))
}

/// The editor's caret or selection moved.
pub(crate) fn selected<S: HostState>(s: &mut S, id: NodeId, tx: &mut Tx) {
    let ui = s.effect_ui();
    let tag = ui.bridge.tree.borrow().get(id).and_then(Node::tag);
    let Some(edit) = ui.edits.get(&id) else { return };
    let payload = select_payload(tag, edit);
    emit(s, id, Event::Select, payload, tx);
}
