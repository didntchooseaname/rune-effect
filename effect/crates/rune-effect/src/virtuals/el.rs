use std::borrow::Cow;
use std::ops::Range;
use std::rc::Rc;

use rune::{El, GridSection, GridSectionItem, GrowthSpec, Tx};
use rune_effect_js::Data;

use super::{Axis, Shape, SharedVirtuals};
use crate::protocol::{Event, Prop, Tag};
use crate::style::Env;
use crate::tree::{Node, NodeId, Tree};
use crate::{EffectUi, HostState};

/// How many levels above a list its viewport may sit (a grid's body sits two below).
const VIEWPORT_DEPTH: usize = 4;

fn num(v: Option<&Data>) -> Option<f64> {
    v.and_then(|d| match d {
        Data::Num(n) if n.is_finite() => Some(*n),
        _ => None,
    })
}

fn sizes(v: Option<&Data>) -> Option<Vec<f32>> {
    match v {
        Some(Data::List(l)) => Some(l.iter().map(|d| d.as_f32().unwrap_or(f32::NAN)).collect()),
        _ => None,
    }
}

fn index_of(tree: &Tree, id: NodeId) -> Option<usize> {
    num(tree.get(id)?.prop(Prop::Index)).filter(|n| *n >= 0.0).map(|n| n as usize)
}

/// The child of `parent` drawn for item `i`: children carry their `index`, in order.
fn child_at(tree: &Tree, parent: &Node, i: usize) -> Option<NodeId> {
    let at = parent.children.binary_search_by(|&c| index_of(tree, c).unwrap_or(usize::MAX).cmp(&i)).ok()?;
    Some(parent.children[at])
}

/// The items `parent` holds, from its first to its last indexed child.
fn held(tree: &Tree, parent: &Node) -> Range<usize> {
    let mut indices = parent.children.iter().filter_map(|&c| index_of(tree, c));
    let first = indices.next();
    let last = parent.children.iter().rev().find_map(|&c| index_of(tree, c));
    match (first, last) {
        (Some(a), Some(b)) if b >= a => a..b + 1,
        _ => 0..0,
    }
}

fn count_of(v: &Data) -> usize {
    num(v.get("count")).filter(|n| *n >= 0.0).unwrap_or(0.0) as usize
}

fn size_of(v: &Data) -> f32 {
    num(v.get("size")).filter(|n| *n > 0.0).unwrap_or(1.0) as f32
}

fn overscan_of(v: &Data) -> usize {
    num(v.get("overscan")).filter(|n| *n >= 0.0).unwrap_or(3.0) as usize
}

fn known(v: &Data, i: usize) -> Option<f32> {
    match v.get("sizes") {
        Some(Data::List(l)) => l.get(i).and_then(Data::as_f32).filter(|n| *n >= 0.0),
        _ => None,
    }
}

/// `estimates`: a guess at an item's size that only stands until Rune measures it.
fn estimate(v: &Data, i: usize) -> Option<f32> {
    match v.get("estimates") {
        Some(Data::List(l)) => l.get(i).and_then(Data::as_f32).filter(|n| *n > 0.0),
        _ => None,
    }
}

pub(super) fn known_size(v: &Data, i: usize) -> f32 {
    known(v, i).unwrap_or_else(|| size_of(v))
}

pub(super) fn row_key(tree: &Tree, list: NodeId, i: usize) -> String {
    let keys = tree.get(list).and_then(|n| n.prop(Prop::Virtual)).and_then(|v| v.get("keys"));
    match keys {
        Some(Data::List(l)) => match l.get(i) {
            Some(Data::Str(s)) => s.to_string(),
            _ => i.to_string(),
        },
        _ => i.to_string(),
    }
}

fn keys<S: HostState>(list: NodeId) -> impl for<'a> Fn(&'a S, usize) -> Cow<'a, str> + 'static {
    move |s, i| Cow::Owned(row_key(&s.effect_ui().bridge.tree.borrow(), list, i))
}

/// A grid item's key: the app's explicit `keys`, else the child's `id`, else its index.
fn grid_key(tree: &Tree, list: NodeId, i: usize) -> String {
    let keys = tree.get(list).and_then(|n| n.prop(Prop::Virtual)).and_then(|v| v.get("keys"));
    match keys {
        Some(Data::List(l)) => match l.get(i) {
            Some(Data::Str(s)) => s.to_string(),
            _ => i.to_string(),
        },
        _ => tree
            .get(list)
            .and_then(|n| child_at(tree, n, i))
            .and_then(|child| tree.get(child))
            .and_then(|n| n.prop(Prop::Id))
            .map_or_else(|| i.to_string(), |id| match id {
                Data::Str(s) => s.to_string(),
                Data::Num(n) => n.to_string(),
                _ => i.to_string(),
            }),
    }
}

