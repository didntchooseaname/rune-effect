use std::io::{self, ErrorKind, Read, Write};
use std::net::TcpStream;
use std::rc::Rc;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use rune_effect_js::rquickjs::{self, Ctx, Object};
use rune_effect_js::{AsyncHandle, Completer, Data};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use tungstenite::client::IntoClientRequest;
use tungstenite::http::{self, HeaderName, HeaderValue};
use tungstenite::protocol::CloseFrame;
use tungstenite::{Message, WebSocket};

use crate::mailbox::Mailbox;
use crate::{Args, Table, bad_argument, promise_fn, spawn_thread, sync_fn};

const MIN_POLL: Duration = Duration::from_millis(1);
const MAX_POLL: Duration = Duration::from_millis(32);
// How long a closing socket waits for the peer's close frame.
const CLOSE_WAIT: Duration = Duration::from_secs(5);

pub(crate) fn tls_config() -> Result<Arc<ClientConfig>, String> {
    static CONFIG: OnceLock<Result<Arc<ClientConfig>, String>> = OnceLock::new();
    CONFIG
        .get_or_init(|| {
            let roots = RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
            let config = ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .with_safe_default_protocol_versions()
                .map_err(|e| e.to_string())?
                .with_root_certificates(roots)
                .with_no_client_auth();
            Ok(Arc::new(config))
        })
        .clone()
}

enum Stream {
    Plain(TcpStream),
    Tls(Box<StreamOwned<ClientConnection, TcpStream>>),
}

impl Stream {
    fn tcp(&self) -> &TcpStream {
        match self {
            Self::Plain(s) => s,
            Self::Tls(s) => &s.sock,
        }
    }
}

impl Read for Stream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Plain(s) => s.read(buf),
            Self::Tls(s) => s.read(buf),
        }
    }
}

impl Write for Stream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        match self {
            Self::Plain(s) => s.write(buf),
            Self::Tls(s) => s.write(buf),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Plain(s) => s.flush(),
            Self::Tls(s) => s.flush(),
        }
    }
}

enum Cmd {
    Send(Message),
    Close(u16, String),
}

pub(crate) fn request(
    url: &str,
    protocols: &[String],
    headers: &[(String, String)],
) -> Result<http::Request<()>, String> {
    let mut req = url.into_client_request().map_err(|e| format!("invalid WebSocket URL: {e}"))?;
    for (k, v) in headers {
        let name = HeaderName::from_bytes(k.as_bytes()).map_err(|e| format!("invalid header name {k:?}: {e}"))?;
        let value = HeaderValue::from_str(v).map_err(|e| format!("invalid header value for {k}: {e}"))?;
        req.headers_mut().append(name, value);
    }
    if !protocols.is_empty() {
        let value = HeaderValue::from_str(&protocols.join(", ")).map_err(|e| format!("invalid protocol: {e}"))?;
        req.headers_mut().insert("sec-websocket-protocol", value);
    }
    Ok(req)
}

fn open(req: http::Request<()>) -> Result<(WebSocket<Stream>, String), String> {
    let uri = req.uri().clone();
    let secure = match uri.scheme_str() {
        Some("wss") => true,
        Some("ws") => false,
        other => return Err(format!("unsupported WebSocket scheme {other:?}")),
    };
    let host = uri.host().ok_or("the URL has no host")?.trim_start_matches('[').trim_end_matches(']').to_owned();
    let port = uri.port_u16().unwrap_or(if secure { 443 } else { 80 });
    let tcp = TcpStream::connect((host.as_str(), port)).map_err(|e| e.to_string())?;
    tcp.set_nodelay(true).map_err(|e| e.to_string())?;
    let stream = if secure {
        let name = ServerName::try_from(host).map_err(|e| e.to_string())?;
        let conn = ClientConnection::new(tls_config()?, name).map_err(|e| e.to_string())?;
        Stream::Tls(Box::new(StreamOwned::new(conn, tcp)))
    } else {
        Stream::Plain(tcp)
    };
    let (ws, response) = tungstenite::client(req, stream).map_err(|e| e.to_string())?;
    let protocol = response
        .headers()
        .get("sec-websocket-protocol")
        .map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned())
        .unwrap_or_default();
    Ok((ws, protocol))
}

fn event(kind: &'static str, fields: impl IntoIterator<Item = (&'static str, Data)>) -> Result<Data, String> {
    let mut all = vec![("type", Data::str(kind))];
    all.extend(fields);
    Ok(Data::map(all))
}

fn closed(events: &Mailbox, code: u16, reason: &str, clean: bool) {
    let close = [("code", Data::Num(f64::from(code))), ("reason", Data::str(reason)), ("wasClean", Data::Bool(clean))];
    events.push(event("close", close));
    events.end();
}

