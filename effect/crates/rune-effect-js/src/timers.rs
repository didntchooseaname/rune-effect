use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};

#[derive(Default)]
pub(crate) struct Timers {
    heap: BinaryHeap<Reverse<Entry>>,
    armed: HashMap<u32, u64>,
    seq: u64,
}

#[derive(Clone, Copy, PartialEq)]
struct Entry {
    due: f64,
    seq: u64,
    id: u32,
}

impl Eq for Entry {}

impl Ord for Entry {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.due.total_cmp(&other.due).then(self.seq.cmp(&other.seq))
    }
}

impl PartialOrd for Entry {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}

impl Timers {
    pub(crate) fn arm(&mut self, id: u32, due: f64) {
        self.seq += 1;
        self.armed.insert(id, self.seq);
        self.heap.push(Reverse(Entry { due, seq: self.seq, id }));
    }

    pub(crate) fn cancel(&mut self, id: u32) {
        self.armed.remove(&id);
    }

    pub(crate) fn next_deadline(&mut self) -> Option<f64> {
        while let Some(Reverse(top)) = self.heap.peek() {
            if self.armed.get(&top.id) == Some(&top.seq) {
                return Some(top.due);
            }
            self.heap.pop();
        }
        None
    }

    pub(crate) fn pop_due(&mut self, now: f64) -> Option<u32> {
        let due = self.next_deadline()?;
        if due > now {
            return None;
        }
        let Reverse(top) = self.heap.pop()?;
        self.armed.remove(&top.id);
        Some(top.id)
    }

    pub(crate) fn len(&self) -> usize {
        self.armed.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn due_timers_pop_in_deadline_then_arming_order_and_cancelled_ones_never() {
        let mut t = Timers::default();
        t.arm(1, 10.0);
        t.arm(2, 5.0);
        t.arm(3, 5.0);
        t.arm(4, 1.0);
        t.cancel(4);
        assert_eq!(t.next_deadline(), Some(5.0));
        assert_eq!(t.pop_due(4.0), None);
        assert_eq!(t.pop_due(20.0), Some(2));
        assert_eq!(t.pop_due(20.0), Some(3));
        assert_eq!(t.pop_due(20.0), Some(1));
        assert_eq!(t.pop_due(20.0), None);
        assert_eq!(t.len(), 0);
    }

    #[test]
    fn re_arming_an_id_replaces_its_deadline() {
        let mut t = Timers::default();
        t.arm(7, 1.0);
        t.arm(7, 50.0);
        assert_eq!(t.pop_due(10.0), None);
        assert_eq!(t.next_deadline(), Some(50.0));
    }
}
