use std::io;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::rc::Rc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};

use rune_effect_js::rquickjs::{self, Ctx, Exception, Function, Object};
use rune_effect_js::{AsyncHandle, Completer, Data, host_fn};

use crate::mailbox::Mailbox;
use crate::streams::{Entry, Streams, WriteCmd, read_into, write_loop};
use crate::{Args, bad_argument, io_error, pairs, spawn_thread, strings, sync_fn};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Io {
    Pipe,
    Inherit,
    Ignore,
}

#[derive(Debug)]
pub(crate) struct Spec {
    pub(crate) command: String,
    pub(crate) args: Vec<String>,
    pub(crate) cwd: Option<String>,
    pub(crate) env: Option<Vec<(String, String)>>,
    pub(crate) stdio: [Io; 3],
    pub(crate) group: bool,
}

fn io_of(d: Option<&Data>, what: &str) -> Result<Io, String> {
    match d.and_then(Data::as_str) {
        None | Some("pipe") => Ok(Io::Pipe),
        Some("inherit") => Ok(Io::Inherit),
        Some("ignore") => Ok(Io::Ignore),
        Some(other) => Err(bad_argument(format!("unsupported {what} option {other:?}"))),
    }
}

/// `{ command, args, cwd?, env?: [[name, value]], stdin, stdout, stderr, group }`
pub(crate) fn parse_spec(d: &Data) -> Result<Spec, String> {
    let command = d.get("command").and_then(Data::as_str).ok_or("command must be a string")?.to_owned();
    let args = strings(d.get("args").unwrap_or(&Data::Nil), "args")?;
    for s in std::iter::once(&command).chain(&args) {
        if s.contains('\0') {
            return Err(bad_argument("arguments must not contain NUL characters"));
        }
    }
    let env = match d.get("env") {
        None | Some(Data::Nil) => None,
        Some(e) => Some(pairs(e, "env")?),
    };
    Ok(Spec {
        command,
        args,
        cwd: d.get("cwd").and_then(Data::as_str).map(str::to_owned),
        env,
        stdio: [io_of(d.get("stdin"), "stdin")?, io_of(d.get("stdout"), "stdout")?, io_of(d.get("stderr"), "stderr")?],
        group: d.get("group").and_then(Data::as_bool).unwrap_or(false),
    })
}

fn stdio(io: Io) -> Stdio {
    match io {
        Io::Pipe => Stdio::piped(),
        Io::Inherit => Stdio::inherit(),
        Io::Ignore => Stdio::null(),
    }
}

fn command(spec: &Spec) -> Command {
    let mut cmd = Command::new(&spec.command);
    cmd.args(&spec.args);
    if let Some(cwd) = &spec.cwd {
        cmd.current_dir(cwd);
    }
    if let Some(env) = &spec.env {
        cmd.env_clear();
        cmd.envs(env.iter().map(|(k, v)| (k, v)));
    }
    cmd.stdin(stdio(spec.stdio[0])).stdout(stdio(spec.stdio[1])).stderr(stdio(spec.stdio[2]));
    #[cfg(unix)]
    if spec.group {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(not(unix))]
    let _ = spec.group;
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        use std::os::unix::process::CommandExt;
        let parent = std::process::id();
        // A Rune app ends with `_exit`, past every destructor: the kernel stops the child then.
        // It fires when the spawning thread ends, and `STARTER` never does.
        // SAFETY: prctl(2) and getppid(2) are async-signal-safe.
        unsafe {
            cmd.pre_exec(move || {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM) != 0 {
                    return Err(io::Error::last_os_error());
                }
                if libc::getppid() as u32 != parent {
                    return Err(io::Error::from_raw_os_error(libc::ESRCH));
                }
                Ok(())
            });
        }
    }
    cmd
}

