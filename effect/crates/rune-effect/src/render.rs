use rune::{El, Tx, col, row, spacer};

use rune_effect_js::Data;
use crate::keys::key_payload_tx;
use crate::protocol::{Event, EventMask, Prop, Tag, answer};
use crate::rich::Rich;
use crate::style::{self, Env};
use crate::tree::{Kind, Node, NodeId, ROOT, Tree};
use crate::{EffectUi, HostState, content, inputs, shapes};

pub fn key_of(n: &Node, id: NodeId) -> String {
    match n.prop(Prop::Id) {
        Some(Data::Str(s)) => s.to_string(),
        Some(Data::Num(v)) => v.to_string(),
        _ => format!("ru{id}"),
    }
}

/// The key of what one window draws, around its body and layers.
pub(crate) const LAYERS: &str = "rune-effect-layers";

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
    stack.key(LAYERS)
}

pub(crate) fn node<S: HostState>(tree: &Tree, ui: &EffectUi, id: NodeId, env: &Env, state: Option<&S>) -> El {
    let Some(n) = tree.get(id) else { return spacer() };
    // Fields and editors read live TextEdit state, so they are never memoized.
    if n.tag().is_some_and(|t| matches!(t, Tag::Input | Tag::Textarea) || content::is_editor(t)) {
        return build::<S>(tree, ui, id, n, env, state);
    }
    // A memo id becomes its root's key.
    rune::memo::memo_with_hash(key_of(n, id), tree.version_of(n), || build::<S>(tree, ui, id, n, env, state))
}

fn build<S: HostState>(tree: &Tree, ui: &EffectUi, id: NodeId, n: &Node, env: &Env, state: Option<&S>) -> El {
    let tag = match &n.kind {
        Kind::Text(t) => return rune::text(t.as_str()).font(env.text).color(env.text_color()),
        Kind::Element(tag) => *tag,
    };
    let is_text = matches!(tag, Tag::Text | Tag::Span | Tag::Input | Tag::Textarea | Tag::RichText);
    let mut e = match tag {
        Tag::View | Tag::Col | Tag::Window => col(),
        Tag::Row => row(),
        Tag::Scroll => col().scroll(rune::ScrollSpec::default()),
        Tag::Spacer => spacer(),
        Tag::Text | Tag::Span => text::<S>(tree, id, env),
        Tag::Input | Tag::Textarea => inputs::element::<S>(ui, id, n, env),
        Tag::Image => ui.images.borrow_mut().element(id, n),
        Tag::Icon => shapes::icon(n, env),
        Tag::Shape => shapes::element(n, env),
        _ => {
            let shown = n.children.iter().filter(|&&c| !tree.is_layered(c) && !tree.is_window(c));
            let children = shown.map(|&c| node::<S>(tree, ui, c, env, state)).collect();
            content::element(&content::Build::new(ui, state, id, n, env, key_of(n, id)), children)
        }
    };
    let textures = if n.prop(Prop::Shader).is_some() { ui.images.borrow_mut().shader_textures(id, n) } else { Vec::new() };
    e = style::apply(e, &n.props, env, is_text, &textures);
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
    let leaf = matches!(tag, Tag::Text | Tag::Span | Tag::Input | Tag::Textarea | Tag::Icon | Tag::Shape);
    if n.prop(Prop::Virtual).is_some() {
        e = crate::virtuals::list::<S>(e, tree, ui, id, n, env);
    } else if !leaf && !content::is_content(tag) {
        for &child in &n.children {
            if !tree.is_layered(child) && !tree.is_window(child) {
                let built = node::<S>(tree, ui, child, env, state);
                // A `portal` child draws in the overlay target it names, owned by this element.
                e = match tree.get(child).and_then(|c| c.prop(Prop::Portal)?.as_str()) {
                    Some(target) => e.portal(target.to_owned(), built),
                    None => e.child(built),
                };
            }
        }
    }
    e = style::after_children(e, &n.props, is_text);
    // A gesture takes the element's drag; the handlers get the events it leaves.
    let (mut e, events) = crate::gesture::attach::<S>(e, tree, id, n);
    e = handlers::<S>(e, id, n, events, tag);
    e = observers::<S>(e, ui, id, n, tag);
    e = crate::watch::attach::<S>(e, id, n, events, tag);
    e = crate::pointer::attach::<S>(e, ui, id, n, events);
    e = crate::system::clipboard::drag_out::<S>(e, id, n);
    let key = key_of(n, id);
    // Reading the placement makes the memo rebuild when a flip changes it.
    if n.events & Event::Place.bit() != 0
        && n.prop(Prop::Anchor).is_some()
        && let Some((side, align)) = rune::memo::anchor_placement(&key)
    {
        ui.placements.borrow_mut().observe(id, side, align);
    }
    // Kept mounted with its scroll offsets and fields, but taking no room. Set last, so no
    // builder that sets how it lays out (a grid, say) shows it again.
    let hidden = n.prop(Prop::Hidden) == Some(&Data::Bool(true));
    if tag == Tag::Textarea {
        return inputs::grow(e.key(key.clone()), n, &key).hidden(hidden);
    }
    e.key(key).hidden(hidden)
}

