use std::io::{self, Write};
use std::net::Shutdown;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, SystemTime};

use rune_effect_js::{Completer, Data};

use super::Server;
use super::wire::{Body, Framing, Head, Reader, Reject, framing, http_date, reason, valid_header};
use crate::io_error;
use crate::net::Conn;
use crate::streams::{CHUNK, WriteCmd};

// Node's `headersTimeout` and `keepAliveTimeout`.
const HEAD_TIMEOUT: Duration = Duration::from_secs(60);
const KEEP_ALIVE: Duration = Duration::from_secs(5);
const BODY_TIMEOUT: Duration = Duration::from_secs(60);

pub(crate) enum ReplyBody {
    Bytes(Arc<[u8]>),
    Stream(Receiver<WriteCmd>),
}

/// The handler's answer, sent from the JS thread.
pub(crate) struct Reply {
    pub(crate) status: u16,
    pub(crate) text: Option<String>,
    pub(crate) headers: Vec<(String, String)>,
    pub(crate) body: ReplyBody,
    /// Settles once the response is written, or failed to be.
    pub(crate) done: Completer,
}

/// How the body went out: a length set by the handler, chunks, or until the connection closes.
enum Out {
    Length(u64),
    Chunked,
    UntilClose,
}

fn write_reject(w: &mut Conn, Reject(status): Reject) {
    let head = format!("HTTP/1.1 {status} {}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n", reason(status));
    let _ = w.write_all(head.as_bytes());
}

/// Serves requests on one connection until it closes, fails or the server drains it.
pub(crate) fn serve(server: &Server, id: u64, conn: Conn) {
    let mut writer = conn;
    let peer = writer.peer_ip();
    let Ok(read_half) = writer.try_clone() else { return };
    let mut reader = Reader::new(read_half);
    let mut first = true;
    loop {
        if !server.idle(id, true) {
            break;
        }
        let _ = writer.set_read_timeout(Some(if first { HEAD_TIMEOUT } else { KEEP_ALIVE }));
        let head = match reader.head() {
            Ok(Ok(Some(head))) => head,
            Ok(Err(reject)) => {
                write_reject(&mut writer, reject);
                break;
            }
            Ok(Ok(None)) | Err(_) => break,
        };
        server.idle(id, false);
        first = false;
        let framing = match framing(&head) {
            Ok(f) => f,
            Err(reject) => {
                write_reject(&mut writer, reject);
                break;
            }
        };
        let _ = writer.set_read_timeout(Some(BODY_TIMEOUT));
        if framing != Framing::Empty
            && head.expects_continue()
            && writer.write_all(b"HTTP/1.1 100 Continue\r\n\r\n").is_err()
        {
            break;
        }
        let Some((request, replies, body)) = server.publish(&head, peer.as_deref(), framing != Framing::Empty) else {
            write_reject(&mut writer, Reject(503));
            break;
        };
        let complete = read_body(&mut reader, framing, body.as_deref());
        let Ok(reply) = replies.recv() else { break };
        let keep_alive = complete && head.keep_alive() && !server.draining();
        let written = write_reply(&mut writer, &head, reply, keep_alive);
        server.finish(request);
        if !written || !keep_alive {
            break;
        }
    }
    writer.shutdown(Shutdown::Both);
    server.remove(id);
}

/// Feeds the body to the handler's reads. False when the connection can't carry another request.
fn read_body<R: io::Read>(reader: &mut Reader<R>, framing: Framing, mailbox: Option<&crate::mailbox::Mailbox>) -> bool {
    let mut body = Body::new(framing);
    let Some(mailbox) = mailbox else { return body.done() };
    loop {
        match body.next(reader, CHUNK) {
            Ok(Some(bytes)) => {
                if !mailbox.push(Ok(Data::Bytes(bytes.into()))) {
                    return false;
                }
            }
            Ok(None) => {
                mailbox.end();
                return true;
            }
            Err(e) => {
                mailbox.push(Err(io_error(&e)));
                mailbox.end();
                return false;
            }
        }
    }
}

fn head_bytes(
    head: &Head,
    status: u16,
    text: Option<&str>,
    headers: &[(String, String)],
    out: &Out,
    keep_alive: bool,
    bodiless: bool,
) -> String {
    let mut s = format!("HTTP/1.1 {status} {}\r\n", text.unwrap_or_else(|| reason(status)));
    for (k, v) in headers {
        s.push_str(k);
        s.push_str(": ");
        s.push_str(v);
        s.push_str("\r\n");
    }
    if !headers.iter().any(|(k, _)| k.eq_ignore_ascii_case("date")) {
        s.push_str(&format!("date: {}\r\n", http_date(SystemTime::now())));
    }
    if !bodiless {
        match out {
            Out::Length(n) => s.push_str(&format!("content-length: {n}\r\n")),
            Out::Chunked => s.push_str("transfer-encoding: chunked\r\n"),
            Out::UntilClose => {}
        }
    }
    if !keep_alive || matches!(out, Out::UntilClose) {
        s.push_str("connection: close\r\n");
    } else if head.minor == 0 {
        s.push_str("connection: keep-alive\r\n");
    }
    s.push_str("\r\n");
    s
}

