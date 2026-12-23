use std::time::Duration;

use super::{Effect, Event, GcPolicy, Limits, State, due, released, step};
use crate::{ClockMode, Engine, EngineOptions};

const MIB: usize = 1 << 20;

fn limits() -> Limits {
    Limits { idle_ms: 500.0, headroom: 64 * MIB, ceiling: 192 * MIB }
}

#[test]
fn entries_hold_collection_until_the_engine_is_idle() {
    let (l, mut s) = (limits(), State::Settled { live: 0 });
    assert_eq!(step(&mut s, &l, Event::Enter), Some(Effect::Threshold(64 * MIB)));
    assert_eq!(step(&mut s, &l, Event::Leave { now: 100.0, threshold: 64 * MIB }), None);
    assert_eq!(due(&s), Some(600.0));
    assert_eq!(step(&mut s, &l, Event::Tick { now: 599.0 }), None, "not idle long enough");
    assert_eq!(step(&mut s, &l, Event::Enter), Some(Effect::Threshold(64 * MIB)), "another entry holds it again");
    assert_eq!(step(&mut s, &l, Event::Leave { now: 700.0, threshold: 64 * MIB }), None);
    assert_eq!(due(&s), Some(1200.0), "each entry pushes the collection back");
    assert_eq!(step(&mut s, &l, Event::Tick { now: 1200.0 }), Some(Effect::Collect));
    assert_eq!(due(&s), None);
    assert_eq!(step(&mut s, &l, Event::Collected { live: 10 * MIB }), Some(Effect::Threshold(15 * MIB)), "QuickJS's own rule again");
    assert_eq!(s, State::Settled { live: 10 * MIB });
    assert_eq!(step(&mut s, &l, Event::Enter), Some(Effect::Threshold(74 * MIB)), "headroom past what it kept");
}

#[test]
fn a_forced_collection_moves_what_the_next_entry_holds_from() {
    let (l, mut s) = (limits(), State::Settled { live: 10 * MIB });
    assert_eq!(step(&mut s, &l, Event::Enter), Some(Effect::Threshold(74 * MIB)));
    assert_eq!(step(&mut s, &l, Event::Leave { now: 0.0, threshold: 120 * MIB }), None, "QuickJS kept 80 MiB");
    assert_eq!(step(&mut s, &l, Event::Enter), Some(Effect::Threshold(144 * MIB)), "not 74, under what is live");
    assert_eq!(step(&mut s, &l, Event::Leave { now: 1.0, threshold: 144 * MIB }), None);
    assert!(matches!(s, State::Owed { live, due: 501.0, .. } if live == 80 * MIB), "no collection, nothing learnt: {s:?}");
}

/// When the collection owed from an entry that ended at 0 runs, the host polling every `every` ms
/// until `until` and then only at the deadline, a hair early as a clock that rounds is.
fn collected_at(every: f64, until: f64) -> f64 {
    let (l, mut s) = (limits(), State::Running { live: 0 });
    step(&mut s, &l, Event::Leave { now: 0.0, threshold: 64 * MIB });
    let mut now = 0.0;
    loop {
        now = if now + every <= until { now + every } else { due(&s).expect("owed") - 0.01 };
        if step(&mut s, &l, Event::Tick { now }).is_some() {
            return now.round();
        }
    }
}

#[test]
fn a_collection_waits_for_what_moves() {
    assert_eq!(collected_at(1e9, 0.0), 500.0, "nothing drawn: at once when due");
    assert_eq!(collected_at(100.0, 2000.0), 500.0, "a clock that ticks slowly is not a motion");
    assert_eq!(collected_at(10.0, 300.0), 500.0, "a motion that ended before changes nothing");
    assert_eq!(collected_at(10.0, 900.0), 1000.0, "just after the last frame of a motion");
    assert_eq!(collected_at(10.0, 1e9), 10_500.0, "a spinner that never ends doesn't hold it for ever");
}

#[test]
fn the_held_threshold_never_passes_the_ceiling() {
    let l = Limits { idle_ms: 500.0, headroom: 64 * MIB, ceiling: 32 * MIB };
    assert_eq!(l.held(30 * MIB), 32 * MIB);
    assert_eq!(l.held(40 * MIB), 32 * MIB, "past the ceiling the next allocation collects");
    let small = Limits { idle_ms: 500.0, headroom: MIB, ceiling: 192 * MIB };
    assert_eq!(small.held(10 * MIB), 15 * MIB, "at least QuickJS's own growth");
    assert_eq!(released(0), 256 * 1024);
}