#[cfg(unix)]
const SIGNALS: &[(&str, i32)] = &[
    ("SIGABRT", libc::SIGABRT),
    ("SIGALRM", libc::SIGALRM),
    ("SIGBUS", libc::SIGBUS),
    ("SIGCHLD", libc::SIGCHLD),
    ("SIGCONT", libc::SIGCONT),
    ("SIGFPE", libc::SIGFPE),
    ("SIGHUP", libc::SIGHUP),
    ("SIGILL", libc::SIGILL),
    ("SIGINT", libc::SIGINT),
    ("SIGIO", libc::SIGIO),
    ("SIGIOT", libc::SIGIOT),
    ("SIGKILL", libc::SIGKILL),
    ("SIGPIPE", libc::SIGPIPE),
    ("SIGPROF", libc::SIGPROF),
    ("SIGQUIT", libc::SIGQUIT),
    ("SIGSEGV", libc::SIGSEGV),
    ("SIGSTOP", libc::SIGSTOP),
    ("SIGSYS", libc::SIGSYS),
    ("SIGTERM", libc::SIGTERM),
    ("SIGTRAP", libc::SIGTRAP),
    ("SIGTSTP", libc::SIGTSTP),
    ("SIGTTIN", libc::SIGTTIN),
    ("SIGTTOU", libc::SIGTTOU),
    ("SIGURG", libc::SIGURG),
    ("SIGUSR1", libc::SIGUSR1),
    ("SIGUSR2", libc::SIGUSR2),
    ("SIGVTALRM", libc::SIGVTALRM),
    ("SIGWINCH", libc::SIGWINCH),
    ("SIGXCPU", libc::SIGXCPU),
    ("SIGXFSZ", libc::SIGXFSZ),
    #[cfg(any(target_os = "linux", target_os = "android"))]
    ("SIGPOLL", libc::SIGPOLL),
    #[cfg(any(target_os = "linux", target_os = "android"))]
    ("SIGPWR", libc::SIGPWR),
    #[cfg(any(target_os = "linux", target_os = "android"))]
    ("SIGSTKFLT", libc::SIGSTKFLT),
    #[cfg(any(target_os = "macos", target_os = "ios", target_os = "freebsd"))]
    ("SIGEMT", libc::SIGEMT),
    #[cfg(any(target_os = "macos", target_os = "ios", target_os = "freebsd"))]
    ("SIGINFO", libc::SIGINFO),
];

#[cfg(unix)]
pub(crate) fn signal_number(name: &str) -> Option<i32> {
    SIGNALS.iter().find(|(n, _)| *n == name).map(|(_, s)| *s)
}

#[cfg(unix)]
pub(crate) fn signal_name(signal: i32) -> String {
    SIGNALS
        .iter()
        .find(|(n, s)| *s == signal && *n != "SIGIOT")
        .map_or_else(|| format!("SIG{signal}"), |(n, _)| (*n).to_owned())
}

pub(crate) fn exit_data(status: ExitStatus) -> Data {
    if let Some(code) = status.code() {
        return Data::map([("code", Data::Num(f64::from(code)))]);
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(signal) = status.signal() {
            return Data::map([("signal", Data::Str(signal_name(signal).into()))]);
        }
    }
    Data::map([("code", Data::Num(-1.0))])
}

#[cfg(unix)]
fn watch(mut child: Child, exit: Completer, running: Running) -> Result<(), String> {
    spawn_thread("wait", move || {
        let pid = child.id();
        // Waits without reaping, so the pid can't be reused before it leaves `running`.
        // SAFETY: waitid(2) writes into a zeroed siginfo_t that outlives the call.
        let mut info: libc::siginfo_t = unsafe { std::mem::zeroed() };
        while unsafe { libc::waitid(libc::P_PID, pid, &raw mut info, libc::WEXITED | libc::WNOWAIT) } != 0 {
            if io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
                break;
            }
        }
        forget(&running, pid);
        exit.settle(child.wait().map(exit_data).map_err(|e| io_error(&e)));
    })
}

