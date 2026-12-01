use std::io::{self, ErrorKind, Read};
use std::rc::Rc;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};

use rune_effect_js::rquickjs::{self, Ctx, Exception, Function, Object};
use rune_effect_js::{AsyncHandle, Completer, Data, host_fn};
use ureq::http::{self, HeaderMap};
use ureq::{Agent, SendBody};

use crate::mailbox::Mailbox;
use crate::streams::{CHUNK, Entry, Streams, WriteCmd};
use crate::{Args, io_error, pairs_data, spawn_thread};

enum Upload {
    Empty,
    Bytes(Arc<[u8]>),
    Stream(Receiver<WriteCmd>),
}

/// The request body as a reader over chunks written from JS. A chunk's write resolves once
/// the transport takes it, so one chunk is in flight at a time.
struct ChannelReader {
    rx: Receiver<WriteCmd>,
    chunk: Arc<[u8]>,
    pos: usize,
    done: bool,
}

impl Read for ChannelReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        while self.pos == self.chunk.len() {
            if self.done {
                return Ok(0);
            }
            match self.rx.recv() {
                Ok(WriteCmd::Data(bytes, ack)) => {
                    self.chunk = bytes;
                    self.pos = 0;
                    ack.resolve(Data::Nil);
                }
                Ok(WriteCmd::End) => self.done = true,
                Err(_) => return Err(io::Error::new(ErrorKind::ConnectionAborted, "the request body was abandoned")),
            }
        }
        let n = buf.len().min(self.chunk.len() - self.pos);
        buf[..n].copy_from_slice(&self.chunk[self.pos..self.pos + n]);
        self.pos += n;
        Ok(n)
    }
}

pub(crate) fn header_pairs(headers: &HeaderMap) -> Data {
    pairs_data(headers.iter().map(|(k, v)| (k.as_str().to_owned(), String::from_utf8_lossy(v.as_bytes()).into_owned())))
}

pub(crate) fn build_request(
    method: &str,
    url: &str,
    headers: &[(String, String)],
) -> Result<http::Request<()>, String> {
    let mut b = http::Request::builder().method(method).uri(url);
    for (k, v) in headers {
        b = b.header(k, v);
    }
    b.body(()).map_err(|e| format!("invalid request: {e}"))
}

fn exchange(agent: &Agent, req: http::Request<()>, upload: Upload) -> Result<http::Response<ureq::Body>, ureq::Error> {
    match upload {
        Upload::Empty => agent.run(req),
        Upload::Bytes(bytes) => agent.run(req.map(|()| &bytes[..])),
        Upload::Stream(rx) => {
            let reader = ChannelReader { rx, chunk: Arc::from(&[][..]), pos: 0, done: false };
            agent.run(req.map(|()| SendBody::from_owned_reader(reader)))
        }
    }
}

fn run(agent: Agent, req: http::Request<()>, upload: Upload, head: Completer, body: Arc<Mailbox>) {
    let response = match exchange(&agent, req, upload) {
        Ok(r) => r,
        Err(e) => {
            head.reject(format!("{e}"));
            body.end();
            return;
        }
    };
    let (parts, response_body) = response.into_parts();
    head.resolve(Data::map([
        ("status", Data::Num(f64::from(parts.status.as_u16()))),
        ("headers", header_pairs(&parts.headers)),
    ]));
    let mut reader = response_body.into_reader();
    let mut buf = vec![0u8; CHUNK];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if !body.push(Ok(Data::Bytes(Arc::from(&buf[..n])))) {
                    return;
                }
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => {
                body.push(Err(io_error(&e)));
                break;
            }
        }
    }
    body.end();
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let agent: Agent = Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .allow_non_standard_methods(true)
        .build()
        .into();
    let o = Object::new(ctx.clone())?;
    let (handle, streams) = (handle.clone(), streams.clone());
    // request(method, url, headers, body, streaming) -> { id, head: Promise<{ status, headers }> }
    o.set(
        "request",
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let args = Args(args.0.iter().map(Data::from_js).collect());
                let parse = || -> Result<_, String> {
                    let req = build_request(&args.str(0, "method")?, &args.str(1, "url")?, &args.pairs(2, "headers")?)?;
                    let upload = match (args.get(3), args.flag(4)) {
                        (_, true) => None,
                        (Data::Nil, false) => Some(Upload::Empty),
                        _ => Some(Upload::Bytes(args.bytes(3, "body")?)),
                    };
                    Ok((req, upload))
                };
                let (req, upload) = parse().map_err(|e| Exception::throw_type(&ctx, &e))?;
                let mailbox = Mailbox::new(16);
                let mut entry = Entry::reader(mailbox.clone());
                let upload = upload.unwrap_or_else(|| {
                    let (tx, rx) = channel();
                    entry.write = Some(tx);
                    Upload::Stream(rx)
                });
                let id = streams.add(entry);
                let (promise, head) = handle.promise(&ctx)?;
                let agent = agent.clone();
                if let Err(e) = spawn_thread("http", move || run(agent, req, upload, head, mailbox)) {
                    streams.close(id);
                    return Err(Exception::throw_message(&ctx, &e));
                }
                let out = Object::new(ctx.clone())?;
                out.set("id", id)?;
                out.set("head", promise)?;
                Ok(out.into_value())
            }),
        )?,
    )?;
    Ok(o)
}

#[cfg(test)]
#[path = "http_tests.rs"]
mod tests;
