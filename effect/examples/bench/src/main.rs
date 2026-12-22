//! Runs the bench app headless and prints what each operation costs.
//!
//! `cargo run --profile perf -p example-bench -- [--runs N] [--only NAME] [--json] [--bundle FILE]`
//!
//! `--bundle` runs a bundle of the bench app from disk (`tools/bundle/build.ts`), to try a change
//! to the JavaScript without building any Rust.
//!
//! `tools/bench/compare.py` compares two builds of it.

mod report;

use std::sync::OnceLock;
use std::time::Instant;

use rune::{App, Env, Key, KeyEvent, Mods, Runtime};
use rune_effect::{ClockMode, EffectUi};

use report::{Heap, Sample, Step};

type Rt = Runtime<EffectUi>;

const SIZE: (f32, f32) = (800.0, 600.0);
const DT: f64 = 1.0 / 60.0;

static BUNDLE: OnceLock<String> = OnceLock::new();

fn app() -> rune_effect::App {
    let mut app = match BUNDLE.get() {
        Some(source) => rune_effect::App::new("Bench", SIZE, source),
        None => rune_effect::bundled_app!("Bench", SIZE),
    };
    app.options.clock = ClockMode::Manual;
    // Creating 10,000 rows takes longer than the default budget for one entry.
    app.options.entry_budget = std::time::Duration::from_secs(30);
    app
}

fn runtime() -> Rt {
    let mut rt = App::new(rune_effect::spec(app())).headless_runtime(SIZE, Env::new(false, 1.0));
    rt.check_live_only(false);
    rt.frame(0.0);
    assert_eq!(rt.state.error(), None);
    settle(&mut rt);
    rt
}

/// Draws until nothing asks for a frame; whether that came.
fn settle(rt: &mut Rt) -> bool {
    (0..60).any(|_| !rt.frame(DT))
}

