mod conn;
mod wire;

use std::collections::HashMap;
use std::io::ErrorKind;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};

use rune_effect_js::rquickjs::{self, Ctx, Exception, Function, Object};
use rune_effect_js::{AsyncHandle, Completer, Data, host_fn};

use self::conn::{Reply, ReplyBody};
use self::wire::Head;
use crate::mailbox::Mailbox;
use crate::net::Conn;
use crate::streams::{Entry, Streams};
use crate::{Args, Table, bad_argument, io_error, pairs_data, promise_fn, spawn_thread, sync_fn};

/// Shutdown, as an explicit machine: `Open` serves; `Draining` accepts nothing new and closes
/// each connection once it is idle; `Closed` once the listener and every connection are gone.
enum Phase {
    Open,
    Draining(Vec<Completer>),
    Closed,
}

struct Slot {
    conn: Conn,
    idle: bool,
}

struct State {
    phase: Phase,
    accepting: bool,
    conns: HashMap<u64, Slot>,
    next_conn: u64,
    replies: HashMap<u64, Sender<Reply>>,
    bodies: HashMap<u64, Arc<Mailbox>>,
}

enum Bound {
    Tcp(SocketAddr),
    #[cfg(unix)]
    Unix(String),
}

pub(crate) struct Server {
    events: Arc<Mailbox>,
    next_request: AtomicU64,
    state: Mutex<State>,
    bound: Mutex<Option<Bound>>,
}

