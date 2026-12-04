use rune::{El, Tx, col, row, spacer, text, text_input};

use rune_effect_js::Data;
use crate::keys::key_payload;
use crate::protocol::{Event, Prop, Tag, answer};
use crate::style::{self, Env};
use crate::tree::{Kind, Node, NodeId, ROOT, Tree};
use crate::{EffectUi, HostState, content};

pub fn key_of(n: &Node, id: NodeId) -> String {
    match n.prop(Prop::Id) {
        Some(Data::Str(s)) => s.to_string(),
        Some(Data::Num(v)) => v.to_string(),
        _ => format!("ru{id}"),
    }
}

pub(crate) fn root<S: HostState>(ui: &EffectUi, env: &Env, state: Option<&S>) -> El {
    surface::<S>(ui, env, ROOT, state)
}

/// What one window draws: the main window from the root, another from its `window` element.
pub(crate) fn surface<S: HostState>(ui: &EffectUi, env: &Env, top: NodeId, state: Option<&S>) -> El {
    let tree = ui.bridge.tree.borrow();
    let window = (top != ROOT).then_some(top);
    let body = node::<S>(&tree, ui, top, env, state).w_full().h_full();
    // Layered elements draw above the body, out of their ancestors' clipping. The body stays in
    // the stack without them too, so a layer coming in keeps its scroll views' offsets and the
    // body's elements keep their identity (and hover).
    let mut stack = rune::el().w_full().h_full().child(body);
    let layers: Vec<NodeId> = tree.layered().filter(|&id| tree.is_shown(id) && tree.window_of(id) == window).collect();
    // Overlays anchored to a rect anchor to an empty element placed there.
    let mut proxies: Vec<String> = Vec::new();
    for rect in layers.iter().filter_map(|&id| tree.get(id)?.prop(Prop::Anchor).and_then(style::rect_of)) {
        let key = style::rect_anchor_key(rect);
        if !proxies.contains(&key) {
            stack = stack.child(rune::el().absolute(rect[0], rect[1]).w(rect[2]).h(rect[3]).key(key.clone()));
            proxies.push(key);
        }
    }
    for id in layers {
        let layer = node::<S>(&tree, ui, id, env, state);
        let placed = tree.get(id).is_some_and(|n| n.prop(Prop::Anchor).is_some() || n.prop(Prop::At).is_some());
        stack = stack.child(if placed { layer } else { layer.absolute(0.0, 0.0) });
    }
    stack.key("rune-effect-layers")
}

pub(crate) fn node<S: HostState>(tree: &Tree, ui: &EffectUi, id: NodeId, env: &Env, state: Option<&S>) -> El {
    let Some(n) = tree.get(id) else { return spacer() };
    // Inputs and editors read live TextEdit state, so they are never memoized.
    if n.tag().is_some_and(|t| t == Tag::Input || content::is_editor(t)) {
        return build::<S>(tree, ui, id, n, env, state);
    }
    // A memo id becomes its root's key.
    rune::memo::memo_with_hash(key_of(n, id), n.version, || build::<S>(tree, ui, id, n, env, state))
}

