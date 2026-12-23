//! What a run measured, printed as a table to read or as JSON to compare.

use std::fmt::Write;

/// One timed step, in milliseconds. `cpu` is this thread's own time, which a busy machine
/// stretches far less than `wall`.
#[derive(Clone, Copy, Default)]
pub struct Step {
    pub cpu: f64,
    pub wall: f64,
    /// The app's JavaScript answering the event, out of `wall`.
    pub engine: f64,
    /// The CPU time of the event, of the frame that shows it, and of the frame after.
    pub phases: [f64; 3],
}

pub struct Sample {
    pub name: &'static str,
    pub steps: Vec<Step>,
    /// View runs per step.
    pub rebuilds: f64,
    /// Steps that didn't leave the app as they should have.
    pub failed: usize,
}

/// The JavaScript heap after a collection, in KiB.
pub struct Heap {
    pub name: &'static str,
    pub kib: f64,
}

pub fn percentile(values: impl Iterator<Item = f64>, p: f64) -> f64 {
    let mut sorted: Vec<f64> = values.collect();
    sorted.sort_by(f64::total_cmp);
    let Some(last) = sorted.len().checked_sub(1) else { return 0.0 };
    let at = last as f64 * p;
    let (low, high) = (sorted[at.floor() as usize], sorted[at.ceil() as usize]);
    low + (high - low) * at.fract()
}

impl Sample {
    fn columns(&self) -> [(&'static str, f64); 9] {
        let of = |p: f64, pick: fn(&Step) -> f64| percentile(self.steps.iter().map(pick), p);
        [
            ("cpu", of(0.5, |s| s.cpu)),
            ("p90", of(0.9, |s| s.cpu)),
            ("p99", of(0.99, |s| s.cpu)),
            ("wall", of(0.5, |s| s.wall)),
            ("js", of(0.5, |s| s.engine)),
            ("event", of(0.5, |s| s.phases[0])),
            ("frame", of(0.5, |s| s.phases[1])),
            ("next", of(0.5, |s| s.phases[2])),
            ("views", self.rebuilds),
        ]
    }
}

pub fn table(samples: &[Sample], heaps: &[Heap]) -> String {
    let mut out = format!("{:<32}", "milliseconds");
    for (name, _) in samples.first().map(Sample::columns).unwrap_or_default() {
        write!(out, "{name:>10}").ok();
    }
    out.push_str("     steps    failed\n");
    for s in samples {
        write!(out, "{:<32}", s.name).ok();
        for (_, v) in s.columns() {
            write!(out, "{v:>10.3}").ok();
        }
        writeln!(out, "{:>10}{:>10}", s.steps.len(), s.failed).ok();
    }
    for h in heaps {
        writeln!(out, "{:<32}{:>10.0} KiB", h.name, h.kib).ok();
    }
    out
}

/// `{ "times": { name: { cpu, … } }, "heap": { name: KiB } }`. Names are plain ASCII.
pub fn json(samples: &[Sample], heaps: &[Heap]) -> String {
    let times: Vec<String> = samples
        .iter()
        .map(|s| {
            let columns: Vec<String> = s.columns().iter().map(|(k, v)| format!("\"{k}\":{v:.4}")).collect();
            format!("\"{}\":{{{},\"steps\":{},\"failed\":{}}}", s.name, columns.join(","), s.steps.len(), s.failed)
        })
        .collect();
    let heap: Vec<String> = heaps.iter().map(|h| format!("\"{}\":{:.1}", h.name, h.kib)).collect();
    format!("{{\"times\":{{{}}},\"heap\":{{{}}}}}\n", times.join(","), heap.join(","))
}
