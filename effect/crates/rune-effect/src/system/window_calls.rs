//! The window calls: `windowUpdate`, `windowFocus`, `windowClose`, `windowMinimize`,
//! `windowInfo`, `badge`, `windowAttention`, `windowZoom`, `windowTabs`, `windowPointer`,
//! `windowDrag` and `windowCursor`.

use rune::{ResizeEdge, Tx};
use rune_effect_js::Data;

use super::windows::{MAIN, Op, Windows, patch, placement_data};
use super::{Failure, fail, flag, number, ok, settle, text};
use crate::EffectUi;
use crate::js::Completer;
use crate::protocol::Call as CallOp;

/// Where Rune can ask for the person's attention without taking focus.
const ATTENTION: bool = cfg!(any(target_os = "windows", target_os = "macos", target_os = "linux"));

fn badge(args: &Data) -> rune::Taskbar {
    let progress = match text(args, "progress") {
        Some("busy") => rune::TaskbarProgress::Busy,
        Some("paused") => rune::TaskbarProgress::Paused,
        Some("error") => rune::TaskbarProgress::Error,
        _ => rune::TaskbarProgress::None,
    };
    rune::Taskbar::new().progress(progress).badge(count(args), text(args, "label").unwrap_or_default())
}

fn count(args: &Data) -> u32 {
    number(args, "count").unwrap_or(0.0).max(0.0) as u32
}

pub(crate) fn call(ui: &mut EffectUi, op: CallOp, args: &Data, done: Completer, _tx: &mut Tx) {
    let key = text(args, "window").unwrap_or(MAIN).to_owned();
    let w = &mut ui.system.windows;
    if key != MAIN && w.node_of(&key).is_none() {
        return fail(done, Failure::Failed(format!("no window `{key}` is open")));
    }
    let ops = match op {
        CallOp::WindowUpdate => patch(args),
        CallOp::WindowFocus => vec![Op::Focus],
        CallOp::WindowClose => vec![Op::Close],
        CallOp::WindowMinimize => vec![Op::Minimize],
        // iOS badges the app's icon through the notification center.
        CallOp::Badge if cfg!(target_os = "ios") => {
            let shown = rune_notify::set_badge(count(args));
            return if shown { ok(done, Data::Nil) } else { fail(done, Failure::Unsupported("notifications are unavailable".into())) };
        }
        CallOp::Badge if w.handle(&key).is_none() => {
            return fail(done, Failure::Unsupported("this window has no badge".into()));
        }
        CallOp::Badge => vec![Op::Badge(badge(args))],
        CallOp::WindowAttention if !ATTENTION => {
            return fail(done, Failure::Unsupported("this platform can't ask for attention".into()));
        }
        CallOp::WindowAttention => match (flag(args, "on").unwrap_or(true), text(args, "level")) {
            (false, _) => vec![Op::Attention(None)],
            (true, None | Some("informational")) => vec![Op::Attention(Some(rune::Attention::Informational))],
            (true, Some("critical")) => vec![Op::Attention(Some(rune::Attention::Critical))],
            (true, Some(other)) => return fail(done, Failure::Failed(format!("no attention level `{other}`"))),
        },
        CallOp::WindowZoom => vec![Op::Zoom],
        // The system takes the drag only while the button that started it is down.
        CallOp::WindowDrag => match text(args, "edge").map(edge) {
            None => vec![Op::Drag(None)],
            Some(Some(edge)) => vec![Op::Drag(Some(edge))],
            Some(None) => return fail(done, Failure::Failed("`edge` is a side or a corner, such as `southEast`".into())),
        },
        CallOp::WindowCursor => match text(args, "cursor") {
            None => vec![Op::Cursor(None)],
            Some(name) => match crate::style::cursor(name) {
                Some(cursor) => vec![Op::Cursor(Some(cursor))],
                None => return fail(done, Failure::Failed(format!("no cursor `{name}`"))),
            },
        },
        CallOp::WindowTabs => return settle(done, tabs(w, &key, args)),
        CallOp::WindowPointer => return settle(done, pointer(w, &key, args)),
        _ => return ok(done, info(w, &key)),
    };
    w.queue(&key, ops);
    ok(done, Data::Nil);
}

/// Where the window is, its outer size and its tab group, when the system says.
fn info(w: &Windows, key: &str) -> Data {
    let Some(handle) = w.handle(key) else { return Data::Nil };
    let Some(Data::Map(mut fields)) = handle.placement().map(|p| placement_data(&p)) else { return Data::Nil };
    if let Some((width, height)) = handle.outer_size() {
        fields.push(("outerWidth".into(), Data::Num(width.into())));
        fields.push(("outerHeight".into(), Data::Num(height.into())));
    }
    if let Some(id) = handle.tabbing_identifier() {
        fields.push(("tabbingIdentifier".into(), Data::str(&id)));
    }
    Data::Map(fields)
}

/// `{ action: "merge" | "toggleBar" | "add", other }`: macOS window tabs. Answers whether AppKit
/// did it.
fn tabs(w: &Windows, key: &str, args: &Data) -> Result<Data, Failure> {
    if !cfg!(target_os = "macos") {
        return Err(Failure::Unsupported("only macOS has native window tabs".into()));
    }
    let handle = w.handle(key).ok_or_else(|| Failure::Unsupported("this window has no native window".into()))?;
    let done = match text(args, "action") {
        Some("merge") => handle.merge_all_windows(),
        Some("toggleBar") => handle.toggle_tab_bar(),
        Some("add") => {
            let other = text(args, "other").and_then(|k| w.handle(k));
            handle.add_tabbed_window(&other.ok_or_else(|| Failure::Failed("`add` needs another open window".into()))?)
        }
        other => return Err(Failure::Failed(format!("unknown tab action `{}`", other.unwrap_or_default()))),
    };
    Ok(Data::Bool(done))
}

/// `{ x, y }` in the window's points: moves the pointer there.
fn pointer(w: &Windows, key: &str, args: &Data) -> Result<Data, Failure> {
    let (Some(x), Some(y)) = (number(args, "x"), number(args, "y")) else {
        return Err(Failure::Failed("`windowPointer` needs `x` and `y`".into()));
    };
    let handle = w.handle(key).ok_or_else(|| Failure::Unsupported("this window has no native window".into()))?;
    handle.set_pointer_position((x, y)).map(|()| Data::Nil).map_err(Failure::Unsupported)
}

fn edge(name: &str) -> Option<ResizeEdge> {
    Some(match name {
        "north" => ResizeEdge::North,
        "south" => ResizeEdge::South,
        "east" => ResizeEdge::East,
        "west" => ResizeEdge::West,
        "northEast" => ResizeEdge::NorthEast,
        "northWest" => ResizeEdge::NorthWest,
        "southEast" => ResizeEdge::SouthEast,
        "southWest" => ResizeEdge::SouthWest,
        _ => return None,
    })
}
