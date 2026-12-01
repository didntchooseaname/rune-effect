use std::cell::Cell;
use std::io::IsTerminal;
use std::rc::Rc;

use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{AsyncHandle, Data};

use crate::mailbox::Mailbox;
use crate::streams::{Entry, Streams, read_into, write_from};
use crate::{bad_argument, io_error, pairs_data, sync_fn};

/// Node's `process.platform` names, which `UserDirectories` and path code expect.
pub(crate) fn platform_name(os: &str) -> &str {
    match os {
        "macos" | "ios" => "darwin",
        "windows" => "win32",
        other => other,
    }
}

fn lossy(s: std::ffi::OsString) -> String {
    s.into_string().unwrap_or_else(|s| s.to_string_lossy().into_owned())
}

/// The host's standard streams as stream handles, opened once: a second reader of the
/// process's stdin would race the first for input.
fn stdio(streams: &Streams, fd: usize) -> Result<u32, String> {
    let entry = match fd {
        0 => {
            let mailbox = Mailbox::new(4);
            read_into("stdin", std::io::stdin(), mailbox.clone())?;
            Entry::reader(mailbox)
        }
        1 => Entry::writer(write_from("stdout", std::io::stdout(), drop)?),
        _ => Entry::writer(write_from("stderr", std::io::stderr(), drop)?),
    };
    Ok(streams.add(entry))
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    _handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let opened: Rc<[Cell<Option<u32>>; 3]> = Rc::default();
    let s = streams.clone();
    o.set(
        "stdio",
        sync_fn(ctx, move |a| {
            let fd = match a.uint(0, "fd")? {
                fd @ 0..=2 => fd as usize,
                _ => return Err(bad_argument("fd must be 0, 1 or 2")),
            };
            let id = match opened[fd].get() {
                Some(id) => id,
                None => stdio(&s, fd)?,
            };
            opened[fd].set(Some(id));
            Ok(Data::Num(f64::from(id)))
        })?,
    )?;
    o.set(
        "isTerminal",
        sync_fn(ctx, |a| {
            Ok(Data::Bool(match a.uint(0, "fd")? {
                0 => std::io::stdin().is_terminal(),
                1 => std::io::stdout().is_terminal(),
                _ => std::io::stderr().is_terminal(),
            }))
        })?,
    )?;
    o.set(
        "cwd",
        sync_fn(ctx, |_| {
            let dir = std::env::current_dir().map_err(|e| io_error(&e))?;
            Ok(Data::Str(dir.to_string_lossy().into()))
        })?,
    )?;
    o.set("tmpdir", sync_fn(ctx, |_| Ok(Data::Str(std::env::temp_dir().to_string_lossy().into())))?)?;
    o.set(
        "homedir",
        sync_fn(ctx, |_| Ok(std::env::home_dir().map_or(Data::Nil, |d| Data::Str(d.to_string_lossy().into()))))?,
    )?;
    o.set("platform", sync_fn(ctx, |_| Ok(Data::str(platform_name(std::env::consts::OS))))?)?;
    o.set("env", sync_fn(ctx, |_| Ok(pairs_data(std::env::vars_os().map(|(k, v)| (lossy(k), lossy(v))))))?)?;
    o.set(
        "args",
        sync_fn(ctx, |_| Ok(Data::List(std::env::args_os().map(|a| Data::Str(lossy(a).into())).collect())))?,
    )?;
    o.set("pid", sync_fn(ctx, |_| Ok(Data::Num(f64::from(std::process::id()))))?)?;
    Ok(o)
}
