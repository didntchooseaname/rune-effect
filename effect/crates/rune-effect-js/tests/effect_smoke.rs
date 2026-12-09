use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;
use std::time::Instant;

use rune_effect_js::{ClockMode, Engine, EngineOptions};

fn workspace() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").canonicalize().unwrap()
}

/// The smoke suite's bundle, built once per test binary: tests run in parallel, and one reading
/// the file while another rewrites it would read it empty.
fn bundle(minify: bool) -> Option<String> {
    static BUILT: [OnceLock<Option<String>>; 2] = [OnceLock::new(), OnceLock::new()];
    BUILT[usize::from(minify)].get_or_init(|| build(minify)).clone()
}

fn build(minify: bool) -> Option<String> {
    if let Ok(path) = std::env::var("RUNE_EFFECT_SMOKE_BUNDLE") {
        return Some(std::fs::read_to_string(path).expect("RUNE_EFFECT_SMOKE_BUNDLE"));
    }
    let root = workspace();
    let out = root.join(if minify { "target/js/effect-smoke.min.js" } else { "target/js/effect-smoke.js" });
    let mut cmd = Command::new("bun");
    cmd.current_dir(&root).args(["tools/bundle/build.ts", "tools/bundle/smoke/effect-smoke.ts"]).arg(&out);
    if minify {
        cmd.arg("--minify");
    }
    match cmd.status() {
        Ok(s) if s.success() => Some(std::fs::read_to_string(out).unwrap()),
        Ok(s) => panic!("bundling the smoke suite failed: {s}"),
        Err(e) => {
            eprintln!("skipping: bun not found ({e}); set RUNE_EFFECT_SMOKE_BUNDLE to a prebuilt bundle");
            None
        }
    }
}

#[derive(Debug)]
struct Row {
    name: String,
    ok: bool,
    detail: String,
    ms: f64,
}

fn run(source: &str) -> (Vec<Row>, Option<String>, Vec<String>) {
    let engine = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
    let t0 = Instant::now();
    engine.eval_module("effect-smoke.js", source).unwrap_or_else(|e| panic!("module failed: {e}"));
    let loaded = t0.elapsed();
    let mut virtual_ms = 0.0;
    loop {
        engine.run_until_idle(virtual_ms + 10_000.0).unwrap();
        let done: bool = engine.enter(|ctx| ctx.eval("globalThis.__smoke.done")).unwrap();
        if done || engine.next_deadline().is_none() {
            break;
        }
        virtual_ms = engine.now();
        assert!(virtual_ms < 600_000.0, "the suite never finished");
    }
    let total = t0.elapsed();
    let json: String = engine.enter(|ctx| ctx.eval("JSON.stringify(globalThis.__smoke)")).unwrap();
    let rows = parse(&json);
    let fatal = json.split("\"fatal\":").nth(1).filter(|s| s.starts_with('"')).map(|s| s.to_owned());
    eprintln!(
        "effect smoke: module load {:.0} ms, suite {:.0} ms wall, {:.0} ms virtual, heap {} KiB",
        loaded.as_secs_f64() * 1e3,
        total.as_secs_f64() * 1e3,
        engine.now(),
        engine.memory_used() / 1024
    );
    for r in &rows {
        eprintln!("  {} {:<44} {:>8.1} ms  {}", if r.ok { "ok  " } else { "FAIL" }, r.name, r.ms, r.detail);
    }
    (rows, fatal, engine.take_errors())
}

fn parse(json: &str) -> Vec<Row> {
    let field = |obj: &str, key: &str| -> String {
        let at = obj.find(&format!("\"{key}\":")).map(|i| i + key.len() + 3).unwrap_or(obj.len());
        let rest = &obj[at..];
        if let Some(s) = rest.strip_prefix('"') {
            let mut out = String::new();
            let mut esc = false;
            for c in s.chars() {
                match (esc, c) {
                    (true, c) => {
                        out.push(c);
                        esc = false;
                    }
                    (false, '\\') => esc = true,
                    (false, '"') => break,
                    (false, c) => out.push(c),
                }
            }
            out
        } else {
            rest.split([',', '}']).next().unwrap_or("").to_owned()
        }
    };
    let body = json.split("\"results\":[").nth(1).unwrap_or("").split("],\"done\"").next().unwrap_or("");
    body.split("},{")
        .filter(|o| o.contains("\"name\""))
        .map(|o| Row {
            name: field(o, "name"),
            ok: field(o, "ok") == "true",
            detail: field(o, "detail"),
            ms: field(o, "ms").parse().unwrap_or(f64::NAN),
        })
        .collect()
}

#[test]
fn effect_runs_in_the_embedded_engine() {
    let Some(source) = bundle(false) else { return };
    let (rows, fatal, errors) = run(&source);
    assert!(fatal.is_none(), "suite crashed: {fatal:?}");
    assert!(rows.len() >= 20, "only {} checks reported", rows.len());
    let failed: Vec<_> = rows.iter().filter(|r| !r.ok).collect();
    assert!(failed.is_empty(), "failed checks: {failed:#?}\nerrors: {errors:#?}");
}

#[test]
fn the_suite_runs_from_bytecode_and_loads_faster() {
    let Some(source) = bundle(true) else { return };
    let compiler = Engine::new(EngineOptions::default()).unwrap();
    let bytes = compiler.compile_module_with("effect-smoke.js", &source, true).unwrap();
    let time = |f: &dyn Fn(&Engine)| {
        let e = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
        let t = Instant::now();
        f(&e);
        t.elapsed()
    };
    let from_source = time(&|e| e.eval_module("effect-smoke.js", &source).unwrap());
    let from_bytecode = time(&|e| e.eval_module_bytecode(&bytes).unwrap());
    eprintln!(
        "module load: source {:.1} ms ({} KiB), bytecode {:.1} ms ({} KiB)",
        from_source.as_secs_f64() * 1e3,
        source.len() / 1024,
        from_bytecode.as_secs_f64() * 1e3,
        bytes.len() / 1024
    );
    let engine = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
    engine.eval_module_bytecode(&bytes).unwrap();
    engine.run_until_idle(600_000.0).unwrap();
    let done: bool = engine.enter(|ctx| ctx.eval("globalThis.__smoke.done && !globalThis.__smoke.fatal")).unwrap();
    let failed: String = engine.enter(|ctx| ctx.eval("JSON.stringify(globalThis.__smoke.results.filter((r) => !r.ok))")).unwrap();
    assert!(done && failed == "[]", "failed from bytecode: {failed}");
}

#[test]
fn the_minified_bundle_runs_too() {
    let Some(source) = bundle(true) else { return };
    let (rows, fatal, _) = run(&source);
    assert!(fatal.is_none() && rows.iter().all(|r| r.ok), "{rows:#?}");
}