/// A `text` (or a lone `span`) with what its spans mark; a span with `href` or a `press`
/// handler is a link in it.
fn text<S: HostState>(tree: &Tree, id: NodeId, env: &Env) -> El {
    let rich = Rich::of(tree, id, env);
    let links = rich.has_links();
    let mut e = rich.element();
    if !links {
        return e;
    }
    if spans_want(tree, id, Event::ContextMenu) {
        e = e.on_link_secondary(move |s: &mut S, link: &str, p: rune::PointerPress, tx: &mut Tx| {
            if let Ok(span) = link.parse::<NodeId>()
                && s.effect_ui().wants(span, Event::ContextMenu)
            {
                dispatch(s, span, Event::ContextMenu, Data::map([("x", num(p.x)), ("y", num(p.y))]), tx);
            }
        });
    }
    if spans_want(tree, id, Event::Hover) {
        e = e.on_link_hover(move |s: &mut S, link: Option<&str>, _: Option<[f32; 4]>, tx: &mut Tx| {
            let now = link.and_then(|l| l.parse::<NodeId>().ok());
            let ui = s.effect_ui_mut();
            let before = match now {
                Some(span) => ui.link_hover.insert(id, span),
                None => ui.link_hover.remove(&id),
            };
            if before == now {
                return;
            }
            for (span, inside) in [(before, false), (now, true)] {
                if let Some(span) = span
                    && s.effect_ui().wants(span, Event::Hover)
                {
                    dispatch(s, span, Event::Hover, Data::map([("inside", Data::Bool(inside))]), tx);
                }
            }
        });
    }
    // Keyboard focus moving onto a link focuses its span, with the rect of its first line.
    if spans_want(tree, id, Event::Focus) || spans_want(tree, id, Event::Blur) {
        e = e.on_link_focus(move |s: &mut S, link: Option<&str>, rect: Option<[f32; 4]>, tx: &mut Tx| {
            let now = link.and_then(|l| l.parse::<NodeId>().ok());
            let ui = s.effect_ui_mut();
            let before = match now {
                Some(span) => ui.link_focus.insert(id, span),
                None => ui.link_focus.remove(&id),
            };
            if before == now {
                return;
            }
            if let Some(span) = before
                && s.effect_ui().wants(span, Event::Blur)
            {
                dispatch(s, span, Event::Blur, Data::map([]), tx);
            }
            if let Some(span) = now
                && s.effect_ui().wants(span, Event::Focus)
            {
                let payload = match rect {
                    Some([x, y, w, h]) => Data::map([("x", num(x)), ("y", num(y)), ("width", num(w)), ("height", num(h))]),
                    None => Data::map([]),
                };
                dispatch(s, span, Event::Focus, payload, tx);
            }
        });
    }
    e.on_link(move |s: &mut S, link: &str, tx: &mut Tx| {
        let Ok(span) = link.parse::<NodeId>() else { return };
        if s.effect_ui().wants(span, Event::Press) {
            dispatch(s, span, Event::Press, Data::Nil, tx);
        } else if let Some(href) = s.effect_ui().with_tree(|t| t.get(span).and_then(|n| n.prop(Prop::Href)?.as_str().map(str::to_owned))) {
            let _ = tx.open_url(&href);
        }
    })
}

/// Whether a span inside text `id` handles `ev`.
fn spans_want(tree: &Tree, id: NodeId, ev: Event) -> bool {
    tree.get(id).is_some_and(|n| {
        n.children.iter().any(|&c| tree.get(c).is_some_and(|k| k.tag() == Some(Tag::Span) && k.events & ev.bit() != 0) || spans_want(tree, c, ev))
    })
}