fn press(rt: &mut Rt, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no element `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
}

fn text(rt: &Rt, key: &str) -> String {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).and_then(|e| e.text).unwrap_or_default()
}

fn cpu_ms() -> f64 {
    rune::thread_cpu_ns().unwrap_or(0.0) / 1e6
}

fn ms(t: std::time::Duration) -> f64 {
    t.as_secs_f64() * 1000.0
}

/// Sends an event and draws the frame that shows it, then the one after when `next`: with it, what
/// js-framework-benchmark times as one operation.
fn timed(rt: &mut Rt, next: bool, event: impl FnOnce(&mut Rt)) -> Step {
    let (wall, js, mut at) = (Instant::now(), rt.state.engine_time(), cpu_ms());
    let mut lap = || {
        let now = cpu_ms();
        now - std::mem::replace(&mut at, now)
    };
    event(rt);
    let sent = lap();
    rt.frame(DT);
    let shown = lap();
    if next {
        rt.frame(DT);
    }
    let after = lap();
    Step { cpu: sent + shown + after, wall: ms(wall.elapsed()), engine: ms(rt.state.engine_time() - js), phases: [sent, shown, after] }
}

/// The ids of the rows `run` and `add` give out, which the app counts from 1.
#[derive(Default)]
struct Ids {
    next: u32,
    first: u32,
}

impl Ids {
    fn run(&mut self, count: u32) {
        self.first = self.next + 1;
        self.next += count;
    }
}

struct TableOp {
    name: &'static str,
    /// Starts from 1,000 rows rather than none.
    full: bool,
    /// The element to press.
    key: fn(&mut Ids) -> String,
    /// How many rows it leaves.
    rows: usize,
}

const TABLE_OPS: [TableOp; 9] = [
    TableOp { name: "create 1,000 rows", full: false, key: |ids| { ids.run(1000); "run".into() }, rows: 1000 },
    TableOp { name: "replace 1,000 rows", full: true, key: |ids| { ids.run(1000); "run".into() }, rows: 1000 },
    TableOp { name: "update every 10th row of 1,000", full: true, key: |_| "update".into(), rows: 1000 },
    TableOp { name: "select a row", full: true, key: |ids| format!("l{}", ids.first + 1), rows: 1000 },
    TableOp { name: "swap two rows", full: true, key: |_| "swaprows".into(), rows: 1000 },
    TableOp { name: "remove a row", full: true, key: |ids| format!("x{}", ids.first + 3), rows: 999 },
    TableOp { name: "create 10,000 rows", full: false, key: |ids| { ids.run(10_000); "runlots".into() }, rows: 10_000 },
    TableOp { name: "append 1,000 rows to 1,000", full: true, key: |ids| { ids.next += 1000; "add".into() }, rows: 2000 },
    TableOp { name: "clear 1,000 rows", full: true, key: |_| "clear".into(), rows: 0 },
];

fn table(op: &TableOp, runs: usize) -> Sample {
    let mut rt = runtime();
    let mut ids = Ids::default();
    let (mut steps, mut rebuilds, mut failed) = (Vec::with_capacity(runs), 0, 0);
    // One warm-up run first, as the engine compiles what it runs the first time.
    for i in 0..=runs {
        press(&mut rt, "clear");
        settle(&mut rt);
        if op.full {
            press(&mut rt, "run");
            ids.run(1000);
            settle(&mut rt);
        }
        let key = (op.key)(&mut ids);
        let before = rt.stats.rebuilds;
        let step = timed(&mut rt, true, |rt| press(rt, &key));
        if i > 0 {
            steps.push(step);
            rebuilds += rt.stats.rebuilds - before;
        }
        settle(&mut rt);
        failed += usize::from(text(&rt, "count").parse() != Ok(op.rows));
    }
    Sample { name: op.name, steps, rebuilds: rebuilds as f64 / runs.max(1) as f64, failed }
}

/// `count` steps in a row, a frame each.
fn each_frame(name: &'static str, rt: &mut Rt, count: usize, mut event: impl FnMut(&mut Rt, usize)) -> Sample {
    let before = rt.stats.rebuilds;
    let steps: Vec<Step> = (0..count).map(|i| timed(rt, false, |rt| event(rt, i))).collect();
    let rebuilds = (rt.stats.rebuilds - before) as f64 / count.max(1) as f64;
    settle(rt);
    Sample { name, steps, rebuilds, failed: 0 }
}

fn scroll(frames: usize) -> Sample {
    let mut rt = runtime();
    press(&mut rt, "show-list");
    settle(&mut rt);
    let (x, y) = rt.find("list").expect("the list");
    let item = |e: &rune::ElementInfo| e.text.as_deref().and_then(|t| t.strip_prefix("Item ")?.parse::<u32>().ok());
    let last = |rt: &Rt| rt.elements().iter().filter_map(item).max().unwrap_or(0);
    let before = last(&rt);
    let sample = each_frame("scroll a 100k list", &mut rt, frames, |rt, _| rt.wheel(x, y, -40.0));
    let after = last(&rt);
    assert!(after > before, "the list scrolled from item {before} to {after}");
    sample
}

fn slide(frames: usize) -> Sample {
    let mut rt = runtime();
    press(&mut rt, "show-slider");
    settle(&mut rt);
    let (x, y) = rt.find("slider-control").expect("the slider");
    // Pressed on the track clear of the thumb, then swept to the end.
    let left = x - 140.0;
    rt.pointer_down(left, y);
    rt.frame(DT);
    let sample = each_frame("drag a slider", &mut rt, frames, |rt, i| rt.pointer_move(left + i as f32 * 330.0 / frames as f32, y));
    rt.pointer_up(left + 330.0, y);
    settle(&mut rt);
    let value: u32 = text(&rt, "value").parse().unwrap_or(0);
    assert!(value > 900, "the slider moved to {value}");
    sample
}

/// Types a word in a field that filters a menu of 1,000, and takes it back, over and over.
fn typing(keys: usize) -> Sample {
    let mut rt = runtime();
    press(&mut rt, "show-menu");
    settle(&mut rt);
    press(&mut rt, "query");
    settle(&mut rt);
    let word: Vec<Key> = "large blue".chars().map(|c| Key::Text(c.to_string())).collect();
    let round = word.len() * 2;
    let sample = each_frame("type in a filtered menu", &mut rt, keys, |rt, i| {
        let key = word.get(i % round).cloned().unwrap_or(Key::Backspace);
        rt.key(KeyEvent { key, mods: Mods::default() });
    });
    let want = if keys.is_multiple_of(round) { "1000" } else { "" };
    assert!(want.is_empty() || text(&rt, "found") == want, "an empty field shows the whole menu");
    sample
}

/// From nothing to a drawn app: the engine, the bundle and the first frames.
fn start(runs: usize) -> Sample {
    let step = |_| {
        let (wall, cpu) = (Instant::now(), cpu_ms());
        let rt = runtime();
        let step = Step { cpu: cpu_ms() - cpu, wall: ms(wall.elapsed()), ..Step::default() };
        drop(rt);
        step
    };
    // The first one also reads the fonts and fills the process's caches.
    let steps = (0..=runs).map(step).skip(1).collect();
    Sample { name: "start the app", steps, rebuilds: 0.0, failed: 0 }
}

fn heaps() -> Vec<Heap> {
    let mut rt = runtime();
    let mut heap = |name, key: Option<&str>| {
        if let Some(key) = key {
            press(&mut rt, key);
            settle(&mut rt);
        }
        rt.state.engine().run_gc();
        Heap { name, kib: rt.state.engine().memory_used() as f64 / 1024.0 }
    };
    vec![heap("heap at start", None), heap("heap with 1,000 rows", Some("run")), heap("heap once they are cleared", Some("clear"))]
}

fn samples(runs: usize, only: Option<&str>) -> Vec<Sample> {
    let wanted = |name: &str| only.is_none_or(|o| name.contains(o));
    let mut out: Vec<Sample> = TABLE_OPS.iter().filter(|op| wanted(op.name)).map(|op| table(op, runs)).collect();
    let frames: [(&str, &dyn Fn() -> Sample); 4] = [
        ("scroll a 100k list", &|| scroll(24 * runs)),
        ("drag a slider", &|| slide(20 * runs)),
        ("type in a filtered menu", &|| typing(20 * runs)),
        ("start the app", &|| start(runs)),
    ];
    out.extend(frames.iter().filter(|(name, _)| wanted(name)).map(|(_, run)| run()));
    out
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let arg = |flag: &str| args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned();
    let runs = arg("--runs").and_then(|n| n.parse().ok()).unwrap_or(10);
    let only = arg("--only");
    if let Some(path) = arg("--bundle") {
        BUNDLE.set(std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"))).ok();
    }
    let samples = samples(runs, only.as_deref());
    let heaps = if only.as_deref().is_none_or(|o| "heap".contains(o)) { heaps() } else { Vec::new() };
    let print = if args.iter().any(|a| a == "--json") { report::json } else { report::table };
    print!("{}", print(&samples, &heaps));
}

#[cfg(test)]
mod tests;
