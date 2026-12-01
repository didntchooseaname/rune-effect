use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpStream};
use std::rc::Rc;
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};

use rune_effect_js::rquickjs::{self, Ctx, Exception, Function, Object};
use rune_effect_js::{AsyncHandle, Completer, Data, host_fn};

use crate::mailbox::Mailbox;
use crate::streams::{Entry, Streams, WriteCmd, read_loop, write_loop};
use crate::{Args, io_error, spawn_thread};

enum Target {
    Tcp(String, u16),
    #[cfg(unix)]
    Unix(String),
}

pub(crate) enum Conn {
    Tcp(TcpStream),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixStream),
}

impl Conn {
    fn open(target: &Target) -> io::Result<Self> {
        match target {
            Target::Tcp(host, port) => {
                let s = TcpStream::connect((host.as_str(), *port))?;
                s.set_nodelay(true)?;
                Ok(Self::Tcp(s))
            }
            #[cfg(unix)]
            Target::Unix(path) => Ok(Self::Unix(std::os::unix::net::UnixStream::connect(path)?)),
        }
    }

    pub(crate) fn try_clone(&self) -> io::Result<Self> {
        Ok(match self {
            Self::Tcp(s) => Self::Tcp(s.try_clone()?),
            #[cfg(unix)]
            Self::Unix(s) => Self::Unix(s.try_clone()?),
        })
    }

    pub(crate) fn shutdown(&self, how: Shutdown) {
        let _ = match self {
            Self::Tcp(s) => s.shutdown(how),
            #[cfg(unix)]
            Self::Unix(s) => s.shutdown(how),
        };
    }

    pub(crate) fn set_read_timeout(&self, timeout: Option<std::time::Duration>) -> io::Result<()> {
        match self {
            Self::Tcp(s) => s.set_read_timeout(timeout),
            #[cfg(unix)]
            Self::Unix(s) => s.set_read_timeout(timeout),
        }
    }

    /// The peer's IP address; Unix sockets have none.
    pub(crate) fn peer_ip(&self) -> Option<String> {
        match self {
            Self::Tcp(s) => s.peer_addr().ok().map(|a| a.ip().to_string()),
            #[cfg(unix)]
            Self::Unix(_) => None,
        }
    }
}

impl Read for Conn {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Tcp(s) => s.read(buf),
            #[cfg(unix)]
            Self::Unix(s) => s.read(buf),
        }
    }
}

impl Write for Conn {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        match self {
            Self::Tcp(s) => s.write(buf),
            #[cfg(unix)]
            Self::Unix(s) => s.write(buf),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// Lets `close` shut down a connection that a worker may still be opening.
#[derive(Default)]
struct Slot {
    conn: Option<Conn>,
    closed: bool,
}

fn target(a: &Args) -> Result<Target, String> {
    let options = a.get(0);
    if let Some(path) = options.get("path").and_then(Data::as_str) {
        #[cfg(unix)]
        return Ok(Target::Unix(path.to_owned()));
        #[cfg(not(unix))]
        return Err(format!("unix sockets are not supported on this platform: {path}"));
    }
    let host = options.get("host").and_then(Data::as_str).unwrap_or("localhost").to_owned();
    match options.get("port") {
        Some(Data::Num(p)) if p.fract() == 0.0 && (0.0..=65535.0).contains(p) => Ok(Target::Tcp(host, *p as u16)),
        _ => Err("port must be an integer between 0 and 65535".into()),
    }
}

fn connect(
    target: Target,
    slot: Arc<Mutex<Slot>>,
    rx: std::sync::mpsc::Receiver<WriteCmd>,
    mailbox: Arc<Mailbox>,
    ready: Completer,
) {
    let conn = match Conn::open(&target) {
        Ok(c) => c,
        Err(e) => {
            mailbox.end();
            return ready.reject(io_error(&e));
        }
    };
    let clones = conn.try_clone().and_then(|w| Ok((w, conn.try_clone()?)));
    let (writer, keep) = match clones {
        Ok(c) => c,
        Err(e) => {
            mailbox.end();
            return ready.reject(io_error(&e));
        }
    };
    {
        let mut slot = slot.lock().unwrap();
        if slot.closed {
            conn.shutdown(Shutdown::Both);
            mailbox.end();
            return ready.reject("BadResource: the socket was closed while connecting");
        }
        slot.conn = Some(keep);
    }
    let started = spawn_thread("tcp-write", move || write_loop(&rx, writer, |w| w.shutdown(Shutdown::Write)));
    if let Err(e) = started {
        conn.shutdown(Shutdown::Both);
        mailbox.end();
        return ready.reject(e);
    }
    ready.resolve(Data::Nil);
    read_loop(conn, &mailbox);
}

/// The `DnsError` reason for a failed `getaddrinfo`.
pub(crate) fn lookup_reason(e: &io::Error) -> &'static str {
    let text = e.to_string().to_ascii_lowercase();
    if ["not known", "no address", "nodename nor servname", "no such host", "not found"]
        .iter()
        .any(|t| text.contains(t))
    {
        "NotFound"
    } else if text.contains("temporary") || text.contains("try again") {
        "Temporary"
    } else if text.contains("timed out") {
        "Timeout"
    } else {
        "Unknown"
    }
}

/// The system resolver's addresses for `host`, in its order.
fn lookup(host: &str) -> Result<Data, String> {
    use std::net::ToSocketAddrs;
    let addrs = (host, 0).to_socket_addrs().map_err(|e| format!("{}: {e}", lookup_reason(&e)))?;
    Ok(Data::List(addrs.map(|a| Data::Str(a.ip().to_string().into())).collect()))
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    // lookup(host) -> Promise<string[]>, on the I/O pool: getaddrinfo blocks.
    o.set(
        "lookup",
        crate::pool_fn(ctx, handle, |a| {
            let host = a.str(0, "host")?;
            Ok(move || lookup(&host))
        })?,
    )?;
    let (h, s) = (handle.clone(), streams.clone());
    // connect({ host, port } | { path }) -> { id, ready: Promise }; the id is a duplex stream.
    o.set(
        "connect",
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let a = Args(args.0.iter().map(Data::from_js).collect());
                let target = target(&a).map_err(|e| Exception::throw_type(&ctx, &e))?;
                let mailbox = Mailbox::new(16);
                let (tx, rx) = channel();
                let slot = Arc::new(Mutex::new(Slot::default()));
                let on_close = {
                    let slot = slot.clone();
                    move || {
                        let mut slot = slot.lock().unwrap();
                        slot.closed = true;
                        if let Some(c) = slot.conn.take() {
                            c.shutdown(Shutdown::Both);
                        }
                    }
                };
                let id =
                    s.add(Entry { read: Some(mailbox.clone()), write: Some(tx), on_close: Some(Box::new(on_close)) });
                let (promise, ready) = h.promise(&ctx)?;
                if let Err(e) = spawn_thread("tcp", move || connect(target, slot, rx, mailbox, ready)) {
                    s.close(id);
                    return Err(Exception::throw_message(&ctx, &e));
                }
                let out = Object::new(ctx.clone())?;
                out.set("id", id)?;
                out.set("ready", promise)?;
                Ok(out.into_value())
            }),
        )?,
    )?;
    Ok(o)
}