fn build<S: HostState>(tree: &Tree, ui: &EffectUi, id: NodeId, n: &Node, env: &Env, state: Option<&S>) -> El {
    let tag = match &n.kind {
        Kind::Text(t) => return text(t.as_str()).font(env.text).color(env.text_color()),
        Kind::Element(tag) => *tag,
    };
    // Kept in the mirror with its state, but not drawn: it takes no room, input or focus.
    if n.prop(Prop::Hidden) == Some(&Data::Bool(true)) {
        return rune::el().key(key_of(n, id));
    }
    let is_text = matches!(tag, Tag::Text | Tag::Span | Tag::Input | Tag::RichText);
    let mut e = match tag {
        Tag::View | Tag::Col | Tag::Window => col(),
        Tag::Row => row(),
        Tag::Scroll => col().scroll(rune::ScrollSpec::default()),
        Tag::Spacer => spacer(),
        Tag::Text | Tag::Span => text(tree.text_of(id)),
        Tag::Input => input::<S>(ui, id, n, env),
        Tag::Image => ui.images.borrow_mut().element(id, n),
        _ => {
            let shown = n.children.iter().filter(|&&c| !tree.is_layered(c) && !tree.is_window(c));
            let children = shown.map(|&c| node::<S>(tree, ui, c, env, state)).collect();
            content::element(&content::Build { ui, state, id, n, env, key: key_of(n, id) }, children)
        }
    };
    e = style::apply(e, &n.props, env, is_text);
    // A panel a gesture moves binds its translate before the first drag.
    if n.prop(Prop::Gesture).is_some_and(crate::gesture::follows) {
        ui.bridge.lives.borrow_mut().translate(id);
    }
    e = ui.bridge.lives.borrow().bind(id, e, n.prop(Prop::Origin).is_some());
    if tag == Tag::Scroll && n.prop(Prop::ScrollX) == Some(&Data::Bool(true)) {
        e = e.scroll_xy();
    }
    if tag == Tag::Scroll {
        e = crate::virtuals::viewport(e, tree, id, &ui.virtuals);
    }
    if n.prop(Prop::Virtual).is_some() {
        e = crate::virtuals::list::<S>(e, tree, ui, id, n, env);
    } else if !matches!(tag, Tag::Text | Tag::Span | Tag::Input) && !content::is_content(tag) {
        for &child in &n.children {
            if !tree.is_layered(child) && !tree.is_window(child) {
                e = e.child(node::<S>(tree, ui, child, env, state));
            }
        }
    }
    let (mut e, events) = crate::gesture::attach::<S>(e, tree, id, n);
    e = handlers::<S>(e, id, events, tag, n.prop(Prop::Modal) == Some(&Data::Bool(true)));
    e = observers::<S>(e, ui, id, n.events);
    e = crate::system::clipboard::drag_out::<S>(e, id, n);
    let key = key_of(n, id);
    // Reading the placement makes the memo rebuild when a flip changes it.
    if n.events & Event::Place.bit() != 0
        && n.prop(Prop::Anchor).is_some()
        && let Some((side, align)) = rune::memo::anchor_placement(&key)
    {
        ui.placements.borrow_mut().observe(id, side, align);
    }
    e.key(key)
}

fn input<S: HostState>(ui: &EffectUi, id: NodeId, n: &Node, env: &Env) -> El {
    let style = style::text_style(&n.props, env);
    let edit = ui.edits.get(&id).unwrap_or(&ui.scratch);
    let mut e = text_input(edit, style).on_edit(move |s: &mut S| s.effect_ui_mut().edit_mut(id));
    if let Some(Data::Str(p)) = n.prop(Prop::Placeholder) {
        e = e.placeholder(p.to_string(), env.color("text-secondary").unwrap_or(env.text_color()));
    }
    if n.prop(Prop::Secure) == Some(&Data::Bool(true)) {
        e = e.secure();
    }
    e.spellcheck(n.prop(Prop::Spellcheck) == Some(&Data::Bool(true)))
}

fn dispatch<S: HostState>(s: &mut S, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
    s.effect_ui_mut().dispatch_handler(id, event, payload, tx)
}

fn num(n: f32) -> Data {
    Data::Num(n.into())
}

/// Events that report where things are: context menus, scrolling, layout and dropped files.
fn observers<S: HostState>(mut e: El, ui: &EffectUi, id: NodeId, mask: u32) -> El {
    let has = |ev: Event| mask & ev.bit() != 0;
    if has(Event::ContextMenu) {
        e = e.on_secondary_press(move |s: &mut S, p: rune::PointerPress, tx: &mut Tx| {
            dispatch(s, id, Event::ContextMenu, Data::map([("x", num(p.x)), ("y", num(p.y))]), tx);
        });
    }
    if has(Event::Scroll) {
        let scrolls = ui.scrolls.clone();
        e = e.on_scroll_offset(move |pos| scrolls.borrow_mut().queue(id, &pos));
    }
    if has(Event::Layout) {
        e = e.on_layout_tx(move |s: &mut S, [x, y, w, h]: [f32; 4], tx: &mut Tx| {
            s.effect_ui_mut().gestures.place(id, [x, y, w, h]);
            let payload = Data::map([("x", num(x)), ("y", num(y)), ("width", num(w)), ("height", num(h))]);
            dispatch(s, id, Event::Layout, payload, tx);
        });
    }
    if has(Event::Drop) {
        e = e.on_drop_files(move |s: &mut S, paths: &[std::path::PathBuf], tx: &mut Tx| {
            let paths = paths.iter().map(|p| Data::str(&p.to_string_lossy())).collect();
            dispatch(s, id, Event::Drop, Data::map([("paths", Data::List(paths))]), tx);
        });
    }
    if has(Event::DropHover) {
        e = e.on_drop_hover(move |s: &mut S, inside: bool, tx: &mut Tx| {
            dispatch(s, id, Event::DropHover, Data::map([("inside", Data::Bool(inside))]), tx);
        });
    }
    e
}

