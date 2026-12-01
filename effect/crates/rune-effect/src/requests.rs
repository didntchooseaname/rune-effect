use rune::{LiveRegion, Tx};
use rune_effect_js::Data;

use crate::HostState;
use crate::js::Completer;
use crate::tree::{NodeId, Tree};

pub(crate) enum Request {
    Focus(NodeId),
    Blur,
    ScrollIntoView(NodeId),
    Measure(NodeId, Completer),
    Copy(String),
    Paste(Completer),
    OpenUrl(String),
    Announce(String, bool),
    Title(String),
    Quit,
    ScrollTo(NodeId, f32, f32, bool),
}

/// Tx calls that need the app's state type, picked when `view::<S>` first runs.
pub(crate) struct Attach {
    measure: fn(&mut Tx, String, Completer),
    paste: fn(&mut Tx, Completer),
}

pub(crate) fn attach<S: HostState>() -> &'static Attach {
    &Attach {
        measure: |tx, key, done| {
            tx.read_layout(key, move |_: &mut S, rect, _| {
                done.resolve(match rect {
                    Some([x, y, w, h]) => Data::map([
                        ("x", Data::Num(x.into())),
                        ("y", Data::Num(y.into())),
                        ("width", Data::Num(w.into())),
                        ("height", Data::Num(h.into())),
                    ]),
                    None => Data::Nil,
                })
            })
        },
        paste: |tx, done| tx.read_clipboard(move |_: &mut S, content, _| done.resolve(Data::str(content.text()))),
    }
}

pub(crate) fn run(requests: Vec<Request>, tree: &Tree, attach: Option<&'static Attach>, tx: &mut Tx) {
    let key = |id: NodeId| tree.get(id).map(|n| crate::key_of(n, id));
    for r in requests {
        match r {
            Request::Focus(id) => {
                if let Some(k) = key(id) {
                    tx.focus(k, true);
                }
            }
            Request::Blur => tx.blur(),
            Request::ScrollIntoView(id) => {
                if let Some(k) = key(id) {
                    tx.scroll_into_view(k);
                }
            }
            Request::Measure(id, done) => match (key(id), attach) {
                (Some(k), Some(a)) => (a.measure)(tx, k, done),
                _ => done.resolve(Data::Nil),
            },
            Request::Copy(text) => tx.copy(text),
            Request::Paste(done) => match attach {
                Some(a) => (a.paste)(tx, done),
                None => done.resolve(Data::Nil),
            },
            Request::OpenUrl(url) => {
                let _ = tx.open_url(&url);
            }
            Request::Announce(text, assertive) => {
                tx.announce(text, if assertive { LiveRegion::Assertive } else { LiveRegion::Polite })
            }
            Request::Title(title) => tx.set_title(title),
            Request::Quit => tx.quit(),
            Request::ScrollTo(id, x, y, smooth) => {
                if let Some(k) = key(id) {
                    if smooth { tx.scroll_to(k, x, y) } else { tx.scroll_to_instant(k, x, y) }
                }
            }
        }
    }
}
