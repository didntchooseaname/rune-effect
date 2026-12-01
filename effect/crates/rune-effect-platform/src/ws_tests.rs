use super::*;

#[test]
fn requests_carry_headers_and_protocols() {
    let req =
        request("wss://example.com/chat", &["v1".into(), "v2".into()], &[("authorization".into(), "Bearer x".into())])
            .unwrap();
    assert_eq!(req.uri().host(), Some("example.com"));
    assert_eq!(req.headers()["sec-websocket-protocol"], "v1, v2");
    assert_eq!(req.headers()["authorization"], "Bearer x");
    assert!(req.headers().contains_key("sec-websocket-key"));
    let plain = request("ws://127.0.0.1:9/", &[], &[]).unwrap();
    assert!(!plain.headers().contains_key("sec-websocket-protocol"));
}

#[test]
fn invalid_requests_are_rejected() {
    assert!(request("not a url", &[], &[]).is_err());
    assert!(request("ws://example.com/", &[], &[("bad header".into(), "x".into())]).is_err());
    assert!(request("ws://example.com/", &["bad\nprotocol".into()], &[]).is_err());
}

#[test]
fn unsupported_schemes_fail_to_open() {
    let req = request("ws://127.0.0.1:1/", &[], &[]).unwrap();
    let mut https = req;
    *https.uri_mut() = "http://127.0.0.1:1/".parse().unwrap();
    let Err(e) = open(https) else { panic!("an http URL opened a WebSocket") };
    assert!(e.contains("unsupported WebSocket scheme"), "{e}");
}

#[test]
fn the_tls_configuration_builds() {
    assert!(tls_config().is_ok());
}
