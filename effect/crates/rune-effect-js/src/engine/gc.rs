//! When QuickJS collects cycles. QuickJS-ng collects each time the heap grows by half since the
//! last collection, so a burst of entries (a list built row by row) pays for collections in its
//! middle. The idle policy raises that threshold while entries run and collects once the engine
//! has been idle for a while, on the host's clock: the host wakes at `Engine::gc_deadline`. A
//! collection takes a frame or more of a big heap, so one that falls due while the host draws one
//! frame after another waits for the animation or the scroll to end.

use std::time::Duration;

use rquickjs::{Ctx, qjs};

/// QuickJS's first threshold, and the least one the idle policy hands back.
const FLOOR: usize = 256 * 1024;

/// Polls closer than this, in milliseconds, are frames of something that moves.
const MOVING_MS: f64 = 50.0;
/// Without a poll for this long, it has stopped. Well past `MOVING_MS`: the host wakes then, and
/// that poll must not pass for one more frame.
const STOPPED_MS: f64 = 100.0;
/// How early the host may wake for the collection: its timers round.
const EARLY_MS: f64 = 0.5;
/// The longest an idle collection waits for what moves, a spinner that never ends included.
const PATIENCE_MS: f64 = 10_000.0;

/// When the engine collects garbage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GcPolicy {
    /// QuickJS's own: a collection each time the heap grows by half since the last one.
    Auto,
    /// No collection while entries run back to back unless the heap grows `headroom` bytes past
    /// what the last collection kept (at least by half) or reaches `ceiling`; one once no entry
    /// has run for `idle` and the host draws no animation or scroll, or ten seconds later at most.
    Idle { idle: Duration, headroom: usize, ceiling: usize },
}

impl GcPolicy {
    /// Half a second of quiet, 64 MiB of headroom, a 192 MiB ceiling (and never past three
    /// quarters of the engine's memory limit).
    pub const IDLE: GcPolicy = GcPolicy::Idle { idle: Duration::from_millis(500), headroom: 64 << 20, ceiling: 192 << 20 };
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Limits {
    pub(crate) idle_ms: f64,
    pub(crate) headroom: usize,
    pub(crate) ceiling: usize,
}

impl Limits {
    /// The idle policy's limits under an engine memory limit (0 for none).
    pub(crate) fn of(policy: GcPolicy, memory_limit: usize) -> Option<Self> {
        let GcPolicy::Idle { idle, headroom, ceiling } = policy else { return None };
        let ceiling = if memory_limit > 0 { ceiling.min(memory_limit / 4 * 3) } else { ceiling };
        Some(Self { idle_ms: idle.as_secs_f64() * 1000.0, headroom, ceiling })
    }

    /// The threshold while entries run: `headroom` past what the last collection kept, at least
    /// QuickJS's own, never past the ceiling.
    pub(crate) fn held(&self, live: usize) -> usize {
        live.saturating_add(self.headroom).max(released(live)).min(self.ceiling)
    }
}

/// QuickJS's rule after a collection: half again what it kept.
pub(crate) fn released(live: usize) -> usize {
    live.saturating_add(live / 2).max(FLOOR)
}

/// What the last collection kept, now that an entry held from `live` ends: QuickJS moves the
/// threshold only when it collects, to half again what it kept.
fn kept(limits: &Limits, live: usize, threshold: usize) -> usize {
    if threshold == limits.held(live) { live } else { threshold / 3 * 2 }
}

/// The idle policy. `live` is what the last collection kept, an idle one or one QuickJS forced:
/// holding from an older, smaller heap would put the threshold under the live one, and every
/// entry would collect.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum State {
    /// Nothing owed: QuickJS's threshold stands.
    Settled { live: usize },
    /// An entry runs under the held threshold.
    Running { live: usize },
    /// Entries ran; collect at `due` (engine milliseconds) unless another runs first. A poll that
    /// closely follows the last one, at `seen`, puts it off, but not past `latest`.
    Owed { live: usize, due: f64, seen: f64, latest: f64 },
    /// The idle collection runs; what it kept comes back as `Collected`.
    Collecting,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Event {
    /// An outermost entry starts.
    Enter,
    /// It ended at `now`, QuickJS's threshold being `threshold` bytes.
    Leave { now: f64, threshold: usize },
    /// The host polled at `now`.
    Tick { now: f64 },
    Collected { live: usize },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Effect {
    /// Set QuickJS's threshold to this many bytes.
    Threshold(usize),
    /// Collect now, then report what is left.
    Collect,
}

pub(crate) fn step(state: &mut State, limits: &Limits, event: Event) -> Option<Effect> {
    match (*state, event) {
        // Owed too: a collection QuickJS forced since may have lowered the threshold.
        (State::Settled { live } | State::Owed { live, .. }, Event::Enter) => {
            *state = State::Running { live };
            Some(Effect::Threshold(limits.held(live)))
        }
        (State::Running { live }, Event::Leave { now, threshold }) => {
            let due = now + limits.idle_ms;
            *state = State::Owed { live: kept(limits, live, threshold), due, seen: now, latest: due + PATIENCE_MS };
            None
        }
        (State::Owed { live, due, seen, latest }, Event::Tick { now }) if now - seen < MOVING_MS && now + EARLY_MS < latest => {
            *state = State::Owed { live, due: due.max(now + STOPPED_MS).min(latest), seen: now, latest };
            None
        }
        (State::Owed { live, due, latest, .. }, Event::Tick { now }) if now + EARLY_MS < due => {
            *state = State::Owed { live, due, seen: now, latest };
            None
        }
        (State::Owed { .. }, Event::Tick { .. }) => {
            *state = State::Collecting;
            Some(Effect::Collect)
        }
        (State::Collecting, Event::Collected { live }) => {
            *state = State::Settled { live };
            Some(Effect::Threshold(released(live)))
        }
        _ => None,
    }
}

/// The heap size past which QuickJS collects.
pub(crate) fn threshold(ctx: &Ctx<'_>) -> usize {
    // SAFETY: `ctx` is a live context, borrowed under its runtime's lock; both calls only read.
    unsafe { qjs::JS_GetGCThreshold(qjs::JS_GetRuntime(ctx.as_raw().as_ptr())) as usize }
}

/// When the owed collection falls due.
pub(crate) fn due(state: &State) -> Option<f64> {
    match state {
        State::Owed { due, .. } => Some(*due),
        _ => None,
    }
}

#[cfg(test)]
#[path = "gc_tests.rs"]
mod tests;