impl Server {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            events: Mailbox::new(256),
            next_request: AtomicU64::new(0),
            state: Mutex::new(State {
                phase: Phase::Open,
                accepting: true,
                conns: HashMap::new(),
                next_conn: 0,
                replies: HashMap::new(),
                bodies: HashMap::new(),
            }),
            bound: Mutex::new(None),
        })
    }

    fn draining(&self) -> bool {
        !matches!(self.state.lock().unwrap().phase, Phase::Open)
    }

    fn add(&self, conn: &Conn) -> Option<u64> {
        let keep = conn.try_clone().ok()?;
        let mut state = self.state.lock().unwrap();
        if !matches!(state.phase, Phase::Open) {
            return None;
        }
        state.next_conn += 1;
        let id = state.next_conn;
        state.conns.insert(id, Slot { conn: keep, idle: true });
        Some(id)
    }

    /// Marks a connection idle (waiting for a head) or busy. False: an idle connection of a
    /// draining server, which closes instead of waiting.
    fn idle(&self, id: u64, idle: bool) -> bool {
        let mut state = self.state.lock().unwrap();
        let draining = !matches!(state.phase, Phase::Open);
        if let Some(slot) = state.conns.get_mut(&id) {
            slot.idle = idle;
        }
        !(idle && draining)
    }

    fn remove(&self, id: u64) {
        self.state.lock().unwrap().conns.remove(&id);
        self.settle();
    }

    fn accept_ended(&self) {
        self.state.lock().unwrap().accepting = false;
        self.settle();
    }

    /// Reaches `Closed` once a draining server has nothing left.
    fn settle(&self) {
        let mut state = self.state.lock().unwrap();
        let finished = matches!(state.phase, Phase::Draining(_)) && !state.accepting && state.conns.is_empty();
        if !finished {
            return;
        }
        let Phase::Draining(waiters) = std::mem::replace(&mut state.phase, Phase::Closed) else { return };
        drop(state);
        self.events.end();
        let bound = self.bound.lock().unwrap().take();
        #[cfg(unix)]
        if let Some(Bound::Unix(path)) = bound {
            let _ = std::fs::remove_file(path);
        }
        #[cfg(not(unix))]
        drop(bound);
        for w in waiters {
            w.resolve(Data::Nil);
        }
    }

    /// Hands a request to the handler. `None` once the handler side is gone.
    fn publish(
        &self,
        head: &Head,
        peer: Option<&str>,
        has_body: bool,
    ) -> Option<(u64, Receiver<Reply>, Option<Arc<Mailbox>>)> {
        let id = self.next_request.fetch_add(1, Ordering::Relaxed) + 1;
        let (tx, rx) = channel();
        let body = has_body.then(|| Mailbox::new(4));
        {
            let mut state = self.state.lock().unwrap();
            state.replies.insert(id, tx);
            if let Some(b) = &body {
                state.bodies.insert(id, b.clone());
            }
        }
        let event = Data::map([
            ("id", Data::Num(id as f64)),
            ("method", Data::Str(head.method.as_str().into())),
            ("url", Data::Str(head.target.as_str().into())),
            ("version", Data::Str(format!("1.{}", head.minor).into())),
            ("headers", pairs_data(head.headers.iter().cloned())),
            ("remote", peer.map_or(Data::Nil, |p| Data::Str(p.into()))),
            ("body", Data::Bool(has_body)),
        ]);
        if self.events.push(Ok(event)) {
            Some((id, rx, body))
        } else {
            self.finish(id);
            None
        }
    }

    /// Forgets a request whose response went out (or never will).
    fn finish(&self, id: u64) {
        let mut state = self.state.lock().unwrap();
        state.replies.remove(&id);
        let body = state.bodies.remove(&id);
        drop(state);
        if let Some(b) = body {
            b.close();
        }
    }

    fn wake_accept(&self) {
        let bound = self.bound.lock().unwrap();
        match bound.as_ref() {
            Some(Bound::Tcp(addr)) => {
                let ip = match addr.ip() {
                    IpAddr::V4(ip) if ip.is_unspecified() => IpAddr::V4(Ipv4Addr::LOCALHOST),
                    IpAddr::V6(ip) if ip.is_unspecified() => IpAddr::V6(Ipv6Addr::LOCALHOST),
                    ip => ip,
                };
                let _ =
                    TcpStream::connect_timeout(&SocketAddr::new(ip, addr.port()), std::time::Duration::from_secs(1));
            }
            #[cfg(unix)]
            Some(Bound::Unix(path)) => {
                let _ = std::os::unix::net::UnixStream::connect(path);
            }
            None => {}
        }
    }

    /// Graceful close: stops accepting, closes idle connections and lets busy ones finish.
    fn close(self: &Arc<Self>, done: Option<Completer>) {
        let mut state = self.state.lock().unwrap();
        match &mut state.phase {
            Phase::Closed => {
                drop(state);
                if let Some(d) = done {
                    d.resolve(Data::Nil);
                }
                return;
            }
            Phase::Draining(waiters) => {
                waiters.extend(done);
                return;
            }
            Phase::Open => state.phase = Phase::Draining(done.into_iter().collect()),
        }
        for slot in state.conns.values().filter(|s| s.idle) {
            slot.conn.shutdown(Shutdown::Both);
        }
        drop(state);
        let server = Arc::clone(self);
        let _ = spawn_thread("http-wake", move || server.wake_accept());
        self.settle();
    }

    /// Closes every connection now, abandoning requests in flight.
    fn destroy(self: &Arc<Self>) {
        self.close(None);
        let mut state = self.state.lock().unwrap();
        for slot in state.conns.values() {
            slot.conn.shutdown(Shutdown::Both);
        }
        state.replies.clear();
        let bodies: Vec<_> = state.bodies.drain().map(|(_, b)| b).collect();
        drop(state);
        for b in bodies {
            b.close();
        }
    }
}

enum Target {
    Tcp(Option<String>, u16),
    #[cfg(unix)]
    Unix(String),
}

fn target(options: &Data) -> Result<Target, String> {
    if let Some(path) = options.get("path").and_then(Data::as_str) {
        #[cfg(unix)]
        return Ok(Target::Unix(path.to_owned()));
        #[cfg(not(unix))]
        return Err(format!("unix sockets are not supported on this platform: {path}"));
    }
    let host = options.get("host").and_then(Data::as_str).map(str::to_owned);
    match options.get("port") {
        None | Some(Data::Nil) => Ok(Target::Tcp(host, 0)),
        Some(Data::Num(p)) if p.fract() == 0.0 && (0.0..=65535.0).contains(p) => Ok(Target::Tcp(host, *p as u16)),
        _ => Err("port must be an integer between 0 and 65535".into()),
    }
}