fn grid_keys<S: HostState>(list: NodeId) -> impl for<'a> Fn(&'a S, usize) -> Cow<'a, str> + 'static {
    move |s, i| Cow::Owned(grid_key(&s.effect_ui().bridge.tree.borrow(), list, i))
}

fn row<S: HostState>(s: &S, list: NodeId, i: usize, env: &Env, horizontal: bool) -> El {
    let ui = s.effect_ui();
    let tree = ui.bridge.tree.borrow();
    let (Some(n), Some(spec)) = (tree.get(list), tree.get(list).and_then(|n| n.prop(Prop::Virtual))) else { return rune::spacer() };
    let child = child_at(&tree, n, i);
    let inner = match child {
        Some(child) => crate::render::node::<S>(&tree, ui, child, env, Some(s)),
        // Rows Rune mounts before the app draws them hold their room.
        None => {
            let size = known_size(spec, i);
            if horizontal { rune::el().w(size).h_full() } else { rune::el().h(size).w_full() }
        }
    };
    if horizontal {
        return rune::row().h_full().child(inner);
    }
    let wrapper = rune::col().w_full().child(inner);
    match child.and_then(|c| Some((c, tree.get(c)?))) {
        Some((c, row)) => growth_row::<S>(wrapper, c, row),
        None => wrapper,
    }
}

/// A vertical list is a growth stack whose rows are these wrappers: they take what the app's row
/// asks of its growth.
fn growth_row<S: HostState>(mut e: El, id: NodeId, n: &Node) -> El {
    let on = |p: Prop| n.prop(p) == Some(&Data::Bool(true));
    if on(Prop::Streaming) {
        e = e.streaming(true);
    }
    if on(Prop::ArrivesWhole) {
        e = e.arrives_whole();
    }
    if let Some(spring) = n.prop(Prop::FoldGlide).and_then(Data::as_str).and_then(|s| crate::style::values::spring(s).ok()) {
        e = e.fold_glide(spring);
        if let Some(pt) = n.prop(Prop::FoldFeather).and_then(Data::as_f32).filter(|pt| pt.is_finite()) {
            e = e.fold_feather(pt);
        }
    }
    if let Some(face) = n.prop(Prop::RowFace).and_then(Data::as_str).and_then(crate::intern::str) {
        e = e.joined_row_face(face);
    }
    if n.events & Event::GrowthSettled.bit() != 0 {
        e = e.on_growth_settled_tx(move |s: &mut S, tx: &mut Tx| {
            s.effect_ui_mut().dispatch_handler(id, Event::GrowthSettled, Data::Nil, tx);
        });
    }
    e
}

fn index(d: &Data) -> Option<usize> {
    num(Some(d)).filter(|n| *n >= 0.0).map(|n| n as usize)
}

/// `grid.sections`: tiles in sections, each after a full-width header.
fn sections_of(g: &Data) -> Option<Vec<GridSection>> {
    let Some(Data::List(l)) = g.get("sections") else { return None };
    let section = |s: &Data| {
        let mut section = GridSection::new(s.get("count").and_then(index).unwrap_or(0));
        if let Some(h) = num(s.get("headerHeight")).filter(|h| *h > 0.0) {
            section = section.header_height(h as f32);
        }
        if s.get("sticky") == Some(&Data::Bool(true)) {
            section = section.sticky();
        }
        section
    };
    Some(l.iter().map(section).collect())
}

/// The item index of a section's header or tile: each section's header, then its tiles.
fn flat(starts: &[usize], item: GridSectionItem) -> usize {
    match item {
        GridSectionItem::Header(s) => starts.get(s).copied().unwrap_or(0),
        GridSectionItem::Tile { section, index } => starts.get(section).map_or(0, |h| h + 1 + index),
    }
}

/// A tile (or full-width row) of a `grid` list; one the app doesn't hold yet keeps a cell's room.
fn tile<S: HostState>(s: &S, list: NodeId, i: usize, env: &Env, (w, h): (f32, f32)) -> El {
    let ui = s.effect_ui();
    let tree = ui.bridge.tree.borrow();
    match tree.get(list).and_then(|n| child_at(&tree, n, i)) {
        Some(child) => crate::render::node::<S>(&tree, ui, child, env, Some(s)),
        None => rune::el().w(w).h(h),
    }
}

fn section_keys<S: HostState>(list: NodeId, starts: Rc<[usize]>) -> impl for<'a> Fn(&'a S, GridSectionItem) -> Cow<'a, str> + 'static {
    move |s, item| Cow::Owned(grid_key(&s.effect_ui().bridge.tree.borrow(), list, flat(&starts, item)))
}