fn dispatch<S: HostState>(s: &mut S, id: NodeId, event: Event, payload: Data, tx: &mut Tx) -> u32 {
    s.effect_ui_mut().dispatch_handler(id, event, payload, tx)
}

fn num(n: f32) -> Data {
    Data::Num(n.into())
}

/// `press`: whether the press brought the window forward, when Rune can tell.
fn press_payload(tx: &Tx) -> Data {
    let activation = match tx.press_activation() {
        Some(rune::PressActivation::Ordinary) => "ordinary",
        Some(rune::PressActivation::Activating) => "activating",
        Some(rune::PressActivation::Unknown) => "unknown",
        None => return Data::Map(Vec::new()),
    };
    Data::map([("activation", Data::str(activation))])
}

/// Events that report where things are: context menus, scrolling, layout, pointer moves,
/// visibility, selections and dropped files.
fn observers<S: HostState>(mut e: El, ui: &EffectUi, id: NodeId, n: &Node, tag: Tag) -> El {
    let has = |ev: Event| n.events & ev.bit() != 0;
    if has(Event::Visible) {
        e = e.on_visible(move |s: &mut S, on: bool, tx: &mut Tx| {
            dispatch(s, id, Event::Visible, Data::map([("visible", Data::Bool(on))]), tx);
        });
    }
    // Rune reports these mid-frame without a transaction: they reach the app on the next poll.
    if has(Event::AtBottom) {
        let scrolls = ui.scrolls.clone();
        e = e.on_at_bottom_if(move |_: &mut S, at: bool| {
            scrolls.borrow_mut().edge(id, Event::AtBottom, at);
            false
        });
    }
    if has(Event::FarFromBottom) {
        let scrolls = ui.scrolls.clone();
        let v = n.prop(Prop::FarFromBottom);
        let report = move |_: &mut S, far: bool| {
            scrolls.borrow_mut().edge(id, Event::FarFromBottom, far);
            false
        };
        // `{ gap }`: a fixed distance from the end, whatever the view's height.
        if let Some(gap) = v.and_then(|v| v.get("gap")?.as_f32()) {
            e = e.on_scroll_tail_gap_if(gap, report);
        } else {
            let min = v.and_then(|v| v.as_f32().or_else(|| v.get("min")?.as_f32())).filter(|m| m.is_finite()).unwrap_or(0.0);
            let frame = v.and_then(|v| v.get("frame")?.as_str());
            e = e.on_far_from_bottom_if(min, frame, report);
        }
    }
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
    if has(Event::PointerMove) {
        e = e.on_pointer_move_local(move |s: &mut S, p: rune::PointerEvent, tx: &mut Tx| {
            dispatch(s, id, Event::PointerMove, crate::pointer::pointer_payload(&p), tx);
        });
    }
    if has(Event::Select) && !content::is_content(tag) {
        e = if matches!(tag, Tag::Input | Tag::Textarea) {
            e.on_input_selection(move |s: &mut S, tx: &mut Tx| {
                let payload = s.effect_ui().edits.get(&id).map(inputs::selection);
                if let Some(payload) = payload {
                    dispatch(s, id, Event::Select, payload, tx);
                }
            })
        } else {
            e.on_selection_change(move |s: &mut S, change: &rune::SelectionChange, tx: &mut Tx| {
                let text = change.selection().map_or(Data::str(""), |sel| Data::str(sel.text()));
                dispatch(s, id, Event::Select, Data::map([("text", text)]), tx);
            })
        };
    }
    if has(Event::Paste) {
        e = if matches!(tag, Tag::Input | Tag::Textarea) {
            e.on_input_paste(move |s: &mut S, content: &rune::ClipboardContent, tx: &mut Tx| {
                dispatch(s, id, Event::Paste, Data::map([("text", Data::str(content.text()))]), tx) & answer::PREVENTED != 0
            })
        } else {
            e.on_paste(move |s: &mut S, text: &str, tx: &mut Tx| {
                dispatch(s, id, Event::Paste, Data::map([("text", Data::str(text))]), tx);
            })
        };
    }
    e
}

