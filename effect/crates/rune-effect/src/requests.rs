use rune::{LiveRegion, Tx};
use rune_effect_js::Data;

use crate::HostState;
use crate::acts::{self, Act};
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
    Act(NodeId, Act),
    ScrollToItem { list: NodeId, to: crate::virtuals::ToItem },
    /// Run by `content::run_call`, with the host's state.
    Content(crate::content::Call),
}

impl Request {
    /// The element a request acts on, if any.
    pub(crate) fn node(&self) -> Option<NodeId> {
        match self {
            Request::Focus(id) | Request::ScrollIntoView(id) | Request::Measure(id, _) | Request::ScrollTo(id, ..) | Request::Act(id, _) => {
                Some(*id)
            }
            Request::ScrollToItem { list, .. } => Some(*list),
            _ => None,
        }
    }
}

/// Tx calls that need the app's state type, picked when `view::<S>` first runs.
pub(crate) struct Attach {
    measure: fn(&mut Tx, String, Completer),
    paste: fn(&mut Tx, Completer),
    /// Sends list `id`'s `rows` payload once Rune has read its anchor (`virtuals::read_anchors`):
    /// the list's key, its id, the key of its first row that shows, and the payload.
    pub(crate) rows: fn(&mut Tx, String, NodeId, String, Data),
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
        // Rune hands a read that failed over as empty content, so it resolves as an empty clipboard.
        paste: |tx, done| tx.read_clipboard(move |_: &mut S, content, _| done.resolve(Data::str(content.text()))),
        rows: |tx, list, id, first, payload| {
            tx.read_anchor(list, move |s: &mut S, anchor, tx| {
                let payload = crate::virtuals::with_anchor(payload, &first, anchor);
                let ui = s.effect_ui_mut();
                if ui.wants(id, crate::protocol::Event::Rows) {
                    ui.dispatch_handler(id, crate::protocol::Event::Rows, payload, tx);
                }
            })
        },
    }
}

/// Runs `requests`, and returns those that wait for the first view to pick `attach`.
pub(crate) fn run(
    requests: Vec<Request>,
    tree: &Tree,
    virtuals: &crate::virtuals::Virtuals,
    attach: Option<&'static Attach>,
    tx: &mut Tx,
) -> Vec<Request> {
    let key = |id: NodeId| tree.get(id).map(|n| crate::key_of(n, id));
    let mut waiting = Vec::new();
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
                (Some(_), None) => waiting.push(Request::Measure(id, done)),
                (None, _) => done.resolve(Data::Nil),
            },
            Request::Copy(text) => tx.copy(text),
            Request::Paste(done) => match attach {
                Some(a) => (a.paste)(tx, done),
                None => waiting.push(Request::Paste(done)),
            },
            Request::OpenUrl(url) => {
                let _ = tx.open_url(&url);
            }
            Request::Announce(text, assertive) => {
                tx.announce(text, if assertive { LiveRegion::Assertive } else { LiveRegion::Polite })
            }
            Request::Title(title) => tx.set_title(title),
            Request::Quit => tx.quit(),
            // An axis that isn't a number stays where it is.
            Request::ScrollTo(id, x, y, smooth) => match (key(id), x.is_finite(), y.is_finite()) {
                (Some(k), true, true) if smooth => tx.scroll_to(k, x, y),
                (Some(k), true, true) => tx.scroll_to_instant(k, x, y),
                (Some(k), true, false) => tx.scroll_to_x(k, x),
                (Some(k), false, true) => tx.scroll_to_y(k, y),
                _ => {}
            },
            Request::ScrollToItem { list, to } => crate::virtuals::scroll_to_item(tree, virtuals, list, to, tx),
            Request::Act(id, act) => {
                if let Some(k) = key(id) {
                    acts::run(act, k, tx);
                }
            }
            Request::Content(call) => waiting.push(Request::Content(call)),
        }
    }
    waiting
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "requests_tests.rs"]
mod tests;
