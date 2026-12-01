use super::*;
use crate::Data;

fn engine() -> Engine {
    Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap()
}

fn eval<T: for<'js> rquickjs::FromJs<'js>>(e: &Engine, src: &str) -> T {
    let src = src.to_owned();
    e.enter(move |ctx| ctx.eval::<T, _>(src)).unwrap()
}

#[test]
fn microtasks_drain_after_each_entry() {
    let e = engine();
    eval::<()>(&e, "globalThis.n = 0; queueMicrotask(() => n++); Promise.resolve().then(() => n++)");
    assert_eq!(eval::<i32>(&e, "n"), 2);
}

#[test]
fn timers_fire_on_the_host_clock_in_deadline_order() {
    let e = engine();
    eval::<()>(
        &e,
        "globalThis.log = []; setTimeout(() => log.push('b'), 20); setTimeout(() => log.push('a'), 10);
         const t = setTimeout(() => log.push('never'), 5); clearTimeout(t); setImmediate(() => log.push('now'))",
    );
    assert_eq!(e.next_deadline(), Some(0.0));
    assert_eq!(e.run_due().unwrap(), 1);
    e.set_now(15.0);
    assert_eq!(e.run_due().unwrap(), 1);
    assert_eq!(eval::<String>(&e, "log.join(',')"), "now,a");
    e.run_until_idle(1000.0).unwrap();
    assert_eq!(eval::<String>(&e, "log.join(',')"), "now,a,b");
    assert_eq!(eval::<f64>(&e, "performance.now()"), 20.0);
}

#[test]
fn intervals_rearm_until_cleared() {
    let e = engine();
    eval::<()>(&e, "globalThis.k = 0; const i = setInterval(() => { if (++k === 3) clearInterval(i) }, 10)");
    e.run_until_idle(1_000.0).unwrap();
    assert_eq!(eval::<i32>(&e, "k"), 3);
    assert_eq!(e.pending_timers(), 0);
}

#[test]
fn text_encoding_round_trips_utf8() {
    let e = engine();
    let s: String = eval(&e, "new TextDecoder().decode(new TextEncoder().encode('héllo ✓ 𝄞'))");
    assert_eq!(s, "héllo ✓ 𝄞");
    let n: i32 = eval(&e, "new TextEncoder().encode('é').length");
    assert_eq!(n, 2);
    let bom: String = eval(&e, "new TextDecoder().decode(new Uint8Array([0xEF,0xBB,0xBF,0x41]))");
    assert_eq!(bom, "A");
    let threw: bool = eval(&e, "try { new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array([0xff])); false } catch { true }");
    assert!(threw);
    let lossy: String = eval(&e, "new TextDecoder().decode(new Uint8Array([0x41, 0xff]))");
    assert_eq!(lossy, "A\u{FFFD}");
}

#[test]
fn abort_controller_notifies_listeners_once() {
    let e = engine();
    let out: String = eval(
        &e,
        "const c = new AbortController(); let seen = [];
         c.signal.addEventListener('abort', () => seen.push('l'), { once: true });
         c.signal.onabort = () => seen.push('on');
         c.abort('why'); c.abort('again');
         seen.join(',') + '|' + c.signal.aborted + '|' + c.signal.reason",
    );
    assert_eq!(out, "on,l|true|why");
    let name: String = eval(&e, "const d = new AbortController(); d.abort(); d.signal.reason.name");
    assert_eq!(name, "AbortError");
}

#[test]
fn crypto_fills_and_makes_v4_uuids() {
    let e = engine();
    let ok: bool = eval(
        &e,
        "const a = crypto.getRandomValues(new Uint32Array(8)); const u = crypto.randomUUID();
         a.some((x) => x !== 0) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(u)",
    );
    assert!(ok);
}