enum Listener {
    Tcp(TcpListener),
    #[cfg(unix)]
    Unix(std::os::unix::net::UnixListener),
}

impl Listener {
    fn bind(target: &Target) -> std::io::Result<(Self, Bound, Data)> {
        match target {
            Target::Tcp(host, port) => {
                // Without a host, all interfaces, IPv6 (dual-stack where the OS allows) first, as Node.
                let l = match host {
                    Some(h) => TcpListener::bind((h.as_str(), *port))?,
                    None => TcpListener::bind((Ipv6Addr::UNSPECIFIED, *port))
                        .or_else(|_| TcpListener::bind((Ipv4Addr::UNSPECIFIED, *port)))?,
                };
                let addr = l.local_addr()?;
                let info = Data::map([
                    ("address", Data::Str(addr.ip().to_string().into())),
                    ("port", Data::Num(f64::from(addr.port()))),
                ]);
                Ok((Self::Tcp(l), Bound::Tcp(addr), info))
            }
            #[cfg(unix)]
            Target::Unix(path) => {
                let l = std::os::unix::net::UnixListener::bind(path)?;
                Ok((Self::Unix(l), Bound::Unix(path.clone()), Data::map([("path", Data::Str(path.as_str().into()))])))
            }
        }
    }

    fn accept(&self) -> std::io::Result<Conn> {
        match self {
            Self::Tcp(l) => {
                let (s, _) = l.accept()?;
                s.set_nodelay(true)?;
                Ok(Conn::Tcp(s))
            }
            #[cfg(unix)]
            Self::Unix(l) => Ok(Conn::Unix(l.accept()?.0)),
        }
    }
}

fn accept_loop(server: Arc<Server>, target: Target, ready: Completer) {
    let listener = match Listener::bind(&target) {
        Ok((listener, bound, info)) => {
            *server.bound.lock().unwrap() = Some(bound);
            ready.resolve(info);
            listener
        }
        Err(e) => {
            ready.reject(io_error(&e));
            server.close(None);
            server.accept_ended();
            return;
        }
    };
    while !server.draining() {
        let conn = match listener.accept() {
            Ok(c) => c,
            Err(e)
                if matches!(
                    e.kind(),
                    ErrorKind::ConnectionAborted | ErrorKind::ConnectionReset | ErrorKind::Interrupted
                ) =>
            {
                continue;
            }
            // Out of descriptors, most likely: wait, then accept again.
            Err(_) => {
                std::thread::sleep(std::time::Duration::from_millis(10));
                continue;
            }
        };
        let Some(id) = server.add(&conn) else {
            conn.shutdown(Shutdown::Both);
            continue;
        };
        let s = server.clone();
        if spawn_thread("http-conn", move || conn::serve(&s, id, conn)).is_err() {
            server.remove(id);
        }
    }
    drop(listener);
    server.accept_ended();
}

/// `respond`'s arguments after the server and request.
struct Answer {
    status: u16,
    text: Option<String>,
    headers: Vec<(String, String)>,
    bytes: Option<Arc<[u8]>>,
    streaming: bool,
}

