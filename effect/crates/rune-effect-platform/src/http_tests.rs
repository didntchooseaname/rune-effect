use std::sync::mpsc::channel;
use std::thread;

use super::*;

#[test]
fn requests_validate_method_and_url() {
    let req =
        build_request("PATCH", "https://example.com/a?b=c", &[("x-a".into(), "1".into()), ("x-a".into(), "2".into())])
            .unwrap();
    assert_eq!(req.method(), "PATCH");
    assert_eq!(req.uri().path(), "/a");
    assert_eq!(req.headers().get_all("x-a").iter().count(), 2);
    assert!(build_request("GET", "http://exa mple.com/", &[]).is_err());
    assert!(build_request("BAD METHOD", "http://example.com/", &[]).is_err());
    assert!(build_request("GET", "http://example.com/", &[("bad name".into(), "x".into())]).is_err());
}

#[test]
fn response_headers_keep_duplicates() {
    let mut headers = HeaderMap::new();
    headers.append("set-cookie", "a=1".parse().unwrap());
    headers.append("set-cookie", "b=2".parse().unwrap());
    assert_eq!(
        header_pairs(&headers),
        pairs_data([("set-cookie".to_owned(), "a=1".to_owned()), ("set-cookie".to_owned(), "b=2".to_owned())])
    );
}

#[test]
fn request_bodies_read_written_chunks_in_order() {
    let (tx, rx) = channel();
    let reader = thread::spawn(move || {
        let mut body = ChannelReader { rx, chunk: Arc::from(&[][..]), pos: 0, done: false };
        let mut out = Vec::new();
        body.read_to_end(&mut out).map(|_| out)
    });
    let e = rune_effect_js::Engine::new(rune_effect_js::EngineOptions::default()).unwrap();
    let handle = e.async_handle();
    e.enter(|ctx| {
        for part in ["ab", "cd"] {
            let (_, done) = handle.promise(ctx)?;
            tx.send(WriteCmd::Data(Arc::from(part.as_bytes()), done)).unwrap();
        }
        Ok(())
    })
    .unwrap();
    tx.send(WriteCmd::End).unwrap();
    assert_eq!(reader.join().unwrap().unwrap(), b"abcd");
}

#[test]
fn an_abandoned_request_body_is_an_error() {
    let (tx, rx) = channel::<WriteCmd>();
    drop(tx);
    let mut body = ChannelReader { rx, chunk: Arc::from(&[][..]), pos: 0, done: false };
    assert_eq!(body.read(&mut [0u8; 4]).unwrap_err().kind(), ErrorKind::ConnectionAborted);
}
