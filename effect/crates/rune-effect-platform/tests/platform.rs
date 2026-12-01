#![cfg(unix)]

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rune_effect_js::{ClockMode, Engine, EngineOptions};

fn workspace() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap()
}

/// Bundles `entry` with bun, or reads the prebuilt bundle `env` names.
fn build(env: &str, entry: &str, out: &str) -> Option<String> {
    if let Ok(path) = std::env::var(env) {
        return Some(std::fs::read_to_string(path).expect(env));
    }
    let root = workspace();
    let out = root.join("target/js").join(out);
    let status = Command::new("bun").current_dir(&root).args(["tools/bundle/build.ts", entry]).arg(&out).status();
    match status {
        Ok(s) if s.success() => Some(std::fs::read_to_string(out).unwrap()),
        Ok(s) => panic!("bundling {entry} failed: {s}"),
        Err(e) => {
            eprintln!("skipping: bun not found ({e}); set {env} to a prebuilt bundle");
            None
        }
    }
}

/// The suite, with the worker entry it spawns registered.
fn bundle() -> Option<String> {
    let worker =
        build("RUNE_PLATFORM_WORKER_BUNDLE", "packages/platform-rune/test/engine/worker.ts", "platform-worker.js")?;
    rune_effect_platform::register_worker("platform-worker", worker, &[][..]);
    build("RUNE_PLATFORM_SUITE_BUNDLE", "packages/platform-rune/test/engine/suite.ts", "platform-suite.js")
}

struct Request {
    method: String,
    target: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

fn read_request(stream: &TcpStream) -> Option<Request> {
    let mut reader = BufReader::new(stream.try_clone().ok()?);
    let mut line = String::new();
    reader.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let (method, target) = (parts.next()?.to_owned(), parts.next()?.to_owned());
    let mut headers = Vec::new();
    loop {
        let mut h = String::new();
        reader.read_line(&mut h).ok()?;
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        let (k, v) = h.split_once(':')?;
        headers.push((k.trim().to_ascii_lowercase(), v.trim().to_owned()));
    }
    let header = |name: &str| headers.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone());
    let mut body = Vec::new();
    if let Some(len) = header("content-length") {
        body.resize(len.parse().ok()?, 0);
        reader.read_exact(&mut body).ok()?;
    } else if header("transfer-encoding").is_some_and(|v| v.contains("chunked")) {
        loop {
            let mut size = String::new();
            reader.read_line(&mut size).ok()?;
            let size = usize::from_str_radix(size.trim(), 16).ok()?;
            let mut chunk = vec![0; size + 2];
            reader.read_exact(&mut chunk).ok()?;
            if size == 0 {
                break;
            }
            body.extend_from_slice(&chunk[..size]);
        }
    }
    Some(Request { method, target, headers, body })
}

fn respond(mut stream: &TcpStream, status: &str, headers: &[(&str, String)], body: &[u8]) {
    let mut head = format!("HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n", body.len());
    for (k, v) in headers {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str("\r\n");
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
}

fn serve_http(stream: TcpStream) {
    let Some(req) = read_request(&stream) else { return };
    let header = |name: &str| req.headers.iter().find(|(k, _)| k == name).map_or(String::new(), |(_, v)| v.clone());
    let path = req.target.split('?').next().unwrap_or("");
    match path {
        "/hello" => respond(&stream, "200 OK", &[("content-type", "text/plain".into())], b"hello"),
        "/echo" => respond(
            &stream,
            "200 OK",
            &[
                ("x-method", req.method.clone()),
                ("x-path", req.target.clone()),
                ("x-test", header("x-test")),
                ("x-content-type", header("content-type")),
            ],
            &req.body,
        ),
        "/stream" => {
            let mut s = &stream;
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\nconnection: close\r\n\r\n");
            for (i, part) in ["one", ",two", ",three"].iter().enumerate() {
                let _ = write!(s, "{:x}\r\n{part}\r\n", part.len());
                let _ = s.flush();
                if i < 2 {
                    thread::sleep(Duration::from_millis(10));
                }
            }
            let _ = s.write_all(b"0\r\n\r\n");
        }
        "/redirect" => respond(&stream, "302 Found", &[("location", "/hello".into())], b""),
        "/slow" => {
            thread::sleep(Duration::from_secs(3));
            respond(&stream, "200 OK", &[], b"late");
        }
        "/big" => respond(&stream, "200 OK", &[], &vec![b'x'; 3 << 20]),
        "/cookies" => {
            respond(&stream, "200 OK", &[("set-cookie", "a=1; Path=/".into()), ("set-cookie", "b=2".into())], b"")
        }
        _ => respond(&stream, "404 Not Found", &[], b"nope"),
    }
}

fn spawn_server(serve: fn(TcpStream)) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            thread::spawn(move || serve(stream));
        }
    });
    port
}

fn serve_echo(mut stream: TcpStream) {
    let mut buf = [0u8; 4096];
    while let Ok(n) = stream.read(&mut buf) {
        if n == 0 || stream.write_all(&buf[..n]).is_err() {
            break;
        }
    }
}

fn serve_greeting(mut stream: TcpStream) {
    let _ = stream.write_all(b"hello");
}

