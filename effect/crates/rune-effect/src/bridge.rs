use std::cell::{Cell, RefCell};
use std::rc::Rc;

use rune_effect_js::rquickjs::{Ctx, Function, Object, Persistent, Value};

use rune_effect_js::Data;
use crate::protocol::{Prop, Tag};
use crate::style;
use crate::tree::{NodeId, Tree};

#[derive(Default)]
pub(crate) struct Bridge {
    pub(crate) tree: RefCell<Tree>,
    pub(crate) dispatch: RefCell<Option<Persistent<Function<'static>>>>,
    pub(crate) quit: Cell<bool>,
    pub(crate) title: RefCell<Option<String>>,
}

fn id_of(n: f64) -> Option<NodeId> {
    (n >= 0.0 && n <= u32::MAX as f64 && n.fract() == 0.0).then_some(n as NodeId)
}

pub(crate) fn install(ctx: &Ctx<'_>, bridge: &Rc<Bridge>) -> rune_effect_js::rquickjs::Result<()> {
    let rune = Object::new(ctx.clone())?;
    macro_rules! native {
        ($name:literal, |$b:ident $(, $arg:ident : $ty:ty)*| $body:expr) => {{
            let $b = bridge.clone();
            rune.set($name, Function::new(ctx.clone(), move |$($arg: $ty),*| { let $b = &$b; $body })?)?;
        }};
    }
    native!("create", |b, id: f64, tag: u32| {
        let (Some(id), Some(tag)) = (id_of(id), Tag::from_id(tag)) else { return };
        b.tree.borrow_mut().create(id, tag);
    });
    native!("createText", |b, id: f64, text: String| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().create_text(id, text);
        }
    });
    native!("createContainer", |b, id: f64| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().create_container(id);
        }
    });
    native!("releaseContainer", |b, id: f64| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().release_container(id);
        }
    });
    native!("setText", |b, id: f64, text: String| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().set_text(id, text);
        }
    });
    native!("prop", |b, id: f64, prop: u32, value: Value<'_>| {
        let (Some(id), Some(prop)) = (id_of(id), Prop::from_id(prop)) else { return };
        let data = Data::from_js(&value);
        let mut tree = b.tree.borrow_mut();
        match style::check(prop, &data) {
            Ok(()) => tree.set_prop(id, prop, data),
            Err(e) => tree.warnings.push(format!("node {id}: {e}")),
        }
    });
    native!("propNamed", |b, id: f64, name: String, value: Value<'_>| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().set_unknown_prop(id, name, Data::from_js(&value));
        }
    });
    native!("events", |b, id: f64, mask: u32| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().set_events(id, mask);
        }
    });
    native!("insert", |b, parent: f64, id: f64, before: f64| {
        let (Some(parent), Some(id)) = (id_of(parent), id_of(id)) else { return };
        b.tree.borrow_mut().insert(parent, id, id_of(before));
    });
    native!("remove", |b, id: f64| {
        if let Some(id) = id_of(id) {
            b.tree.borrow_mut().remove(id);
        }
    });
    native!("commit", |b| b.tree.borrow_mut().commit());
    native!("quit", |b| b.quit.set(true));
    native!("title", |b, title: String| *b.title.borrow_mut() = Some(title));
    {
        let b = bridge.clone();
        rune.set(
            "register",
            Function::new(ctx.clone(), move |f: Persistent<Function<'static>>| {
                *b.dispatch.borrow_mut() = Some(f);
            })?,
        )?;
    }
    ctx.globals().set("__rune", rune)
}
