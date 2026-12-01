use std::rc::Rc;

use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{AsyncHandle, Data};

use crate::streams::{Entry, Streams};
use crate::{bad_argument, sync_fn};

#[cfg(unix)]
mod unix {
    use std::sync::atomic::{AtomicI32, Ordering};
    use std::sync::{Arc, Mutex, OnceLock, Weak};

    use rune_effect_js::Data;

    use crate::mailbox::Mailbox;

    pub(super) fn size(fd: i32) -> Option<(u16, u16)> {
        // SAFETY: `winsize` is plain data and TIOCGWINSZ only writes it.
        let mut ws: libc::winsize = unsafe { std::mem::zeroed() };
        let ok = unsafe { libc::ioctl(fd, libc::TIOCGWINSZ, &mut ws) } == 0;
        (ok && ws.ws_col > 0).then_some((ws.ws_col, ws.ws_row))
    }

    /// The terminal's settings before raw mode, restored when it ends.
    static SAVED: Mutex<Option<libc::termios>> = Mutex::new(None);

    pub(super) fn set_raw(enabled: bool) -> std::io::Result<bool> {
        let fd = libc::STDIN_FILENO;
        // SAFETY: isatty takes a plain descriptor.
        if unsafe { libc::isatty(fd) } != 1 {
            return Ok(false);
        }
        let mut saved = SAVED.lock().unwrap();
        if enabled {
            if saved.is_some() {
                return Ok(true);
            }
            // SAFETY: `termios` is plain data that tcgetattr fills.
            let mut original: libc::termios = unsafe { std::mem::zeroed() };
            if unsafe { libc::tcgetattr(fd, &mut original) } != 0 {
                return Err(std::io::Error::last_os_error());
            }
            let mut raw = original;
            // Node's `setRawMode`: no echo, no line editing, no signals, bytes as typed.
            // SAFETY: cfmakeraw edits the struct it is given.
            unsafe { libc::cfmakeraw(&mut raw) };
            raw.c_oflag |= libc::OPOST | libc::ONLCR;
            if unsafe { libc::tcsetattr(fd, libc::TCSANOW, &raw) } != 0 {
                return Err(std::io::Error::last_os_error());
            }
            *saved = Some(original);
        } else if let Some(original) = saved.take() {
            // SAFETY: restores settings tcgetattr returned.
            if unsafe { libc::tcsetattr(fd, libc::TCSANOW, &original) } != 0 {
                return Err(std::io::Error::last_os_error());
            }
        }
        Ok(true)
    }

    static PIPE: AtomicI32 = AtomicI32::new(-1);

    extern "C" fn on_winch(_: libc::c_int) {
        let fd = PIPE.load(Ordering::Relaxed);
        if fd >= 0 {
            // SAFETY: write(2) is async-signal-safe; a full pipe already holds a wake-up.
            unsafe { libc::write(fd, [1u8].as_ptr().cast(), 1) };
        }
    }

    fn watchers() -> &'static Mutex<Vec<Weak<Mailbox>>> {
        static WATCHERS: OnceLock<Mutex<Vec<Weak<Mailbox>>>> = OnceLock::new();
        WATCHERS.get_or_init(|| {
            start();
            Mutex::default()
        })
    }

    /// Installs a SIGWINCH handler that wakes a thread through a pipe; the thread tells
    /// every live watcher.
    fn start() {
        let mut fds = [0; 2];
        // SAFETY: pipe(2) fills the two descriptors.
        if unsafe { libc::pipe(fds.as_mut_ptr()) } != 0 {
            return;
        }
        // SAFETY: plain descriptor flags.
        unsafe { libc::fcntl(fds[1], libc::F_SETFL, libc::O_NONBLOCK) };
        PIPE.store(fds[1], Ordering::Relaxed);
        let reader = fds[0];
        let spawned = std::thread::Builder::new().name("rune-platform-winch".into()).spawn(move || {
            let mut buf = [0u8; 64];
            // SAFETY: reads into a local buffer from the pipe this thread owns.
            while unsafe { libc::read(reader, buf.as_mut_ptr().cast(), buf.len()) } > 0 {
                watchers().lock().unwrap().retain(|w| w.upgrade().is_some_and(|m| m.offer(Ok(Data::Bool(true)))));
            }
        });
        if spawned.is_ok() {
            // SAFETY: the handler only calls write(2).
            unsafe { libc::signal(libc::SIGWINCH, on_winch as *const () as libc::sighandler_t) };
        }
    }

    pub(super) fn watch() -> Arc<Mailbox> {
        let mailbox = Mailbox::new(1);
        watchers().lock().unwrap().push(Arc::downgrade(&mailbox));
        mailbox
    }
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    _handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    // size(fd) -> [columns, rows] | undefined when `fd` is not a terminal.
    o.set(
        "size",
        sync_fn(ctx, |a| {
            let fd = a.uint(0, "fd")?;
            if fd > 2 {
                return Err(bad_argument("fd must be 0, 1 or 2"));
            }
            #[cfg(unix)]
            if let Some((columns, rows)) = unix::size(fd as i32) {
                return Ok(Data::List(vec![Data::Num(f64::from(columns)), Data::Num(f64::from(rows))]));
            }
            Ok(Data::Nil)
        })?,
    )?;
    // setRawMode(enabled) -> whether stdin is a terminal whose mode changed.
    o.set(
        "setRawMode",
        sync_fn(ctx, |a| {
            #[cfg(unix)]
            return unix::set_raw(a.flag(0)).map(Data::Bool).map_err(|e| crate::io_error(&e));
            #[cfg(not(unix))]
            {
                let _ = a;
                Ok(Data::Bool(false))
            }
        })?,
    )?;
    // resizes() -> stream id that yields `true` after each terminal resize.
    let s = streams.clone();
    o.set(
        "resizes",
        sync_fn(ctx, move |_| {
            #[cfg(unix)]
            let mailbox = unix::watch();
            #[cfg(not(unix))]
            let mailbox = crate::mailbox::Mailbox::new(1);
            Ok(Data::Num(f64::from(s.add(Entry::reader(mailbox)))))
        })?,
    )?;
    Ok(o)
}
