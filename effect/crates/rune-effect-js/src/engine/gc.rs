//! When QuickJS collects cycles. QuickJS-ng collects each time the heap grows by half since the
//! last collection, so a burst of entries (a list built row by row) pays for collections in its
//! middle. The idle policy raises that threshold while entries run and collects once the engine
//! has been idle for a while, on the host's clock: the host wakes at `Engine::gc_deadline`.

use std::time::Duration;

/// QuickJS's first threshold, and the least one the idle policy hands back.
const FLOOR: usize = 256 * 1024;

/// When the engine collects garbage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GcPolicy {
    /// QuickJS's own: a collection each time the heap grows by half since the last one.
    Auto,
    /// No collection while entries run back to back unless the heap grows `headroom` bytes past
    /// what the last collection kept (at least by half) or reaches `ceiling`; one once no entry
    /// has run for `idle`.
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

/// The idle policy. `live` is what the last idle collection kept.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum State {
    /// Nothing owed: QuickJS's threshold stands.
    Settled { live: usize },
    /// An entry runs under the held threshold.
    Running { live: usize },
    /// Entries ran; collect at `due` (engine milliseconds) unless another runs first.
    Owed { live: usize, due: f64 },
    /// The idle collection runs; what it kept comes back as `Collected`.
    Collecting,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Event {
    /// An outermost entry starts.
    Enter,
    /// It ended at `now`.
    Leave { now: f64 },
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
        (State::Running { live }, Event::Leave { now }) => {
            *state = State::Owed { live, due: now + limits.idle_ms };
            None
        }
        (State::Owed { due, .. }, Event::Tick { now }) if now >= due => {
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
