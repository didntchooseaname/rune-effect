//! Runs the bench app headless and prints the median time of each operation.
//!
//! `cargo run --profile perf -p example-bench -- [--runs N] [--only NAME]`

use std::time::Instant;

use rune::{App, Env, Runtime};
use rune_effect::{ClockMode, EffectUi};

const SIZE: (f32, f32) = (800.0, 600.0);
const DT: f64 = 1.0 / 60.0;

fn app() -> rune_effect::App {
    let mut app = rune_effect::bundled_app!("Bench", SIZE);
    app.options.clock = ClockMode::Manual;
    // Creating 10,000 rows takes longer than the default budget for one entry.
    app.options.entry_budget = std::time::Duration::from_secs(30);
    app
}

fn runtime() -> Runtime<EffectUi> {
    let mut rt = App::new(rune_effect::spec(app())).headless_runtime(SIZE, Env::new(false, 1.0));
    rt.check_live_only(false);
    rt.frame(0.0);
    assert_eq!(rt.state.error(), None);
    settle(&mut rt);
    rt
}

fn settle(rt: &mut Runtime<EffectUi>) {
    for _ in 0..30 {
        if !rt.frame(DT) {
            break;
        }
    }
}

fn press(rt: &mut Runtime<EffectUi>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no element `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
}

fn text(rt: &Runtime<EffectUi>, key: &str) -> String {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).and_then(|e| e.text).unwrap_or_default()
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

/// Presses `key` and draws two frames: what js-framework-benchmark times as one operation. The
/// time and the share of it the app's JavaScript took, in milliseconds.
fn timed(rt: &mut Runtime<EffectUi>, key: &str) -> (f64, f64) {
    let (start, engine) = (Instant::now(), rt.state.engine_time());
    press(rt, key);
    rt.frame(DT);
    rt.frame(DT);
    (start.elapsed().as_secs_f64() * 1000.0, (rt.state.engine_time() - engine).as_secs_f64() * 1000.0)
}

struct Sample {
    name: &'static str,
    times: Vec<f64>,
    engine: Vec<f64>,
    rebuilds: u64,
    /// Runs that didn't leave the rows they should have.
    failed: usize,
}

fn table_op(name: &'static str, runs: usize, setup: &dyn Fn(&mut Runtime<EffectUi>, &mut Ids), op: &dyn Fn(&mut Ids) -> String, rows: usize) -> Sample {
    let mut rt = runtime();
    let mut ids = Ids::default();
    let (mut times, mut engine) = (Vec::with_capacity(runs), Vec::with_capacity(runs));
    let (rebuilds, mut failed) = (rt.stats.rebuilds, 0);
    // One warm-up run first, as the engine compiles what it runs the first time.
    for i in 0..=runs {
        press(&mut rt, "clear");
        settle(&mut rt);
        setup(&mut rt, &mut ids);
        settle(&mut rt);
        let key = op(&mut ids);
        let (ms, js) = timed(&mut rt, &key);
        settle(&mut rt);
        let count: usize = text(&rt, "count").parse().unwrap_or(usize::MAX);
        if count != rows {
            failed += 1;
        }
        if i > 0 {
            times.push(ms);
            engine.push(js);
        }
    }
    Sample { name, times, engine, rebuilds: (rt.stats.rebuilds - rebuilds) / (runs as u64 + 1), failed }
}

fn run_rows(rt: &mut Runtime<EffectUi>, ids: &mut Ids) {
    press(rt, "run");
    ids.run(1000);
}

fn nothing(_: &mut Runtime<EffectUi>, _: &mut Ids) {}

fn scroll(frames: usize) -> Sample {
    let mut rt = runtime();
    press(&mut rt, "show-list");
    settle(&mut rt);
    let (x, y) = rt.find("list").expect("the list");
    let item = |e: &rune::ElementInfo| e.text.as_deref().and_then(|t| t.strip_prefix("Item ")?.parse::<u32>().ok());
    let last = |rt: &Runtime<EffectUi>| rt.elements().iter().filter_map(item).max().unwrap_or(0);
    let (rebuilds, before) = (rt.stats.rebuilds, last(&rt));
    let (mut times, mut engine) = (Vec::with_capacity(frames), Vec::with_capacity(frames));
    for _ in 0..frames {
        let (start, js) = (Instant::now(), rt.state.engine_time());
        rt.wheel(x, y, -40.0);
        rt.frame(DT);
        times.push(start.elapsed().as_secs_f64() * 1000.0);
        engine.push((rt.state.engine_time() - js).as_secs_f64() * 1000.0);
    }
    settle(&mut rt);
    let after = last(&rt);
    assert!(after > before, "the list scrolled from item {before} to {after}");
    Sample { name: "scroll 100k list (per frame)", times, engine, rebuilds: rt.stats.rebuilds - rebuilds, failed: 0 }
}

fn slide(frames: usize) -> Sample {
    let mut rt = runtime();
    press(&mut rt, "show-slider");
    settle(&mut rt);
    let (x, y) = rt.find("slider-control").expect("the slider");
    // Pressed on the track clear of the thumb, then swept to the end.
    let left = x - 140.0;
    let rebuilds = rt.stats.rebuilds;
    rt.pointer_down(left, y);
    rt.frame(DT);
    let (mut times, mut engine) = (Vec::with_capacity(frames), Vec::with_capacity(frames));
    for i in 0..frames {
        let (start, js) = (Instant::now(), rt.state.engine_time());
        rt.pointer_move(left + i as f32 * 330.0 / frames as f32, y);
        rt.frame(DT);
        times.push(start.elapsed().as_secs_f64() * 1000.0);
        engine.push((rt.state.engine_time() - js).as_secs_f64() * 1000.0);
    }
    rt.pointer_up(left + 330.0, y);
    settle(&mut rt);
    let value: u32 = text(&rt, "value").parse().unwrap_or(0);
    assert!(value > 900, "the slider moved to {value}");
    Sample { name: "slider drag (per frame)", times, engine, rebuilds: rt.stats.rebuilds - rebuilds, failed: 0 }
}

fn median(times: &[f64]) -> f64 {
    let mut sorted = times.to_vec();
    sorted.sort_by(f64::total_cmp);
    let n = sorted.len();
    if n == 0 {
        return f64::NAN;
    }
    if n % 2 == 1 { sorted[n / 2] } else { (sorted[n / 2 - 1] + sorted[n / 2]) / 2.0 }
}

fn percentile(times: &[f64], p: f64) -> f64 {
    let mut sorted = times.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted.get(((sorted.len() as f64 - 1.0) * p).round() as usize).copied().unwrap_or(f64::NAN)
}

fn samples(runs: usize, only: Option<&str>) -> Vec<Sample> {
    type Op = (&'static str, &'static dyn Fn(&mut Runtime<EffectUi>, &mut Ids), &'static dyn Fn(&mut Ids) -> String, usize);
    let ops: [Op; 9] = [
        ("create 1,000 rows", &nothing, &|ids| {
            ids.run(1000);
            "run".into()
        }, 1000),
        ("replace 1,000 rows", &run_rows, &|ids| {
            ids.run(1000);
            "run".into()
        }, 1000),
        ("update every 10th row of 1,000", &run_rows, &|_| "update".into(), 1000),
        ("select a row", &run_rows, &|ids| format!("l{}", ids.first + 1), 1000),
        ("swap two rows", &run_rows, &|_| "swaprows".into(), 1000),
        ("remove a row", &run_rows, &|ids| format!("x{}", ids.first + 3), 999),
        ("create 10,000 rows", &nothing, &|ids| {
            ids.run(10_000);
            "runlots".into()
        }, 10_000),
        ("append 1,000 rows to 1,000", &run_rows, &|ids| {
            ids.next += 1000;
            "add".into()
        }, 2000),
        ("clear 1,000 rows", &run_rows, &|_| "clear".into(), 0),
    ];
    let wanted = |name: &str| only.is_none_or(|o| name.contains(o));
    let mut out = Vec::new();
    for (name, setup, op, rows) in ops {
        if wanted(name) {
            out.push(table_op(name, runs, setup, op, rows));
        }
    }
    if wanted("scroll 100k list") {
        out.push(scroll(240));
    }
    if wanted("slider drag") {
        out.push(slide(200));
    }
    out
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let arg = |flag: &str| args.iter().position(|a| a == flag).and_then(|i| args.get(i + 1)).cloned();
    let runs = arg("--runs").and_then(|n| n.parse().ok()).unwrap_or(10);
    let only = arg("--only");
    println!("operation\tmedian ms\tp90 ms\tjs median ms\tsamples\tview runs\tfailed");
    for s in samples(runs, only.as_deref()) {
        let (time, p90, js) = (median(&s.times), percentile(&s.times, 0.9), median(&s.engine));
        println!("{}\t{time:.3}\t{p90:.3}\t{js:.3}\t{}\t{}\t{}", s.name, s.times.len(), s.rebuilds, s.failed);
    }
}

#[cfg(test)]
mod tests;
