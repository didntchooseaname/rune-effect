use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant, UNIX_EPOCH};

use rune_effect_js::{ClockMode, Engine, EngineOptions};

use super::wire::{Body, Framing, Reader, Reject, framing, http_date, parse_head, valid_header};

fn head(text: &str) -> super::wire::Head {
    parse_head(text.as_bytes()).unwrap().unwrap().0
}

#[test]
fn heads_parse_with_lowercased_names_and_framing() {
    assert!(parse_head(b"GET / HTTP/1.1\r\nHost: x\r\n").unwrap().is_none(), "partial");
    let h = head("POST /a?b=1 HTTP/1.1\r\nHost: x\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello");
    assert_eq!((h.method.as_str(), h.target.as_str(), h.minor), ("POST", "/a?b=1", 1));
    assert_eq!(h.values("host").collect::<Vec<_>>(), ["x"]);
    assert_eq!(framing(&h), Ok(Framing::Length(5)));
    assert!(!h.keep_alive());
    assert!(head("GET / HTTP/1.0\r\nConnection: keep-alive\r\n\r\n").keep_alive());
    assert!(!head("GET / HTTP/1.0\r\n\r\n").keep_alive());
    assert_eq!(framing(&head("POST / HTTP/1.1\r\nTransfer-Encoding: gzip, chunked\r\n\r\n")), Ok(Framing::Chunked));
    let smuggled = head("POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\nContent-Length: 3\r\n\r\n");
    assert_eq!(framing(&smuggled), Err(Reject(400)));
    assert_eq!(framing(&head("POST / HTTP/1.1\r\nContent-Length: 3\r\nContent-Length: 4\r\n\r\n")), Err(Reject(400)));
    assert_eq!(framing(&head("POST / HTTP/1.1\r\nContent-Length: +3\r\n\r\n")), Err(Reject(400)));
    assert_eq!(parse_head(b"GET / HTTP/1.1\r\nBad Header\r\n\r\n").err(), Some(Reject(400)));
    let huge = format!("GET / HTTP/1.1\r\nx: {}", "a".repeat(super::wire::MAX_HEAD));
    assert_eq!(parse_head(huge.as_bytes()).err(), Some(Reject(431)));
}

#[test]
fn chunked_bodies_decode_across_reads() {
    let wire = b"5;ext=1\r\nhello\r\n6\r\n world\r\n0\r\nx-trailer: 1\r\n\r\nNEXT";
    let mut reader = Reader::new(&wire[..]);
    let mut body = Body::new(Framing::Chunked);
    let mut out = Vec::new();
    while let Some(piece) = body.next(&mut reader, 4).unwrap() {
        out.extend(piece);
    }
    assert_eq!(out, b"hello world");
    assert_eq!(reader.buffered(), b"NEXT", "the next request's bytes stay buffered");
    let mut bad = Reader::new(&b"zz\r\n"[..]);
    assert!(Body::new(Framing::Chunked).next(&mut bad, 64).is_err());
    let mut short = Reader::new(&b"ab"[..]);
    let mut fixed = Body::new(Framing::Length(4));
    assert_eq!(fixed.next(&mut short, 64).unwrap().unwrap(), b"ab");
    assert!(fixed.next(&mut short, 64).is_err(), "a body that ends early fails");
}

#[test]
fn dates_and_headers_format_for_the_wire() {
    assert_eq!(http_date(UNIX_EPOCH + Duration::from_secs(784_111_777)), "Sun, 06 Nov 1994 08:49:37 GMT");
    assert_eq!(http_date(UNIX_EPOCH + Duration::from_secs(951_782_400)), "Tue, 29 Feb 2000 00:00:00 GMT");
    assert!(valid_header("x-ok", "a b"));
    assert!(!valid_header("bad name", "v"));
    assert!(!valid_header("x", "a\r\nb: c"));
}

/// Answers each request from JS: `/echo` streams the body back, `/text` answers in one piece.
const SERVE: &str = r#"
const s = __rune_platform.server
const { id, ready } = s.listen({ host: "127.0.0.1", port: 0 })
globalThis.port = 0
globalThis.closed = false
ready.then((a) => { globalThis.port = a.port })
const answer = async (req) => {
  if (req.url === "/echo") {
    const { stream, done } = s.respond(id, req.id, 200, undefined, [["x-method", req.method]], undefined, true)
    for (;;) {
      const chunk = await s.read(id, req.id)
      if (chunk === undefined) break
      await __rune_platform.stream.write(stream, chunk)
    }
    __rune_platform.stream.end(stream)
    s.discard(id, req.id)
    await done
  } else if (req.url === "/close") {
    const { done } = s.respond(id, req.id, 200, undefined, [], new TextEncoder().encode("bye"), false)
    s.discard(id, req.id)
    await done
    s.close(id).then(() => { globalThis.closed = true })
  } else {
    const { done } = s.respond(id, req.id, 201, "Made", [["content-type", "text/plain"]], new TextEncoder().encode(`${req.method} ${req.url} ${req.remote}`), false)
    s.discard(id, req.id)
    await done
  }
}
;(async () => {
  for (;;) {
    const req = await s.next(id)
    if (req === undefined) break
    answer(req)
  }
})()
"#;