/// One thread per socket: it alternates between sending queued messages and reading with a
/// short timeout, since a TLS stream cannot be read and written from two threads.
fn run(req: http::Request<()>, out: Receiver<Cmd>, events: Arc<Mailbox>) {
    let (mut ws, protocol) = match open(req) {
        Ok(v) => v,
        Err(message) => {
            events.push(event("error", [("message", Data::Str(message.into()))]));
            return closed(&events, 1006, "", false);
        }
    };
    if !events.push(event("open", [("protocol", Data::Str(protocol.into()))])) {
        return;
    }
    let mut poll = MIN_POLL;
    let mut received: Option<(u16, String)> = None;
    let mut closing: Option<Instant> = None;
    let _ = ws.get_ref().tcp().set_read_timeout(Some(poll));
    loop {
        let mut active = false;
        loop {
            match out.try_recv() {
                Ok(Cmd::Send(m)) => {
                    active = true;
                    match ws.send(m) {
                        Err(tungstenite::Error::Io(e))
                            if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                        Err(e) => {
                            events.push(event("error", [("message", Data::Str(e.to_string().into()))]));
                        }
                        Ok(()) => {}
                    }
                }
                Ok(Cmd::Close(code, reason)) => {
                    active = true;
                    closing.get_or_insert_with(Instant::now);
                    let _ = ws.close(Some(CloseFrame { code: code.into(), reason: reason.into() }));
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => {
                    let _ = ws.close(None);
                    let _ = ws.flush();
                    return;
                }
            }
        }
        let alive = match ws.read() {
            Ok(Message::Text(t)) => {
                active = true;
                events.push(event("message", [("data", Data::Str(t.as_str().into()))]))
            }
            Ok(Message::Binary(b)) => {
                active = true;
                events.push(event("message", [("data", Data::Bytes(b.as_ref().into()))]))
            }
            Ok(Message::Close(frame)) => {
                received = Some(frame.map_or((1005, String::new()), |f| (u16::from(f.code), f.reason.to_string())));
                true
            }
            Ok(_) => true,
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                let _ = ws.flush();
                true
            }
            Err(tungstenite::Error::ConnectionClosed | tungstenite::Error::AlreadyClosed) => {
                let (code, reason) = received.take().unwrap_or((1005, String::new()));
                return closed(&events, code, &reason, true);
            }
            Err(e) => {
                events.push(event("error", [("message", Data::Str(e.to_string().into()))]));
                return closed(&events, 1006, "", false);
            }
        };
        if !alive {
            return;
        }
        if closing.is_some_and(|t| t.elapsed() > CLOSE_WAIT) {
            return closed(&events, 1006, "", false);
        }
        let next = if active { MIN_POLL } else { (poll * 2).min(MAX_POLL) };
        if next != poll {
            poll = next;
            let _ = ws.get_ref().tcp().set_read_timeout(Some(poll));
        }
    }
}

struct Socket {
    out: Sender<Cmd>,
    events: Arc<Mailbox>,
}

pub(crate) fn install<'js>(ctx: &Ctx<'js>, handle: &AsyncHandle) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let sockets: Rc<Table<Socket>> = Rc::default();

    let s = sockets.clone();
    // connect(url, protocols, headers) -> id; events arrive through next(id).
    o.set(
        "connect",
        sync_fn(ctx, move |a: Args| {
            let req = request(&a.str(0, "url")?, &a.strings(1, "protocols")?, &a.pairs(2, "headers")?)
                .map_err(bad_argument)?;
            let (tx, rx) = channel();
            let events = Mailbox::new(usize::MAX);
            let id = s.insert(Socket { out: tx, events: events.clone() });
            if let Err(e) = spawn_thread("ws", move || run(req, rx, events)) {
                s.remove(id);
                return Err(e);
            }
            Ok(Data::Num(f64::from(id)))
        })?,
    )?;

    let s = sockets.clone();
    // next(id) -> Promise<{ type: "open" | "message" | "error" | "close", ... } | undefined>
    o.set(
        "next",
        promise_fn(ctx, handle, move |a| {
            let events = s.with(a.id(0)?, |w| w.events.clone())?;
            Ok(move |done: Completer| events.pull(done))
        })?,
    )?;

    let s = sockets.clone();
    o.set(
        "send",
        sync_fn(ctx, move |a| {
            let message = match a.get(1) {
                Data::Str(t) => Message::Text(t.to_string().into()),
                Data::Bytes(b) => Message::Binary(b.to_vec().into()),
                _ => return Err(bad_argument("data must be a string or a Uint8Array")),
            };
            let _ = s.with(a.id(0)?, |w| w.out.send(Cmd::Send(message)))?;
            Ok(Data::Nil)
        })?,
    )?;

    let s = sockets.clone();
    o.set(
        "close",
        sync_fn(ctx, move |a| {
            let code = a.opt_num(1).map_or(1000, |c| c as u16);
            let reason = a.opt_str(2).unwrap_or_default();
            let _ = s.with(a.id(0)?, |w| w.out.send(Cmd::Close(code, reason)))?;
            Ok(Data::Nil)
        })?,
    )?;

    o.set(
        "drop",
        sync_fn(ctx, move |a| {
            if let Some(w) = sockets.remove(a.id(0)?) {
                w.events.close();
            }
            Ok(Data::Nil)
        })?,
    )?;
    Ok(o)
}

#[cfg(test)]
#[path = "ws_tests.rs"]
mod tests;