/// `grid`: tiles of `cell` size wrapped into as many columns as fit (or `cols`), with `fullRows`
/// drawn across the whole width, or `sections` of tiles each after a full-width header.
fn grid<S: HostState>(e: El, id: NodeId, g: &Data, sections: Option<Vec<GridSection>>, count: usize, size: f32, env: &Env) -> El {
    let [w, h] = g.get("cell").and_then(crate::style::values::nums::<2>).filter(|[w, h]| *w > 0.0 && *h > 0.0).unwrap_or([size, size]);
    let cell = (w, h);
    let env = env.clone();
    let mut e = match sections {
        Some(sections) => {
            let starts: Rc<[usize]> = sections
                .iter()
                .scan(0, |at, s| {
                    let header = *at;
                    *at += s.count + 1;
                    Some(header)
                })
                .collect();
            let key = section_keys::<S>(id, starts.clone());
            e.virtual_grid_sections(sections, cell, key, move |s: &S, item| tile::<S>(s, id, flat(&starts, item), &env, cell))
        }
        None => {
            let e = e.virtual_grid(count, cell, grid_keys::<S>(id), move |s: &S, i| tile::<S>(s, id, i, &env, cell));
            match g.get("fullRows") {
                Some(Data::List(l)) => e.virtual_grid_full_rows(l.iter().filter_map(index)),
                _ => e,
            }
        }
    };
    if let Some(cols) = g.get("cols").and_then(index).filter(|c| *c >= 1) {
        e = e.virtual_grid_cols(cols);
    }
    e
}

/// A list element whose `virtual` prop describes its items: Rune builds the rows it mounts
/// from the indexed children the app holds.
pub(crate) fn list<S: HostState>(e: El, tree: &Tree, ui: &EffectUi, id: NodeId, n: &Node, env: &Env) -> El {
    let Some(v) = n.prop(Prop::Virtual) else { return e };
    let grid_spec = v.get("grid").filter(|g| matches!(g, Data::Map(_)));
    let sections = grid_spec.and_then(sections_of);
    let count = match &sections {
        Some(sections) => sections.iter().map(|s| s.count + 1).sum::<usize>(),
        None => count_of(v),
    };
    let (size, horizontal) = (size_of(v), grid_spec.is_none() && v.get("horizontal") == Some(&Data::Bool(true)));
    let columns = v.get("columns").filter(|_| grid_spec.is_none()).map(|c| {
        let axis = Axis { count: count_of(c), size: size_of(c), sizes: sizes(c.get("sizes")) };
        // The columns the app holds are the cells of its first row.
        let first = n.children.first().and_then(|&r| tree.get(r));
        (axis, overscan_of(c), first.map(|r| held(tree, r)).unwrap_or(0..0))
    });
    let shape = Shape { count, overscan: overscan_of(v), horizontal, held: held(tree, n), columns };
    ui.virtuals.borrow_mut().configure(id, shape);
    let mut e = match grid_spec {
        Some(g) => grid::<S>(e, id, g, sections, count, size, env),
        None => {
            let env = env.clone();
            let key = keys::<S>(id);
            let build = move |s: &S, i: usize| row::<S>(s, id, i, &env, horizontal);
            if horizontal { e.virtual_cols(count, size, key, build) } else { e.growth(GrowthSpec::default()).virtual_rows(count, size, key, build) }
        }
    };
    if grid_spec.is_none() && v.get("sizes").is_some() {
        e = e.virtual_row_heights(move |s: &S, i: usize| {
            let tree = s.effect_ui().bridge.tree.borrow();
            tree.get(id).and_then(|n| n.prop(Prop::Virtual)).and_then(|v| known(v, i))
        });
    }
    if grid_spec.is_none() && v.get("estimates").is_some() {
        e = e
            .virtual_row_estimates(move |s: &S, i: usize| {
                let tree = s.effect_ui().bridge.tree.borrow();
                tree.get(id).and_then(|n| n.prop(Prop::Virtual)).and_then(|v| estimate(v, i))
            })
            .virtual_row_estimates_version(tree.revision(id, Prop::Virtual));
    }
    // Keys change only with the `virtual` prop, so Rune reads them again only then.
    e.virtual_rows_version((count, tree.revision(id, Prop::Virtual)))
        .virtual_overscan(1.0, 0.5)
        .on_visible_rows(move |s: &mut S, rows| {
            s.effect_ui().virtuals.borrow_mut().visible(id, rows);
            false
        })
}

/// A scroll viewport around virtual lists reports its offset to them.
pub(crate) fn viewport(mut e: El, tree: &Tree, id: NodeId, virtuals: &SharedVirtuals) -> El {
    for list in tree.virtual_lists() {
        let mut at = tree.get(list).and_then(|n| n.parent);
        for _ in 0..VIEWPORT_DEPTH {
            let Some(p) = at else { break };
            if p == id {
                let virtuals = virtuals.clone();
                e = e.chain_scroll_offset(move |pos| virtuals.borrow_mut().scrolled(list, &pos));
                break;
            }
            if tree.get(p).and_then(Node::tag) == Some(Tag::Scroll) {
                break;
            }
            at = tree.get(p).and_then(|n| n.parent);
        }
    }
    e
}