/// What tunes a modal, which Rune reads once the element is one.
fn modal_options(mut e: El, n: &Node) -> El {
    let flag = |p: Prop| n.prop(p).and_then(Data::as_bool);
    if let Some(on) = flag(Prop::ModalClickOutside) {
        e = e.modal_click_outside(on);
    }
    if let Some(on) = flag(Prop::ModalWheelOutside) {
        e = e.modal_wheel_outside(on);
    }
    if let Some(on) = flag(Prop::ModalSecondaryRepost) {
        e = e.modal_secondary_repost(on);
    }
    if let Some(host) = n.prop(Prop::ModalScope).and_then(Data::as_str) {
        e = e.modal_scope(host);
    }
    e
}

fn handlers<S: HostState>(mut e: El, id: NodeId, n: &Node, mask: EventMask, tag: Tag) -> El {
    let mask = mask & !content::own_events(tag);
    let has = |ev: Event| mask & ev.bit() != 0;
    let modal = n.prop(Prop::Modal) == Some(&Data::Bool(true));
    let editable = matches!(tag, Tag::Input | Tag::Textarea);
    let reason = |r: &str| Data::map([("reason", Data::str(r))]);
    if modal && has(Event::Dismiss) {
        e = e.modal_tx(true, move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::Dismiss, reason("outside"), tx);
        });
    } else if modal {
        e = e.modal_trap();
    }
    if modal {
        e = modal_options(e, n);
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
        if !editable {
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
    // A pane or scrim: presses run as `press` does, but it stays what its role says and takes no focus.
    if has(Event::BackgroundPress) && !has(Event::Press) {
        e = e.on_background_press(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::BackgroundPress, Data::Nil, tx);
        });
    }
    if has(Event::Press) {
        e = e.on_press(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::Press, press_payload(tx), tx);
        });
    }
    if has(Event::DoublePress) {
        e = e.on_double_press(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::DoublePress, Data::Nil, tx);
        });
    }
    if has(Event::MiddlePress) {
        e = e.on_middle_press(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::MiddlePress, Data::Nil, tx);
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
    if has(Event::FocusWithin) {
        e = e.on_focus_within_change(move |s: &mut S, inside: bool, tx: &mut Tx| {
            dispatch(s, id, Event::FocusWithin, Data::map([("inside", Data::Bool(inside))]), tx);
        });
    }
    if has(Event::Action) {
        for (name, label) in n.prop(Prop::Actions).map(style::a11y_actions).unwrap_or_default() {
            let payload = Data::map([("name", Data::str(&name))]);
            e = e.a11y_action(name, label, move |s: &mut S, tx: &mut Tx| {
                dispatch(s, id, Event::Action, payload.clone(), tx);
            });
        }
    }
    // VoiceOver's Magic Tap goes from the focused element outwards until a handler takes it.
    if has(Event::MagicTap) {
        e = e.on_magic_tap(move |s: &mut S, tx: &mut Tx| {
            dispatch(s, id, Event::MagicTap, Data::Map(Vec::new()), tx) & answer::HANDLED != 0
        });
    }
    // Editors and previews send `keydown` themselves (`own_events`).
    if has(Event::KeyDown) {
        let key = move |s: &mut S, ev: &rune::KeyEvent, tx: &mut Tx| {
            let payload = key_payload_tx(ev, tx, editable);
            dispatch(s, id, Event::KeyDown, payload, tx) & answer::PREVENTED != 0
        };
        // A text field's editor takes keys before `on_key`; `keydown` sees them first, as in the
        // DOM. `keyCapture` hears keys bound for what is focused inside first, and a `keyLayer`
        // (an open popup) those of the element that keeps focus outside it.
        let on = |p: Prop| n.prop(p) == Some(&Data::Bool(true));
        e = if editable {
            e.on_input_key(key)
        } else if on(Prop::KeyLayer) {
            e.key_layer(key)
        } else if on(Prop::KeyCapture) {
            e.on_key_preview(key)
        } else {
            e.on_key(key)
        };
    }
    if editable {
        e = e.on_input_change(move |s: &mut S, tx: &mut Tx| s.effect_ui_mut().input_changed(id, tx));
    }
    let submits = tag == Tag::Input || (tag == Tag::Textarea && n.prop(Prop::ReturnInsertsNewline).is_some_and(|v| v.as_bool().is_some()));
    if submits && has(Event::Submit) {
        e = e.on_submit(move |s: &mut S, tx: &mut Tx| {
            let value = s.effect_ui().edit_text(id);
            dispatch(s, id, Event::Submit, Data::map([("value", Data::str(&value))]), tx);
        });
    }
    e
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "render_tests.rs"]
mod tests;