fn serve_ws(stream: TcpStream) {
    let Ok(mut ws) = tungstenite::accept(stream) else { return };
    while let Ok(message) = ws.read() {
        let reply = match message {
            tungstenite::Message::Text(t) if t.as_str() == "bye" => {
                let frame = tungstenite::protocol::CloseFrame { code: 4000.into(), reason: "done".into() };
                let _ = ws.close(Some(frame));
                continue;
            }
            tungstenite::Message::Text(t) => tungstenite::Message::text(format!("echo:{}", t.as_str())),
            tungstenite::Message::Binary(b) => tungstenite::Message::Binary(b),
            _ => continue,
        };
        if ws.send(reply).is_err() {
            break;
        }
    }
}

static DEVTOOLS: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

fn serve_devtools(stream: TcpStream) {
    let Ok(mut ws) = tungstenite::accept(stream) else { return };
    while let Ok(message) = ws.read() {
        if let tungstenite::Message::Text(t) = message {
            DEVTOOLS.lock().unwrap().push(t.to_string());
        }
    }
}

fn temp_dir() -> PathBuf {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("rune-platform-{}-{nanos}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn json_str(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

#[test]
fn install_fits_the_host_natives_hook() {
    use rune_effect_js::AsyncHandle;
    use rune_effect_js::rquickjs::{self, Ctx};
    // The shape of `rune_effect::Natives`, which `App::natives` takes.
    type Natives = std::rc::Rc<dyn for<'js> Fn(&Ctx<'js>, &AsyncHandle) -> rquickjs::Result<()>>;
    let natives: Natives = std::rc::Rc::new(rune_effect_platform::install);
    let engine = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
    let handle = engine.async_handle();
    engine.with(|ctx| natives(&ctx, &handle)).unwrap();
    let platform: String = engine.enter(|ctx| ctx.eval("__rune_platform.sys.platform()")).unwrap();
    assert!(!platform.is_empty());
}

#[test]
fn platform_services_run_in_the_engine() {
    let Some(source) = bundle() else { return };
    let tmp = temp_dir();
    let http = spawn_server(serve_http);
    let tcp = spawn_server(serve_echo);
    let greeting = spawn_server(serve_greeting);
    let ws = spawn_server(serve_ws);
    let devtools = spawn_server(serve_devtools);

    let engine = Engine::new(EngineOptions { clock: ClockMode::Wall, ..Default::default() }).unwrap();
    let handle = engine.async_handle();
    engine.with(|ctx| rune_effect_platform::install(&ctx, &handle)).unwrap();
    engine
        .eval_script(&format!(
            "globalThis.__platformTest = {{ tmp: {}, http: \"http://127.0.0.1:{http}\", tcpPort: {tcp}, greetingPort: {greeting}, ws: \"ws://127.0.0.1:{ws}/\", devtools: \"http://127.0.0.1:{devtools}\" }}",
            json_str(&tmp.to_string_lossy())
        ))
        .unwrap();
    let t0 = Instant::now();
    engine.eval_module("platform-suite.js", &source).unwrap_or_else(|e| panic!("module failed: {e}"));

    let deadline = Instant::now() + Duration::from_secs(120);
    loop {
        engine.run_due().unwrap();
        let done: bool = engine.enter(|ctx| ctx.eval("globalThis.__platform.done")).unwrap();
        if done {
            break;
        }
        assert!(Instant::now() < deadline, "the suite did not finish");
        let wait = engine.next_deadline().map_or(50.0, |due| (due - engine.now()).clamp(0.0, 50.0));
        let wait = Duration::from_secs_f64(wait / 1e3);
        if engine.pending_async() > 0 {
            engine.wait_async(wait);
        } else if engine.next_deadline().is_some() {
            thread::sleep(wait);
        } else {
            let stuck: String =
                engine.enter(|ctx| ctx.eval("JSON.stringify(globalThis.__platform.rows.map((r) => r.name))")).unwrap();
            panic!("the suite stalled with nothing pending after: {stuck}");
        }
    }
    let report: String = engine.enter(|ctx| ctx.eval("globalThis.__platform.report")).unwrap();
    eprintln!("platform suite: {:.0} ms", t0.elapsed().as_secs_f64() * 1e3);
    for line in report.lines() {
        eprintln!("  {line}");
    }
    let errors = engine.take_errors();
    let _ = std::fs::remove_dir_all(&tmp);
    let failed: Vec<&str> = report.lines().filter(|l| !l.starts_with("ok\t")).collect();
    let frames = DEVTOOLS.lock().unwrap().clone();
    assert!(frames.first().is_some_and(|f| f.contains("\"Hello\"") && f.contains("\"native\"")), "devtools hello: {frames:?}");
    assert!(frames.iter().any(|f| f.contains("Ticker")), "devtools saw no Ticker entry in {} frames", frames.len());
    assert!(frames.iter().filter(|f| f.contains("Pressed")).count() >= 2, "devtools saw fewer than two presses");
    assert!(report.lines().count() >= 50, "only {} checks reported", report.lines().count());
    assert!(failed.is_empty(), "failed checks:\n{}\nerrors: {errors:#?}", failed.join("\n"));
    assert!(errors.is_empty(), "engine errors: {errors:#?}");
}
