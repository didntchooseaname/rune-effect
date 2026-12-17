use std::collections::VecDeque;
use std::sync::{Arc, Condvar, Mutex};

use rune_effect_js::{Completer, Data};

type Item = Result<Data, String>;

/// A bounded queue from a producer thread to JS pulls. A full queue blocks the producer,
/// so a slow reader pushes back on the source.
pub(crate) struct Mailbox {
    state: Mutex<State>,
    space: Condvar,
}

struct State {
    items: VecDeque<Item>,
    waiter: Option<Completer>,
    capacity: usize,
    ended: bool,
    closed: bool,
}

impl Mailbox {
    pub(crate) fn new(capacity: usize) -> Arc<Self> {
        Arc::new(Self {
            state: Mutex::new(State {
                items: VecDeque::new(),
                waiter: None,
                capacity: capacity.max(1),
                ended: false,
                closed: false,
            }),
            space: Condvar::new(),
        })
    }

    /// Blocks while the queue is full. Returns false once the consumer is gone.
    pub(crate) fn push(&self, item: Item) -> bool {
        let mut state = self.state.lock().unwrap();
        loop {
            if state.closed {
                return false;
            }
            if let Some(waiter) = state.waiter.take() {
                drop(state);
                waiter.settle(item);
                return true;
            }
            if state.items.len() < state.capacity {
                state.items.push_back(item);
                return true;
            }
            state = self.space.wait(state).unwrap();
        }
    }

    /// Queues `item` without blocking, dropping it when the queue is full. Returns false once
    /// the consumer is gone. Only the SIGWINCH watcher offers, so it exists on Unix only.
    #[cfg(unix)]
    pub(crate) fn offer(&self, item: Item) -> bool {
        let mut state = self.state.lock().unwrap();
        if state.closed {
            return false;
        }
        if let Some(waiter) = state.waiter.take() {
            drop(state);
            waiter.settle(item);
        } else if state.items.len() < state.capacity {
            state.items.push_back(item);
        }
        true
    }

    /// No more items: pulls past the queued ones resolve with `undefined`.
    pub(crate) fn end(&self) {
        let mut state = self.state.lock().unwrap();
        state.ended = true;
        let waiter = if state.items.is_empty() { state.waiter.take() } else { None };
        drop(state);
        if let Some(w) = waiter {
            w.resolve(Data::Nil);
        }
    }

    pub(crate) fn pull(&self, done: Completer) {
        let mut state = self.state.lock().unwrap();
        if let Some(item) = state.items.pop_front() {
            drop(state);
            self.space.notify_one();
            done.settle(item);
        } else if state.ended || state.closed {
            drop(state);
            done.resolve(Data::Nil);
        } else if state.waiter.is_some() {
            drop(state);
            done.reject("BadArgument: a read is already pending");
        } else {
            state.waiter = Some(done);
        }
    }

    /// The consumer is gone: drops queued items, settles a pending pull and wakes the producer.
    pub(crate) fn close(&self) {
        let mut state = self.state.lock().unwrap();
        state.closed = true;
        state.items.clear();
        let waiter = state.waiter.take();
        drop(state);
        self.space.notify_all();
        if let Some(w) = waiter {
            w.resolve(Data::Nil);
        }
    }
}
