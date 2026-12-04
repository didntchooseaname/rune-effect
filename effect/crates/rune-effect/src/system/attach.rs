use rune::machine::Attempt;
use rune::{ClipboardContent, FileDialogOptions, PopupAnchor, PopupMenu, Tx, WindowHandle};
use rune_effect_js::Data;

use super::dialogs::Kind;
use super::windows::Spec;
use super::{Failure, clipboard, ok, settle};
use crate::HostState;
use crate::js::Completer;

/// `Tx` calls whose answers need the app's state type, picked when `view::<S>` first runs.
pub(crate) struct Attach {
    pub(crate) open: fn(&mut Tx, &str, &Spec) -> WindowHandle,
    pub(crate) popup: fn(&mut Tx, PopupMenu, PopupAnchor, Completer),
    pub(crate) dialog: fn(&mut Tx, Kind, FileDialogOptions, Attempt, Completer),
    pub(crate) copy: fn(&mut Tx, ClipboardContent, Completer),
    pub(crate) read: fn(&mut Tx, Completer),
}

pub(crate) fn attach<S: HostState>() -> &'static Attach {
    &Attach {
        open: super::windows::open::<S>,
        popup: |tx, menu, anchor, done| {
            tx.popup_menu(menu, anchor, move |_: &mut S, picked: Option<&str>, _: &mut Tx| {
                ok(done, picked.map_or(Data::Nil, Data::str));
            })
        },
        dialog: super::dialogs::show::<S>,
        copy: |tx, content, done| {
            tx.copy_rich_then(content, move |_: &mut S, copied, _: &mut Tx| {
                settle(done, copied.map(|()| Data::Nil).map_err(|e| Failure::Failed(format!("{e:?}"))));
            })
        },
        read: |tx, done| {
            tx.read_clipboard(move |_: &mut S, content: &ClipboardContent, _: &mut Tx| ok(done, clipboard::data(content)));
        },
    }
}

impl super::System {
    pub(crate) fn attach_table(&self) -> Option<&'static Attach> {
        self.attach
    }
}
