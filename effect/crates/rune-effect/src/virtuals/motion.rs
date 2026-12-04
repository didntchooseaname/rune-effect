use rune::machine::{Attempt, Effects, Seq};

/// How long a list holds still before it reports that it stopped scrolling.
pub(crate) const STILL_AFTER: f64 = 0.15;

/// Whether a list is scrolling: from its first move until it has held still for `STILL_AFTER`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub(crate) enum Motion {
    #[default]
    Still,
    Scrolling { attempt: Attempt, until: f64 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Event {
    Moved { now: f64 },
    Due { attempt: Attempt, now: f64 },
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Effect {
    /// `scrolling` changed.
    Report,
    WakeAt(f64),
}

impl Motion {
    pub(crate) fn scrolling(self) -> bool {
        matches!(self, Motion::Scrolling { .. })
    }
}

pub(crate) fn step(seq: &mut Seq, state: &mut Motion, event: Event) -> Effects<Effect> {
    match (*state, event) {
        (_, Event::Moved { now }) => {
            let was = state.scrolling();
            let (attempt, until) = (seq.next(), now + STILL_AFTER);
            *state = Motion::Scrolling { attempt, until };
            if was { Effects::one(Effect::WakeAt(until)) } else { Effects::two(Effect::Report, Effect::WakeAt(until)) }
        }
        (Motion::Scrolling { attempt, until }, Event::Due { attempt: a, now }) if attempt == a && now >= until => {
            *state = Motion::Still;
            Effects::one(Effect::Report)
        }
        _ => Effects::none(),
    }
}