#[test]
fn the_ceiling_stays_under_the_memory_limit() {
    let l = Limits::of(GcPolicy::IDLE, 128 * MIB).expect("idle");
    assert_eq!(l.ceiling, 96 * MIB);
    assert_eq!(Limits::of(GcPolicy::IDLE, 0).expect("idle").ceiling, 192 * MIB);
    assert_eq!(Limits::of(GcPolicy::Auto, 128 * MIB), None);
}

#[test]
fn events_out_of_turn_change_nothing() {
    let l = limits();
    for (state, event) in [
        (State::Settled { live: 0 }, Event::Tick { now: 1e9 }),
        (State::Settled { live: 0 }, Event::Collected { live: 1 }),
        (State::Settled { live: 0 }, Event::Leave { now: 1.0, threshold: 1 }),
        (State::Running { live: 0 }, Event::Tick { now: 1e9 }),
        (State::Owed { live: 0, due: 10.0, seen: 0.0, latest: 10.0 }, Event::Collected { live: 1 }),
        (State::Collecting, Event::Tick { now: 1e9 }),
    ] {
        let mut s = state;
        assert_eq!(step(&mut s, &l, event), None, "{state:?} {event:?}");
        assert_eq!(s, state);
    }
}

fn engine(policy: GcPolicy) -> Engine {
    Engine::new(EngineOptions { clock: ClockMode::Manual, entry_budget: Duration::from_secs(30), gc: policy, ..Default::default() })
        .expect("engine")
}

/// Leaves `n` two-object cycles, which only a collection frees.
fn cycles(e: &Engine, n: usize) {
    let script = format!("for (let i = 0; i < {n}; i++) {{ const a = {{ i }}; const b = {{ a }}; a.b = b }}");
    e.enter(|ctx| ctx.eval::<(), _>(script)).expect("runs");
}

fn used(e: &Engine) -> usize {
    usize::try_from(e.memory_used()).unwrap_or(0)
}

#[test]
fn an_engine_collects_a_burst_once_it_is_idle() {
    let e = engine(GcPolicy::Idle { idle: Duration::from_millis(100), headroom: 64 * MIB, ceiling: 192 * MIB });
    let before = used(&e);
    cycles(&e, 40_000);
    let burst = used(&e);
    assert!(burst > before + 2 * MIB, "the cycles wait: {before} then {burst}");
    assert_eq!(e.gc_deadline(), Some(100.0));
    e.set_now(50.0);
    e.run_due().expect("runs");
    assert!(used(&e) >= burst, "not idle yet");
    e.set_now(100.0);
    e.run_due().expect("runs");
    assert_eq!(e.gc_deadline(), None);
    let after = used(&e);
    assert!(burst.saturating_sub(after) > (burst - before) / 2, "collected: {before} then {burst} then {after}");
}

#[test]
fn a_burst_past_the_ceiling_collects_on_the_way() {
    let held = engine(GcPolicy::Idle { idle: Duration::from_millis(100), headroom: 64 * MIB, ceiling: 192 * MIB });
    let capped = engine(GcPolicy::Idle { idle: Duration::from_millis(100), headroom: 64 * MIB, ceiling: 4 * MIB });
    let (held_before, capped_before) = (used(&held), used(&capped));
    cycles(&held, 60_000);
    cycles(&capped, 60_000);
    let (held_grew, capped_grew) = (used(&held).saturating_sub(held_before), used(&capped).saturating_sub(capped_before));
    assert!(capped_grew * 2 < held_grew, "the ceiling collected: {capped_grew} against {held_grew}");
}

/// Whether a small entry collects: the cycle it finds waiting is gone after it.
fn collects(e: &Engine) -> bool {
    let run = |script: &str| e.enter(|ctx| ctx.eval::<bool, _>(script)).expect("runs");
    run("{ const a = {}; const b = { a }; a.b = b; globalThis.waiting = new WeakRef(a) } true");
    run("globalThis.more = Array.from({ length: 100 }, (_, i) => ({ i })); waiting.deref() === undefined")
}

#[test]
fn a_heap_that_outgrew_its_headroom_does_not_collect_at_every_entry() {
    let e = engine(GcPolicy::Idle { idle: Duration::from_millis(100), headroom: 4 * MIB, ceiling: 192 * MIB });
    e.enter(|ctx| ctx.eval::<(), _>("globalThis.kept = Array.from({ length: 100000 }, (_, i) => ({ i }))")).expect("runs");
    assert!(used(&e) > 5 * MIB, "past the headroom of an empty heap: {}", used(&e));
    let collected = (0..10).filter(|_| collects(&e)).count();
    assert!(collected <= 1, "{collected} entries of 10 collected");
}
