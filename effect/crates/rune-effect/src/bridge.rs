use std::cell::RefCell;

use rune_effect_js::Data;

use crate::js::{Callback, Completer};
use crate::lives::{Change, Lives};
use crate::protocol::{Prop, Tag};
use crate::requests::Request;
use crate::style;
use crate::tree::{NodeId, Tree};

/// The transport's state and operations, whichever engine calls them (QuickJS natives on
/// native targets, wasm-bindgen exports on the web).
#[derive(Default)]
pub(crate) struct Bridge {
    pub(crate) tree: RefCell<Tree>,
    pub(crate) dispatch: RefCell<Option<Callback>>,
    /// `(event, payload) => answer bits` for window-level events.
    pub(crate) global: RefCell<Option<Callback>>,
    pub(crate) requests: RefCell<Vec<Request>>,
    pub(crate) lives: RefCell<Lives>,
    pub(crate) calls: RefCell<Vec<crate::system::Call>>,
}

fn id_of(n: f64) -> Option<NodeId> {
    (n >= 0.0 && n <= u32::MAX as f64 && n.fract() == 0.0).then_some(n as NodeId)
}

impl Bridge {
    pub(crate) fn request(&self, r: Request) {
        self.requests.borrow_mut().push(r);
    }

    pub(crate) fn release(&self) {
        self.dispatch.borrow_mut().take();
        self.global.borrow_mut().take();
    }

    pub(crate) fn create(&self, id: f64, tag: u32) {
        let (Some(id), Some(tag)) = (id_of(id), Tag::from_id(tag)) else { return };
        self.tree.borrow_mut().create(id, tag);
    }

    pub(crate) fn create_text(&self, id: f64, text: String) {
        if let Some(id) = id_of(id) {
            self.tree.borrow_mut().create_text(id, text);
        }
    }

    pub(crate) fn set_text(&self, id: f64, text: String) {
        if let Some(id) = id_of(id) {
            self.tree.borrow_mut().set_text(id, text);
        }
    }

    pub(crate) fn prop(&self, id: f64, prop: u32, data: Data) {
        let (Some(id), Some(prop)) = (id_of(id), Prop::from_id(prop)) else { return };
        let mut tree = self.tree.borrow_mut();
        match style::check(prop, &data) {
            Ok(()) => tree.set_prop(id, prop, data),
            Err(e) => tree.warnings.push(format!("node {id}: {e}")),
        }
    }

    /// Sets a live prop: a value already bound moves without touching the mirror.
    pub(crate) fn live(&self, id: f64, prop: u32, data: Data) {
        let (Some(id), Some(prop)) = (id_of(id), Prop::from_id(prop)) else { return };
        let mut tree = self.tree.borrow_mut();
        if tree.get(id).is_none() || !prop.is_live() {
            return tree.warnings.push(format!("live `{}` on node {id}, which is unknown or not a live prop", prop.name()));
        }
        match self.lives.borrow_mut().set(id, prop, &data) {
            Ok(Change::Bound | Change::Removed) => tree.touch(id),
            Ok(Change::Moved | Change::Same) => {}
            Err(e) => tree.warnings.push(format!("node {id}: {e}")),
        }
    }

    pub(crate) fn prop_named(&self, id: f64, name: String, data: Data) {
        if let Some(id) = id_of(id) {
            self.tree.borrow_mut().set_unknown_prop(id, name, data);
        }
    }

    pub(crate) fn events(&self, id: f64, low: f64, high: f64) {
        if let Some(id) = id_of(id) {
            self.tree.borrow_mut().set_events(id, crate::protocol::mask_of(low, high));
        }
    }

    pub(crate) fn insert(&self, parent: f64, id: f64, before: f64) {
        let (Some(parent), Some(id)) = (id_of(parent), id_of(id)) else { return };
        self.tree.borrow_mut().insert(parent, id, id_of(before));
    }

    pub(crate) fn remove(&self, id: f64) {
        if let Some(id) = id_of(id) {
            self.tree.borrow_mut().remove(id);
        }
    }

    pub(crate) fn commit(&self) {
        self.tree.borrow_mut().commit();
    }

    pub(crate) fn focus(&self, id: f64) {
        if let Some(id) = id_of(id) {
            self.request(Request::Focus(id));
        }
    }

    pub(crate) fn scroll_into_view(&self, id: f64) {
        if let Some(id) = id_of(id) {
            self.request(Request::ScrollIntoView(id));
        }
    }

    pub(crate) fn scroll_to(&self, id: f64, x: f64, y: f64, smooth: bool) {
        if let Some(id) = id_of(id) {
            self.request(Request::ScrollTo(id, x as f32, y as f32, smooth));
        }
    }

    /// Asks an element to scroll, take focus or select (`acts`).
    pub(crate) fn act(&self, id: f64, action: String, arg: Data) {
        let Some(id) = id_of(id) else { return };
        let parsed = crate::acts::parse(&self.tree.borrow(), id, &action, &arg);
        match parsed {
            Ok(act) => self.request(Request::Act(id, act)),
            Err(e) => self.tree.borrow_mut().warnings.push(format!("node {id}: {e}")),
        }
    }

    /// `offset`, in points, shifts the item's span that `align` places (0 when left out).
    pub(crate) fn scroll_to_item(&self, id: f64, index: f64, align: &str, smooth: bool, offset: Option<f64>) {
        let Some(list) = id_of(id) else { return };
        let index = (index >= 0.0 && index.is_finite()).then_some(index as usize);
        let offset = offset.filter(|o| o.is_finite()).unwrap_or(0.0) as f32;
        let to = crate::virtuals::ToItem { index, align: crate::virtuals::Align::of(align), smooth, offset };
        self.request(Request::ScrollToItem { list, to });
    }

    /// A `RuneContent` call; `id` is -1 for one about no element.
    pub(crate) fn content(&self, op: String, id: f64, args: Data, done: Completer) {
        let id = id_of(id).filter(|&id| self.tree.borrow().get(id).is_some());
        self.request(Request::Content(crate::content::Call { op, id, args, done }));
    }

    /// Queues a host service call; an id that names none answers `unsupported`.
    pub(crate) fn call(&self, op: u32, args: Data, done: Completer) {
        match crate::protocol::Call::from_id(op) {
            Some(op) => self.calls.borrow_mut().push(crate::system::Call { op, args, done }),
            None => crate::system::fail(done, crate::system::Failure::Unsupported(format!("no host service {op}"))),
        }
    }

    /// Resolves `done` with the node's rect, or `undefined` for an id that names no node.
    pub(crate) fn measure(&self, id: f64, done: Completer) {
        match id_of(id) {
            Some(id) => self.request(Request::Measure(id, done)),
            None => done.resolve(Data::Nil),
        }
    }
}