#[test]
fn exceptions_carry_name_and_message() {
    let e = engine();
    let err = e.enter(|ctx| ctx.eval::<(), _>("throw new TypeError('boom')")).unwrap_err();
    match err {
        EngineError::Js { message, .. } => assert_eq!(message, "TypeError: boom"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn the_watchdog_stops_a_runaway_entry_and_the_engine_keeps_working() {
    let e = Engine::new(EngineOptions {
        clock: ClockMode::Manual,
        entry_budget: Duration::from_millis(30),
        ..Default::default()
    })
    .unwrap();
    let err = e.enter(|ctx| ctx.eval::<(), _>("for (;;) {}")).unwrap_err();
    assert_eq!(err, EngineError::Timeout);
    assert_eq!(eval::<i32>(&e, "1 + 1"), 2);
}

#[test]
fn uncaught_job_errors_and_rejections_are_logged_not_fatal() {
    let e = engine();
    eval::<()>(&e, "globalThis.after = false; queueMicrotask(() => { throw new Error('job') }); queueMicrotask(() => { after = true }); Promise.reject(new Error('nobody'))");
    assert!(eval::<bool>(&e, "after"));
    let errors = e.take_errors();
    assert!(errors.iter().any(|l| l.contains("Error: job")), "{errors:?}");
    assert!(errors.iter().any(|l| l.contains("nobody")), "{errors:?}");
}

#[test]
fn modules_evaluate_and_compile_to_bytecode() {
    let e = engine();
    e.eval_module("m.js", "export const x = 41; globalThis.fromModule = x + 1;").unwrap();
    assert_eq!(eval::<i32>(&e, "fromModule"), 42);
    let bytes = e.compile_module("n.js", "globalThis.fromBytecode = 7;").unwrap();
    let fresh = engine();
    fresh.eval_module_bytecode(&bytes).unwrap();
    assert_eq!(eval::<i32>(&fresh, "fromBytecode"), 7);
    let mut stale = bytes.clone();
    stale[5] ^= 0xff;
    assert!(fresh.eval_module_bytecode(&stale).is_err(), "a foreign fingerprint is refused");
}

#[test]
fn host_work_settles_promises_from_other_threads() {
    let e = engine();
    let handle = e.async_handle();
    e.enter(|ctx| {
        let start = handle.blocking(ctx, |args| {
            let n = match args.first() {
                Some(Data::Num(n)) => *n,
                _ => return Err("work takes a number".into()),
            };
            Ok(move || if n < 0.0 { Err("negative".into()) } else { Ok(Data::Num(n * 2.0)) })
        })?;
        ctx.globals().set("work", start)?;
        ctx.eval::<(), _>("globalThis.out = []; work(21).then((v) => out.push(v)); work(-1).catch((e) => out.push(e.message))")
    })
    .unwrap();
    assert_eq!(e.pending_async(), 2);
    e.run_until_idle(0.0).unwrap();
    assert_eq!(e.pending_async(), 0);
    let out: String = e.enter(|ctx| ctx.eval("out.sort().join(',')")).unwrap();
    assert_eq!(out, "42,negative");
    let threw: bool = e.enter(|ctx| ctx.eval("try { work('x'); false } catch (e) { e instanceof TypeError }")).unwrap();
    assert!(threw, "argument errors throw synchronously");
}

#[test]
fn a_dropped_completer_rejects_its_promise() {
    let e = engine();
    let handle = e.async_handle();
    e.enter(|ctx| {
        let (promise, done) = handle.promise(ctx)?;
        drop(done);
        ctx.globals().set("p", promise)?;
        ctx.eval::<(), _>("globalThis.why = ''; p.catch((e) => { why = e.message })")
    })
    .unwrap();
    e.run_until_idle(0.0).unwrap();
    let why: String = e.enter(|ctx| ctx.eval("why")).unwrap();
    assert_eq!(why, "operation dropped");
}

#[test]
fn a_stopper_interrupts_a_running_script_and_wakes_a_waiting_loop() {
    let e = Engine::new(EngineOptions {
        clock: ClockMode::Manual,
        entry_budget: Duration::from_secs(3600),
        ..Default::default()
    })
    .unwrap();
    let stopper = e.stopper();
    let later = stopper.clone();
    let t = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(50));
        later.stop();
    });
    let err = e.enter(|ctx| ctx.eval::<(), _>("for (;;) {}")).unwrap_err();
    assert_eq!(err, EngineError::Stopped);
    t.join().unwrap();
    assert!(e.is_stopped() && stopper.is_stopped());
    assert_eq!(e.enter(|ctx| ctx.eval::<i32, _>("1")).unwrap_err(), EngineError::Stopped);

    let idle = engine();
    let stopper = idle.stopper();
    let t = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(50));
        stopper.stop();
    });
    let started = std::time::Instant::now();
    assert!(!idle.wait_async(Duration::from_secs(30)));
    assert!(started.elapsed() < Duration::from_secs(10), "wait_async returned when stopped");
    t.join().unwrap();
}