fn forget(running: &Running, pid: u32) {
    locked(running).running.retain(|&(p, _)| p != pid);
}

/// Sends `signal` to the process, or to its process group. Signal `"0"` only probes.
#[cfg(unix)]
fn kill(pid: u32, signal: &str, group: bool) -> Result<(), String> {
    let sig = if signal == "0" {
        0
    } else {
        signal_number(signal).ok_or_else(|| bad_argument(format!("unknown signal {signal}")))?
    };
    let pid = i32::try_from(pid).map_err(|_| bad_argument("pid out of range"))?;
    // SAFETY: kill(2) takes plain integers.
    if unsafe { libc::kill(if group { -pid } else { pid }, sig) } == 0 {
        Ok(())
    } else {
        Err(io_error(&io::Error::last_os_error()))
    }
}

#[cfg(not(unix))]
mod children {
    use std::collections::HashMap;
    use std::process::Child;
    use std::sync::{Arc, Mutex, OnceLock};

    pub(super) type Shared = Arc<Mutex<Child>>;

    pub(super) fn all() -> &'static Mutex<HashMap<u32, Shared>> {
        static CHILDREN: OnceLock<Mutex<HashMap<u32, Shared>>> = OnceLock::new();
        CHILDREN.get_or_init(Default::default)
    }
}