fn pump(e: &Engine, until: impl Fn(&Engine) -> bool) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !until(e) {
        assert!(Instant::now() < deadline, "timed out");
        e.run_due().unwrap();
        e.wait_async(Duration::from_millis(10));
    }
}

/// Reads one response from `s` by its framing.
fn response(s: &mut TcpStream) -> String {
    let mut got = Vec::new();
    let mut buf = [0u8; 4096];
    loop {
        let n = s.read(&mut buf).unwrap();
        got.extend_from_slice(&buf[..n]);
        let text = String::from_utf8_lossy(&got).to_string();
        if let Some(end) = text.find("\r\n\r\n") {
            let (head, body) = text.split_at(end + 4);
            if let Some(len) = head.lines().find_map(|l| l.strip_prefix("content-length: ")) {
                if body.len() >= len.trim().parse().unwrap() {
                    return text;
                }
            } else if body.ends_with("0\r\n\r\n") || n == 0 {
                return text;
            }
        }
        if n == 0 {
            return text;
        }
    }
}

#[test]
fn requests_reach_js_and_answers_go_back_over_keep_alive() {
    let e = Engine::new(EngineOptions { clock: ClockMode::Wall, ..Default::default() }).unwrap();
    let handle = e.async_handle();
    e.with(|ctx| crate::install(&ctx, &handle)).unwrap();
    e.eval_script(SERVE).unwrap();
    let port = |e: &Engine| e.enter(|ctx| ctx.eval::<u16, _>("globalThis.port")).unwrap();
    pump(&e, |e| port(e) != 0);
    let mut client = TcpStream::connect(("127.0.0.1", port(&e))).unwrap();
    client.set_read_timeout(Some(Duration::from_secs(10))).unwrap();

    let thread = std::thread::spawn(move || {
        client.write_all(b"GET /text?q=1 HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let first = response(&mut client);
        client
            .write_all(
                b"POST /echo HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n",
            )
            .unwrap();
        let second = response(&mut client);
        client.write_all(b"HEAD /text HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut head = [0u8; 512];
        let n = client.read(&mut head).unwrap();
        let third = String::from_utf8_lossy(&head[..n]).to_string();
        client.write_all(b"GET /close HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let fourth = response(&mut client);
        let mut rest = Vec::new();
        let _ = client.read_to_end(&mut rest);
        (first, second, third, fourth, rest.len())
    });
    pump(&e, |_| thread.is_finished());
    let (first, second, third, fourth, rest) = thread.join().unwrap();
    assert!(first.starts_with("HTTP/1.1 201 Made\r\n"), "{first}");
    assert!(first.contains("content-length: 23\r\n") && first.contains("\r\ndate: "), "{first}");
    assert!(first.ends_with("GET /text?q=1 127.0.0.1"), "{first}");
    assert!(second.starts_with("HTTP/1.1 200 OK\r\n") && second.contains("transfer-encoding: chunked"), "{second}");
    assert!(second.contains("x-method: POST") && second.ends_with("3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n"), "{second}");
    assert!(third.contains("content-length: 20") && third.ends_with("\r\n\r\n"), "HEAD has no body: {third}");
    assert!(fourth.ends_with("bye"), "{fourth}");
    assert_eq!(rest, 0, "the connection closes with the server");
    pump(&e, |e| e.enter(|ctx| ctx.eval::<bool, _>("globalThis.closed")).unwrap());
    assert!(TcpStream::connect(("127.0.0.1", port(&e))).is_err(), "the listener is gone");
}

#[test]
fn malformed_requests_are_answered_by_the_server() {
    let e = Engine::new(EngineOptions { clock: ClockMode::Wall, ..Default::default() }).unwrap();
    let handle = e.async_handle();
    e.with(|ctx| crate::install(&ctx, &handle)).unwrap();
    e.eval_script(SERVE).unwrap();
    pump(&e, |e| e.enter(|ctx| ctx.eval::<u16, _>("globalThis.port")).unwrap() != 0);
    let port: u16 = e.enter(|ctx| ctx.eval("globalThis.port")).unwrap();
    let thread = std::thread::spawn(move || {
        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        c.write_all(b"POST / HTTP/1.1\r\nContent-Length: 1\r\nContent-Length: 2\r\n\r\n").unwrap();
        let mut out = String::new();
        c.read_to_string(&mut out).unwrap();
        out
    });
    pump(&e, |_| thread.is_finished());
    let out = thread.join().unwrap();
    assert!(out.starts_with("HTTP/1.1 400 Bad Request\r\n") && out.contains("connection: close"), "{out}");
}