/// Writes the handler's reply; false when the connection must close.
fn write_reply(w: &mut Conn, head: &Head, reply: Reply, keep_alive: bool) -> bool {
    let Reply { status, text, headers, body, done } = reply;
    if !(200..=599).contains(&status)
        || headers.iter().any(|(k, v)| !valid_header(k, v))
        || text.as_deref().is_some_and(|t| t.contains(['\r', '\n']))
    {
        drain(body);
        write_reject(w, Reject(500));
        done.reject("BadArgument: invalid response status or headers");
        return false;
    }
    let length = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, v)| v.trim().parse::<u64>().ok());
    let headers: Vec<(String, String)> = headers
        .into_iter()
        .filter(|(k, _)| {
            !["content-length", "transfer-encoding", "connection", "keep-alive"]
                .iter()
                .any(|h| k.eq_ignore_ascii_case(h))
        })
        .collect();
    let head_only = head.method.eq_ignore_ascii_case("HEAD");
    let bodiless = status == 204 || status == 304;
    let out = match (&body, length) {
        (ReplyBody::Bytes(b), _) if !head_only => Out::Length(b.len() as u64),
        (_, Some(n)) => Out::Length(n),
        (ReplyBody::Stream(_), None) if head.minor > 0 => Out::Chunked,
        (ReplyBody::Stream(_), None) => Out::UntilClose,
        (ReplyBody::Bytes(b), None) => Out::Length(b.len() as u64),
    };
    let text = head_bytes(head, status, text.as_deref(), &headers, &out, keep_alive, bodiless);
    let mut sent = w.write_all(text.as_bytes());
    let mut reusable = keep_alive && !matches!(out, Out::UntilClose);
    match body {
        ReplyBody::Bytes(bytes) => {
            if sent.is_ok() && !head_only && !bodiless {
                sent = w.write_all(&bytes);
            }
        }
        ReplyBody::Stream(rx) if head_only || bodiless || sent.is_err() => {
            reusable &= sent.is_ok() && drain(ReplyBody::Stream(rx));
        }
        ReplyBody::Stream(rx) => match stream(w, &rx, &out) {
            Ok(true) => {}
            Ok(false) => reusable = false,
            Err(e) => sent = Err(e),
        },
    }
    match sent {
        Ok(()) => {
            done.resolve(Data::Nil);
            reusable
        }
        Err(e) => {
            done.reject(io_error(&e));
            false
        }
    }
}

/// Acknowledges a body nobody can see (a HEAD request, a 204). False if it never ended.
fn drain(body: ReplyBody) -> bool {
    let ReplyBody::Stream(rx) = body else { return true };
    for cmd in rx.iter() {
        match cmd {
            WriteCmd::Data(_, ack) => ack.resolve(Data::Nil),
            WriteCmd::End => return true,
        }
    }
    false
}

/// Writes streamed chunks. `Ok(false)`: the body ended early or overran its length.
fn stream(w: &mut Conn, rx: &Receiver<WriteCmd>, out: &Out) -> io::Result<bool> {
    let mut written = 0u64;
    for cmd in rx.iter() {
        match cmd {
            WriteCmd::Data(bytes, ack) => {
                if bytes.is_empty() {
                    ack.resolve(Data::Nil);
                    continue;
                }
                written += bytes.len() as u64;
                let r = match out {
                    Out::Length(n) if written > *n => {
                        Err(io::Error::new(io::ErrorKind::InvalidData, "the body is longer than its content-length"))
                    }
                    Out::Chunked => write!(w, "{:x}\r\n", bytes.len())
                        .and_then(|()| w.write_all(&bytes))
                        .and_then(|()| w.write_all(b"\r\n")),
                    _ => w.write_all(&bytes),
                };
                match r {
                    Ok(()) => ack.resolve(Data::Nil),
                    Err(e) => {
                        ack.reject(io_error(&e));
                        return Err(e);
                    }
                }
            }
            WriteCmd::End => {
                return match out {
                    Out::Chunked => w.write_all(b"0\r\n\r\n").map(|()| true),
                    Out::Length(n) => Ok(written == *n),
                    Out::UntilClose => Ok(false),
                };
            }
        }
    }
    Err(io::Error::new(io::ErrorKind::ConnectionAborted, "the response body was abandoned"))
}
