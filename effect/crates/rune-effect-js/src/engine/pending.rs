use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

use std::sync::OnceLock;
use std::sync::mpsc::{Receiver, Sender, channel};

use rquickjs::function::Rest;
use rquickjs::{Ctx, Exception, Function, IntoJs, Persistent, Promise, Value};

use crate::Data;

pub type Waker = Arc<dyn Fn() + Send + Sync>;

type Outcome = Result<Data, String>;
type Settlers = (Persistent<Function<'static>>, Persistent<Function<'static>>);

#[derive(Default)]
pub(crate) struct Inbox {
    queue: Mutex<Vec<(u64, Outcome)>>,
    ready: Condvar,
    waker: Mutex<Option<Waker>>,
    pub(crate) stopped: AtomicBool,
}

impl Inbox {
    fn push(&self, id: u64, outcome: Outcome) {
        self.queue.lock().unwrap().push((id, outcome));
        self.ready.notify_all();
        self.wake_host();
    }

    fn wake_host(&self) {
        if let Some(w) = self.waker.lock().unwrap().as_ref() {
            w();
        }
    }

    pub(crate) fn is_stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }
}

/// Stops an engine from another thread: a running script throws at its next interrupt check,
/// later entries fail with `EngineError::Stopped`, and `wait_async` returns.
#[derive(Clone)]
pub struct Stopper(pub(crate) Arc<Inbox>);

impl Stopper {
    pub fn stop(&self) {
        self.0.stopped.store(true, Ordering::SeqCst);
        // Under the queue lock, so a `wait` that has not started waiting yet sees the flag.
        let queue = self.0.queue.lock().unwrap();
        self.0.ready.notify_all();
        drop(queue);
        self.0.wake_host();
    }

    pub fn is_stopped(&self) -> bool {
        self.0.is_stopped()
    }
}

/// Settles one JS promise from any thread.
pub struct Completer {
    id: u64,
    inbox: Option<Arc<Inbox>>,
}

impl Completer {
    pub fn resolve(mut self, value: Data) {
        if let Some(inbox) = self.inbox.take() {
            inbox.push(self.id, Ok(value));
        }
    }

    pub fn reject(mut self, message: impl Into<String>) {
        if let Some(inbox) = self.inbox.take() {
            inbox.push(self.id, Err(message.into()));
        }
    }

    pub fn settle(self, outcome: Result<Data, String>) {
        match outcome {
            Ok(v) => self.resolve(v),
            Err(e) => self.reject(e),
        }
    }
}

impl Drop for Completer {
    fn drop(&mut self) {
        if let Some(inbox) = self.inbox.take() {
            inbox.push(self.id, Err("operation dropped".into()));
        }
    }
}

#[derive(Default)]
pub(crate) struct Pending {
    next: Cell<u64>,
    slots: RefCell<HashMap<u64, Settlers>>,
    pub(crate) inbox: Arc<Inbox>,
}

impl Pending {
    pub(crate) fn len(&self) -> usize {
        self.slots.borrow().len()
    }

    pub(crate) fn clear(&self) {
        self.slots.borrow_mut().clear();
    }

    pub(crate) fn set_waker(&self, waker: Waker) {
        *self.inbox.waker.lock().unwrap() = Some(waker);
    }

    pub(crate) fn wait(&self, timeout: Duration) -> bool {
        let queue = self.inbox.queue.lock().unwrap();
        if !queue.is_empty() {
            return true;
        }
        if self.inbox.is_stopped() {
            return false;
        }
        let (queue, _) = self.inbox.ready.wait_timeout(queue, timeout).unwrap();
        !queue.is_empty()
    }

    pub(crate) fn take(&self) -> Vec<(u64, Outcome)> {
        std::mem::take(&mut *self.inbox.queue.lock().unwrap())
    }

    /// Settles queued outcomes. The caller drains microtasks afterwards.
    pub(crate) fn settle_in(&self, ctx: &Ctx<'_>, done: Vec<(u64, Outcome)>) -> rquickjs::Result<()> {
        for (id, outcome) in done {
            let Some((resolve, reject)) = self.slots.borrow_mut().remove(&id) else { continue };
            match outcome {
                Ok(v) => resolve.restore(ctx)?.call::<_, ()>(((&v).into_js(ctx)?,))?,
                Err(e) => reject.restore(ctx)?.call::<_, ()>((Exception::from_message(ctx.clone(), &e)?,))?,
            }
        }
        Ok(())
    }
}

/// Lets host natives return promises they settle later from worker threads.
#[derive(Clone)]
pub struct AsyncHandle(pub(crate) Rc<Pending>);

impl AsyncHandle {
    pub fn promise<'js>(&self, ctx: &Ctx<'js>) -> rquickjs::Result<(Promise<'js>, Completer)> {
        let (promise, resolve, reject) = ctx.promise()?;
        let id = self.0.next.get() + 1;
        self.0.next.set(id);
        self.0.slots.borrow_mut().insert(id, (Persistent::save(ctx, resolve), Persistent::save(ctx, reject)));
        Ok((promise, Completer { id, inbox: Some(self.0.inbox.clone()) }))
    }
}

/// Pins a native closure's signature to every `'js`, which closure inference can't express.
pub fn host_fn<F>(f: F) -> F
where
    F: for<'js> Fn(Ctx<'js>, Rest<Value<'js>>) -> rquickjs::Result<Value<'js>> + 'static,
{
    f
}

type Job = Box<dyn FnOnce() + Send>;

fn pool() -> &'static Mutex<Sender<Job>> {
    static POOL: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();
    POOL.get_or_init(|| {
        let (tx, rx) = channel::<Job>();
        let rx = Arc::new(Mutex::new(rx));
        for i in 0..4 {
            let rx = rx.clone();
            std::thread::Builder::new()
                .name(format!("rune-effect-io-{i}"))
                .spawn(move || {
                    while let Some(job) = next_job(&rx) {
                        job();
                    }
                })
                .expect("worker thread");
        }
        Mutex::new(tx)
    })
}

// The lock is released before the job runs.
fn next_job(rx: &Mutex<Receiver<Job>>) -> Option<Job> {
    rx.lock().unwrap().recv().ok()
}

/// Runs `job` on the shared I/O workers.
pub fn spawn_blocking(job: impl FnOnce() + Send + 'static) {
    let _ = pool().lock().unwrap().send(Box::new(job));
}

impl AsyncHandle {
    /// A JS function whose call checks its arguments on the UI thread (`start`), runs the job
    /// it returns on a worker, and resolves with the job's result.
    pub fn blocking<'js, S, J>(&self, ctx: &Ctx<'js>, start: S) -> rquickjs::Result<Function<'js>>
    where
        S: Fn(Vec<Data>) -> Result<J, String> + 'static,
        J: FnOnce() -> Result<Data, String> + Send + 'static,
    {
        let handle = self.clone();
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let args = args.0.iter().map(Data::from_js).collect();
                let job = start(args).map_err(|e| Exception::throw_type(&ctx, &e))?;
                let (promise, done) = handle.promise(&ctx)?;
                spawn_blocking(move || done.settle(job()));
                Ok(promise.into_value())
            }),
        )
    }
}