fn handlers<S: HostState>(mut e: El, id: NodeId, mask: u32, tag: Tag, modal: bool) -> El {
    let has = |ev: Event| mask & ev.bit() != 0;
    let reason = |r: &str| Data::map([("reason", Data::str(r))]);
    if modal && has(Event::Dismiss) {
        e = e.modal_tx(true, move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::Dismiss, reason("outside"), tx);
        });
    } else if modal {
        e = e.modal_trap();
    }
    if has(Event::Dismiss) {
        e = e.on_escape(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::Dismiss, reason("escape"), tx);
        });
    }
    // A non-modal popup hears presses outside it without taking them.
    if has(Event::Dismiss) && !modal {
        e = e.on_any_press(move |s: &mut S, _, p: rune::PointerEvent, tx: &mut Tx| {
            if p.x < 0.0 || p.y < 0.0 || p.x > p.w || p.y > p.h {
                dispatch(s, id, Event::Dismiss, reason("outside"), tx);
            }
        });
    }
    if has(Event::Step) {
        e = e.on_step(move |s: &mut S, delta: i32, tx: &mut Tx| {
            dispatch(s, id, Event::Step, Data::map([("delta", Data::Num(delta.into()))]), tx);
        });
        // Home and End step a slider to its ends; a text field's editor keeps them.
        if tag != Tag::Input {
            e = e.on_step_limit(move |s: &mut S, max: bool, tx: &mut Tx| {
                let delta = if max { f64::INFINITY } else { f64::NEG_INFINITY };
                dispatch(s, id, Event::Step, Data::map([("delta", Data::Num(delta))]), tx);
            });
        }
    }
    if has(Event::SetValue) {
        e = e.on_set_value(move |s: &mut S, value: f64, tx: &mut Tx| {
            dispatch(s, id, Event::SetValue, Data::map([("value", Data::Num(value))]), tx);
        });
    }
    if has(Event::Drag) {
        e = e.on_drag(move |s: &mut S, d: &mut rune::Drag, tx: &mut Tx| {
            dispatch(s, id, Event::Drag, crate::gesture::drag_payload(d), tx);
        });
    }
    if has(Event::Press) {
        e = e.on_press_tx(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::Press, Data::Nil, tx);
        });
    }
    if has(Event::Hover) {
        e = e.on_hover_change(move |s: &mut S, inside: bool, tx: &mut Tx| {
            dispatch(s, id, Event::Hover, Data::map([("inside", Data::Bool(inside))]), tx);
        });
    }
    if has(Event::Focus) || has(Event::Blur) {
        e = e.on_focus_change(move |s: &mut S, focused: bool, tx: &mut Tx| {
            let ev = if focused { Event::Focus } else { Event::Blur };
            if s.effect_ui().wants(id, ev) {
                dispatch(s, id, ev, Data::map([]), tx);
            }
        });
    }
    // Editors send `keydown` from their own field.
    if has(Event::KeyDown) && !content::is_editor(tag) {
        let editable = tag == Tag::Input;
        let key = move |s: &mut S, ev: &rune::KeyEvent, tx: &mut Tx| {
            let payload = key_payload(ev, tx.key_repeat(), editable);
            dispatch(s, id, Event::KeyDown, payload, tx) & answer::PREVENTED != 0
        };
        // A text field's editor takes keys before `on_key`; `keydown` sees them first, as in the DOM.
        e = if tag == Tag::Input { e.on_input_key(key) } else { e.on_key(key) };
    }
    if tag == Tag::Input {
        e = e.on_input_change(move |s: &mut S, tx: &mut Tx| s.effect_ui_mut().input_changed(id, tx));
        if has(Event::Submit) {
            e = e.on_submit(move |s: &mut S, tx: &mut Tx| {
                let value = s.effect_ui().edit_text(id);
                dispatch(s, id, Event::Submit, Data::map([("value", Data::str(&value))]), tx);
            });
        }
    }
    e
}
