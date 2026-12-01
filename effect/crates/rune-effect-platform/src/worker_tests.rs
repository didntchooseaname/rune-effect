use std::time::{Duration, Instant};

use rune_effect_js::{ClockMode, Engine, EngineOptions};

use super::*;

fn engine() -> Engine {
    let e = Engine::new(EngineOptions { clock: ClockMode::Wall, ..Default::default() }).unwrap();
    let handle = e.async_handle();
    e.with(|ctx| crate::install(&ctx, &handle)).unwrap();
    e
}

/// Runs the engine until `globalThis.done` is set.
fn settle(e: &Engine) -> String {
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        e.run_due().unwrap();
        let done: Option<String> = e.enter(|ctx| ctx.eval("globalThis.done")).unwrap();
        if let Some(done) = done {
            return done;
        }
        assert!(Instant::now() < deadline, "the worker did not answer");
        e.wait_async(Duration::from_millis(20));
    }
}

const PUMP: &str = r#"
globalThis.pump = async (id, log) => {
  for (;;) {
    const ev = await __rune_platform.worker.next(id)
    if (ev === undefined) return log
    log.push(ev.type === "message" ? `message:${ev.data}:${ev.buffers.map((b) => b.length).join("+")}` : ev.type === "exit" ? `exit:${ev.code}` : `error:${ev.message}`)
  }
}
"#;

fn run(e: &Engine, script: &str) {
    let script = script.to_owned();
    e.enter(move |ctx| {
        ctx.eval::<(), _>(PUMP)?;
        ctx.eval::<(), _>(script)
    })
    .unwrap();
}

#[test]
fn sources_parse_from_their_one_field() {
    let d = |k: &'static str| Data::map([(k, Data::str("x"))]);
    assert_eq!(parse_source(&d("name")).unwrap(), Source::Named("x".into()));
    assert_eq!(parse_source(&d("path")).unwrap(), Source::Path("x".into()));
    assert_eq!(parse_source(&d("source")).unwrap(), Source::Code("x".into()));
    assert!(parse_source(&Data::Nil).unwrap_err().starts_with("BadArgument: "));
}

#[test]
fn a_worker_echoes_messages_and_exits_when_its_inbox_closes() {
    let e = engine();
    let worker = r#"
      const self = globalThis.__rune_worker
      for (;;) {
        const m = await self.next()
        if (m === undefined) break
        if (m.data === "close") { self.close(); continue }
        self.post(`${self.name}:${m.data}`, [...m.buffers, new Uint8Array(2)])
      }
    "#;
    e.enter(|ctx| ctx.globals().set("worker", worker)).unwrap();
    run(
        &e,
        r#"const w = __rune_platform.worker
           const id = w.spawn({ source: worker }, "echo")
           w.post(id, "a", [new Uint8Array(3)])
           w.post(id, "b")
           w.post(id, "close")
           pump(id, []).then((log) => { w.drop(id); globalThis.done = log.join(",") })"#,
    );
    assert_eq!(settle(&e), "message:echo:a:3+2,message:echo:b:2,exit:0");
}

#[test]
fn a_failing_module_reports_an_error_and_exit_code_one() {
    let e = engine();
    run(
        &e,
        r#"const id = __rune_platform.worker.spawn({ source: "throw new Error('boom')" })
           pump(id, []).then((log) => { globalThis.done = log.join(",") })"#,
    );
    let log = settle(&e);
    assert!(log.starts_with("error:Error: boom") && log.ends_with(",exit:1"), "{log}");

    let missing = engine();
    run(
        &missing,
        r#"const id = __rune_platform.worker.spawn({ name: "nowhere" })
           pump(id, []).then((log) => { globalThis.done = log.join(",") })"#,
    );
    let log = settle(&missing);
    assert!(log.starts_with("error:NotFound: no worker bundle") && log.ends_with(",exit:1"), "{log}");
}

#[test]
fn terminate_stops_a_busy_worker() {
    let e = engine();
    run(
        &e,
        r#"const w = __rune_platform.worker
           const id = w.spawn({ source: "__rune_worker.post('started'); for (;;) {}" })
           w.next(id).then(() => w.terminate(id)).then(() => pump(id, [])).then((log) => { globalThis.done = log.join(",") })"#,
    );
    assert_eq!(settle(&e), "exit:1");
}

#[test]
fn registered_bundles_run_by_name() {
    register_worker("tests-hello", "__rune_worker.post('hi from ' + __rune_worker.name)", &[][..]);
    let e = engine();
    run(
        &e,
        r#"const id = __rune_platform.worker.spawn({ name: "tests-hello" })
           pump(id, []).then((log) => { globalThis.done = log.join(",") })"#,
    );
    assert_eq!(settle(&e), "message:hi from tests-hello:,exit:0");
}
