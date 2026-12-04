//! `richText`: a controlled rich text editor whose value is HTML (rune-edit's marks and blocks).

use rune::edit::{Block, Mark, RichStyle};
use rune::{El, TextEdit, Tx, text_input};
use rune_effect_js::Data;

use super::props::{flag, points, str};
use super::{Build, editor, emit, prevented};
use crate::protocol::{Event, Prop, Tag};
use crate::tree::NodeId;
use crate::{EffectUi, HostState};

pub(crate) fn build<S: HostState>(b: &Build<S>) -> El {
    let (ui, id, n, env) = (b.ui, b.id, b.n, b.env);
    let edit = ui.edits.get(&id).unwrap_or(&ui.scratch);
    let style = crate::style::text_style(&n.props, env);
    let mut field = text_input(edit, style)
        .rich_style(RichStyle { link: env.color("accent").unwrap_or(RichStyle::default().link), ..RichStyle::default() })
        .color(env.text_color())
        .spellcheck(flag(n, Prop::Spellcheck))
        .read_only(flag(n, Prop::ReadOnly))
        .w_full()
        .on_edit(rune::edit_access(move |s: &mut S| s.effect_ui_mut().edit_mut(id)))
        .on_input_change(move |s: &mut S, tx: &mut Tx| s.effect_ui_mut().input_changed(id, tx))
        .on_input_selection(move |s: &mut S, tx: &mut Tx| editor::selected(s, id, tx))
        // Return breaks the paragraph, as in a document; Shift+Return breaks the line.
        .on_submit(move |s: &mut S, tx: &mut Tx| {
            let ui = s.effect_ui_mut();
            if !ui.edits.get(&id).is_some_and(|e| e.is_composing()) {
                ui.edit_mut(id).insert("\n");
                ui.input_changed(id, tx);
            }
        });
    if let Some(p) = str(n, Prop::Placeholder) {
        field = field.placeholder(p.to_owned(), env.color("text-secondary").unwrap_or(env.text_color()));
    }
    if b.wants(Event::KeyDown) {
        field = field.on_input_key(move |s: &mut S, ev: &rune::KeyEvent, tx: &mut Tx| {
            let payload = crate::keys::key_payload(ev, tx.key_repeat(), true);
            prevented(emit(s, id, Event::KeyDown, payload, tx))
        });
    }
    // The field is the element itself, so it takes the node's key, focus requests and style.
    field.min_h(points(n, Prop::MinH).unwrap_or(4.0 * style.line_px()))
}

/// The marks on at the caret, by name.
pub(crate) fn active_marks(edit: &TextEdit) -> Vec<Data> {
    let names = [
        (Mark::Bold, "bold"),
        (Mark::Italic, "italic"),
        (Mark::Underline, "underline"),
        (Mark::Strike, "strike"),
        (Mark::Code, "code"),
    ];
    let mut out: Vec<Data> = names.into_iter().filter(|(m, _)| edit.has_mark(m)).map(|(_, name)| Data::str(name)).collect();
    if edit.active_link().is_some() {
        out.push(Data::str("link"));
    }
    out
}

pub(crate) fn block_name(block: Block) -> String {
    match block {
        Block::Paragraph => "paragraph".into(),
        Block::Bullet(_) => "bullet".into(),
        Block::Numbered(_) => "numbered".into(),
        Block::Quote => "quote".into(),
        Block::Code => "codeBlock".into(),
        Block::Heading(level) => format!("heading{level}"),
        Block::Rule => "rule".into(),
    }
}

/// Applies a formatting action from `RuneContent.format`; an error names an unknown one.
pub(crate) fn format(edit: &mut TextEdit, action: &str, value: Option<&str>) -> Result<(), String> {
    match action {
        "bold" => edit.toggle_mark(Mark::Bold),
        "italic" => edit.toggle_mark(Mark::Italic),
        "underline" => edit.toggle_mark(Mark::Underline),
        "strike" => edit.toggle_mark(Mark::Strike),
        "code" => edit.toggle_mark(Mark::Code),
        "link" => edit.set_link(value.filter(|v| !v.is_empty())),
        "color" => edit.set_color(value.filter(|v| !v.is_empty())),
        "paragraph" => edit.set_block(Block::Paragraph),
        "bullet" => edit.toggle_block(Block::Bullet(0)),
        "numbered" => edit.toggle_block(Block::Numbered(0)),
        "quote" => edit.toggle_block(Block::Quote),
        "codeBlock" => edit.toggle_block(Block::Code),
        "rule" => edit.insert_rule(),
        "indent" => {
            edit.indent_list();
        }
        "outdent" => {
            edit.outdent_list();
        }
        "undo" => edit.undo(),
        "redo" => edit.redo(),
        heading if heading.starts_with("heading") => {
            let level = heading["heading".len()..].parse::<u8>().ok().filter(|l| (1..=6).contains(l));
            match level {
                Some(level) => edit.toggle_block(Block::Heading(level)),
                None => return Err(format!("unknown heading `{heading}`")),
            }
        }
        other => return Err(format!("unknown format `{other}`")),
    }
    Ok(())
}

/// Runs a format action on a rich text node and tells the app, as typing does.
pub(crate) fn run_format(ui: &mut EffectUi, id: NodeId, args: &Data, tx: &mut Tx) -> Result<Data, String> {
    let tag = ui.bridge.tree.borrow().get(id).and_then(|n| n.tag());
    if tag != Some(Tag::RichText) {
        return Err("format needs a richText element".into());
    }
    let action = args.get("action").and_then(Data::as_str).unwrap_or("");
    let value = args.get("value").and_then(Data::as_str);
    let edit = ui.edit_mut(id);
    let before = edit.to_html();
    format(edit, action, value)?;
    let payload = editor::select_payload(tag, edit);
    if edit.to_html() != before {
        ui.input_changed(id, tx);
    }
    if ui.wants(id, Event::Select) {
        ui.dispatch(id, Event::Select, payload.clone(), tx);
    }
    Ok(payload)
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "rich_text_tests.rs"]
mod tests;
