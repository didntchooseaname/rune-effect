use rune::machine::Attempt;
use rune::{ClipboardContent, ClipboardOffer, FileDialogOptions, PopupAnchor, PopupMenu, Tx, UserPresenceOptions, WindowHandle};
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
    pub(crate) offer: fn(&mut Tx, ClipboardOffer, Completer),
    pub(crate) read: fn(&mut Tx, Completer),
    pub(crate) formats: fn(&mut Tx, Completer),
    pub(crate) read_format: fn(&mut Tx, String, Completer),
    pub(crate) offer_primary: fn(&mut Tx, String),
    pub(crate) read_primary: fn(&mut Tx, Completer),
    pub(crate) presence: fn(&mut Tx, UserPresenceOptions, Completer),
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
        offer: |tx, offer, done| {
            tx.copy_formats_then(offer, move |_: &mut S, copied, _: &mut Tx| {
                settle(done, copied.map(|()| Data::Nil).map_err(|e| Failure::Failed(format!("{e:?}"))));
            })
        },
        read: |tx, done| {
            tx.read_clipboard(move |_: &mut S, content: &ClipboardContent, _: &mut Tx| ok(done, clipboard::data(content)));
        },
        formats: |tx, done| {
            tx.clipboard_formats(move |_: &mut S, types: Vec<String>, _: &mut Tx| {
                ok(done, Data::List(types.iter().map(|t| Data::str(t)).collect()));
            })
        },
        read_format: |tx, mime, done| {
            tx.read_clipboard_format(mime, move |_: &mut S, found: Option<Vec<u8>>, _: &mut Tx| {
                ok(done, found.map_or(Data::Nil, |b| Data::Bytes(b.into())));
            })
        },
        offer_primary: |tx, text| tx.offer_primary_selection(move |_: &S| text.clone()),
        read_primary: |tx, done| {
            tx.read_primary_selection(move |_: &mut S, found: Option<String>, _: &mut Tx| {
                ok(done, found.map_or(Data::Nil, |t| Data::str(&t)));
            })
        },
        presence: |tx, options, done| {
            tx.request_user_presence(options, move |_: &mut S, r, _: &mut Tx| settle(done, super::keychain::presence(r)));
        },
    }
}

impl super::System {
    pub(crate) fn attach_table(&self) -> Option<&'static Attach> {
        self.attach
    }
}