fn answer(a: &Args) -> Result<Answer, String> {
    let status = u16::try_from(a.uint(2, "status")?).map_err(|_| bad_argument("status out of range"))?;
    let streaming = a.flag(6);
    let bytes = match (streaming, a.get(5)) {
        (true, _) | (false, Data::Nil) => None,
        (false, _) => Some(a.bytes(5, "body")?),
    };
    Ok(Answer { status, text: a.opt_str(3), headers: a.pairs(4, "headers")?, bytes, streaming })
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let servers: Rc<Table<Arc<Server>>> = Rc::default();

    let (h, s) = (handle.clone(), servers.clone());
    // listen({ host?, port? } | { path }) -> { id, ready: Promise<{ address, port } | { path }> }
    o.set(
        "listen",
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let a = Args(args.0.iter().map(Data::from_js).collect());
                let target = target(a.get(0)).map_err(|e| Exception::throw_type(&ctx, &e))?;
                let server = Server::new();
                let id = s.insert(server.clone());
                let (promise, ready) = h.promise(&ctx)?;
                if let Err(e) = spawn_thread("http-accept", move || accept_loop(server, target, ready)) {
                    s.remove(id);
                    return Err(Exception::throw_message(&ctx, &e));
                }
                let out = Object::new(ctx.clone())?;
                out.set("id", id)?;
                out.set("ready", promise)?;
                Ok(out.into_value())
            }),
        )?,
    )?;

    let s = servers.clone();
    // next(id) -> Promise<{ id, method, url, version, headers, remote?, body } | undefined>
    o.set(
        "next",
        promise_fn(ctx, handle, move |a| {
            let events = s.with(a.id(0)?, |s| s.events.clone())?;
            Ok(move |done: Completer| events.pull(done))
        })?,
    )?;

    let s = servers.clone();
    // read(id, request) -> Promise<Uint8Array | undefined>
    o.set(
        "read",
        promise_fn(ctx, handle, move |a| {
            let server = s.with(a.id(0)?, |s| s.clone())?;
            let body = server.state.lock().unwrap().bodies.get(&a.uint(1, "request")?).cloned();
            Ok(move |done: Completer| match body {
                Some(b) => b.pull(done),
                None => done.resolve(Data::Nil),
            })
        })?,
    )?;

    let (h, s, st) = (handle.clone(), servers.clone(), streams.clone());
    // respond(id, request, status, statusText, headers, body, streaming) -> { stream?, done: Promise }
    o.set(
        "respond",
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let a = Args(args.0.iter().map(Data::from_js).collect());
                let parse = || -> Result<_, String> {
                    let server = s.with(a.id(0)?, |s| s.clone())?;
                    Ok((server, a.uint(1, "request")?, answer(&a)?))
                };
                let (server, request, Answer { status, text, headers, bytes, streaming }) =
                    parse().map_err(|e| Exception::throw_type(&ctx, &e))?;
                let reply_to = server.state.lock().unwrap().replies.remove(&request);
                let Some(reply_to) = reply_to else {
                    return Err(Exception::throw_message(
                        &ctx,
                        "BadResource: the request was already answered or closed",
                    ));
                };
                let out = Object::new(ctx.clone())?;
                let body = if streaming {
                    let (tx, rx) = channel();
                    out.set("stream", st.add(Entry::writer(tx)))?;
                    ReplyBody::Stream(rx)
                } else {
                    ReplyBody::Bytes(bytes.unwrap_or_else(|| Arc::from(&[][..])))
                };
                let (promise, done) = h.promise(&ctx)?;
                if let Err(e) = reply_to.send(Reply { status, text, headers, body, done }) {
                    e.0.done.reject("BadResource: the connection closed");
                }
                out.set("done", promise)?;
                Ok(out.into_value())
            }),
        )?,
    )?;

    let s = servers.clone();
    // discard(id, request): the handler is done with the request body.
    o.set(
        "discard",
        sync_fn(ctx, move |a| {
            let server = s.with(a.id(0)?, |s| s.clone())?;
            let body = server.state.lock().unwrap().bodies.remove(&a.uint(1, "request")?);
            if let Some(b) = body {
                b.close();
            }
            Ok(Data::Nil)
        })?,
    )?;

    let s = servers.clone();
    o.set(
        "close",
        promise_fn(ctx, handle, move |a| {
            let server = s.with(a.id(0)?, |s| s.clone())?;
            Ok(move |done: Completer| server.close(Some(done)))
        })?,
    )?;

    let s = servers.clone();
    o.set(
        "destroy",
        sync_fn(ctx, move |a| {
            let _ = s.with(a.id(0)?, |s| s.destroy());
            Ok(Data::Nil)
        })?,
    )?;

    o.set(
        "drop",
        sync_fn(ctx, move |a| {
            if let Some(server) = servers.remove(a.id(0)?) {
                server.destroy();
            }
            Ok(Data::Nil)
        })?,
    )?;
    Ok(o)
}

#[cfg(test)]
mod tests;