#[cfg(not(unix))]
fn watch(child: Child, exit: Completer, running: Running) -> Result<(), String> {
    let pid = child.id();
    let shared = std::sync::Arc::new(std::sync::Mutex::new(child));
    children::all().lock().unwrap().insert(pid, shared.clone());
    spawn_thread("wait", move || {
        let outcome = loop {
            match shared.lock().unwrap().try_wait() {
                Ok(Some(status)) => break Ok(exit_data(status)),
                Ok(None) => {}
                Err(e) => break Err(io_error(&e)),
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        };
        forget(&running, pid);
        children::all().lock().unwrap().remove(&pid);
        exit.settle(outcome);
    })
}

#[cfg(not(unix))]
fn kill(pid: u32, signal: &str, _group: bool) -> Result<(), String> {
    let child = children::all().lock().unwrap().get(&pid).cloned();
    match child {
        Some(_) if signal == "0" => Ok(()),
        Some(child) => child.lock().unwrap().kill().map_err(|e| io_error(&e)),
        None => Err(io_error(&io::Error::from(io::ErrorKind::NotFound))),
    }
}

/// The processes an engine started that have not exited, by pid and whether each leads a group.
#[derive(Default)]
struct Started {
    running: Vec<(u32, bool)>,
    /// The engine is gone: what starts from now on stops at once.
    gone: bool,
}

type Running = Arc<Mutex<Started>>;

fn locked(running: &Running) -> MutexGuard<'_, Started> {
    running.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What an engine started. It goes with the engine's `spawn` native and stops what is left: the
/// scopes that would have killed them never close once the engine is gone (a reload, a closed
/// window, the end of a test).
#[derive(Default)]
struct Owned(Running);

impl Drop for Owned {
    fn drop(&mut self) {
        // Held while signalling: a child that exits now stays a zombie, its pid not reusable.
        let mut started = locked(&self.0);
        started.gone = true;
        for &(pid, group) in &started.running {
            let _ = kill(pid, "SIGTERM", group);
        }
    }
}

type Job = Box<dyn FnOnce() + Send>;

/// The thread that starts every engine's processes, as long as the app runs. `fork` copies the page
/// tables of the whole app, waits for the child to `exec`, and then each process needs its own
/// threads: milliseconds the engine's thread, which draws, doesn't have.
static STARTER: LazyLock<Result<Sender<Job>, String>> = LazyLock::new(|| {
    let (tx, rx) = channel::<Job>();
    spawn_thread("start", move || {
        for job in rx {
            // The kernel would stop every child with this thread.
            drop(std::panic::catch_unwind(std::panic::AssertUnwindSafe(job)));
        }
    })?;
    Ok(tx)
});

/// The ends of a process's pipes that its engine already holds.
struct Pipes {
    stdin: Option<Receiver<WriteCmd>>,
    outputs: [(&'static str, Option<Arc<Mailbox>>); 2],
}

/// Starts a process, on `STARTER`, and gives its pid.
fn start(spec: &Spec, pipes: Pipes, exit: Completer, running: &Running) -> Result<u32, String> {
    let mut child = command(spec).spawn().map_err(|e| io_error(&e))?;
    let pid = child.id();
    if let (Some(stdin), Some(commands)) = (child.stdin.take(), pipes.stdin) {
        spawn_thread("stdin", move || write_loop(&commands, stdin, drop))?;
    }
    let sources = [
        child.stdout.take().map(|r| Box::new(r) as Box<dyn io::Read + Send>),
        child.stderr.take().map(|r| Box::new(r) as Box<dyn io::Read + Send>),
    ];
    for (source, (name, mailbox)) in sources.into_iter().zip(pipes.outputs) {
        if let (Some(source), Some(mailbox)) = (source, mailbox) {
            read_into(name, source, mailbox)?;
        }
    }
    let mut started = locked(running);
    started.running.push((pid, spec.group));
    if started.gone {
        let _ = kill(pid, "SIGTERM", spec.group);
    }
    drop(started);
    watch(child, exit, running.clone())?;
    Ok(pid)
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    handle: &AsyncHandle,
    streams: &Rc<Streams>,
) -> rquickjs::Result<Object<'js>> {
    let o = Object::new(ctx.clone())?;
    let (h, s) = (handle.clone(), streams.clone());
    let owned = Owned::default();
    // spawn(spec) -> { pid: Promise, stdin?, stdout?, stderr?, exit: Promise<{ code } | { signal }> }
    o.set(
        "spawn",
        Function::new(
            ctx.clone(),
            host_fn(move |ctx, args| {
                let spec = parse_spec(args.0.first().map(Data::from_js).as_ref().unwrap_or(&Data::Nil))
                    .map_err(|e| Exception::throw_type(&ctx, &e))?;
                let starter = STARTER.as_ref().map_err(|e| Exception::throw_message(&ctx, e))?;
                let out = Object::new(ctx.clone())?;
                let mut pipes = Pipes { stdin: None, outputs: [("stdout", None), ("stderr", None)] };
                if spec.stdio[0] == Io::Pipe {
                    let (tx, commands) = channel();
                    pipes.stdin = Some(commands);
                    out.set("stdin", s.add(Entry::writer(tx)))?;
                }
                for ((name, mailbox), _) in pipes.outputs.iter_mut().zip(&spec.stdio[1..]).filter(|(_, io)| **io == Io::Pipe) {
                    let mailbox = mailbox.insert(Mailbox::new(16));
                    out.set(*name, s.add(Entry::reader(mailbox.clone())))?;
                }
                let (pid, started) = h.promise(&ctx)?;
                let (promise, exit) = h.promise(&ctx)?;
                let running = owned.0.clone();
                let job = move || started.settle(start(&spec, pipes, exit, &running).map(|pid| Data::Num(f64::from(pid))));
                starter.send(Box::new(job)).map_err(|_| Exception::throw_message(&ctx, "the thread that starts processes is gone"))?;
                out.set("pid", pid)?;
                out.set("exit", promise)?;
                Ok(out.into_value())
            }),
        )?,
    )?;
    o.set(
        "kill",
        sync_fn(ctx, |a: Args| {
            let pid = u32::try_from(a.uint(0, "pid")?).map_err(|_| bad_argument("pid out of range"))?;
            kill(pid, &a.str(1, "signal")?, a.flag(2)).map(|()| Data::Nil)
        })?,
    )?;
    Ok(o)
}

#[cfg(test)]
#[path = "process_tests.rs"]
mod tests;
