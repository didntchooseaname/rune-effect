use super::*;

fn spec(fields: Vec<(&'static str, Data)>) -> Data {
    Data::map(fields)
}

#[test]
fn specs_parse_with_defaults() {
    let s = parse_spec(&spec(vec![("command", Data::str("echo"))])).unwrap();
    assert_eq!(s.command, "echo");
    assert!(s.args.is_empty() && s.cwd.is_none() && s.env.is_none() && !s.group);
    assert_eq!(s.stdio, [Io::Pipe, Io::Pipe, Io::Pipe]);

    let s = parse_spec(&spec(vec![
        ("command", Data::str("sh")),
        ("args", Data::List(vec![Data::str("-c"), Data::str("true")])),
        ("cwd", Data::str("/")),
        ("env", Data::List(vec![Data::List(vec![Data::str("A"), Data::str("1")])])),
        ("stdin", Data::str("ignore")),
        ("stdout", Data::str("inherit")),
        ("group", Data::Bool(true)),
    ]))
    .unwrap();
    assert_eq!(s.args, ["-c", "true"]);
    assert_eq!(s.cwd.as_deref(), Some("/"));
    assert_eq!(s.env, Some(vec![("A".to_owned(), "1".to_owned())]));
    assert_eq!(s.stdio, [Io::Ignore, Io::Inherit, Io::Pipe]);
    assert!(s.group);
}

#[test]
fn invalid_specs_are_rejected() {
    assert!(parse_spec(&Data::Nil).is_err());
    let nul = spec(vec![("command", Data::str("echo")), ("args", Data::List(vec![Data::str("a\0b")]))]);
    assert!(parse_spec(&nul).unwrap_err().starts_with("BadArgument"));
    let stdio = spec(vec![("command", Data::str("echo")), ("stdout", Data::str("overlapped"))]);
    assert!(parse_spec(&stdio).unwrap_err().contains("stdout"));
    let env = spec(vec![("command", Data::str("echo")), ("env", Data::str("A=1"))]);
    assert!(parse_spec(&env).is_err());
}

#[cfg(unix)]
#[test]
fn signal_names_round_trip() {
    assert_eq!(signal_number("SIGTERM"), Some(libc::SIGTERM));
    assert_eq!(signal_number("SIGKILL"), Some(libc::SIGKILL));
    assert_eq!(signal_number("TERM"), None);
    assert_eq!(signal_name(libc::SIGINT), "SIGINT");
    assert_eq!(signal_name(libc::SIGABRT), "SIGABRT");
    assert_eq!(signal_name(1000), "SIG1000");
    assert!(kill(std::process::id(), "SIGNOPE", false).unwrap_err().starts_with("BadArgument"));
    kill(std::process::id(), "0", false).unwrap();
}

#[cfg(unix)]
#[test]
fn exit_statuses_carry_codes_and_signals() {
    let code = Command::new("sh").args(["-c", "exit 7"]).status().unwrap();
    assert_eq!(exit_data(code), Data::map([("code", Data::Num(7.0))]));
    let signaled = Command::new("sh").args(["-c", "kill -TERM $$"]).status().unwrap();
    assert_eq!(exit_data(signaled), Data::map([("signal", Data::str("SIGTERM"))]));
}

#[cfg(unix)]
#[test]
fn commands_can_get_their_own_process_group() {
    let mut spec = parse_spec(&Data::map([("command", Data::str("cat")), ("group", Data::Bool(true))])).unwrap();
    for group in [true, false] {
        spec.group = group;
        let mut child = command(&spec).spawn().unwrap();
        let pid = child.id() as i32;
        // SAFETY: getpgid(2) takes a plain integer.
        let pgid = unsafe { libc::getpgid(pid) };
        drop(child.stdin.take());
        child.wait().unwrap();
        assert_eq!(pgid == pid, group);
    }
}

/// The pid of the process that `spawn`, a call of the native, starts.
#[cfg(unix)]
fn pid(e: &rune_effect_js::Engine, spawn: &str) -> u32 {
    let handle = e.async_handle();
    e.enter(|ctx| {
        if !ctx.globals().contains_key("__rune_platform")? {
            crate::install(ctx, &handle)?;
        }
        ctx.eval::<(), _>(format!("globalThis.started = 0; {spawn}.pid.then((pid) => {{ globalThis.started = pid }})"))
    })
    .unwrap();
    for _ in 0..500 {
        e.wait_async(std::time::Duration::from_millis(10));
        e.run_completions().unwrap();
        let pid: u32 = e.enter(|ctx| ctx.globals().get("started")).unwrap();
        if pid != 0 {
            return pid;
        }
    }
    panic!("nothing started");
}

#[cfg(unix)]
#[test]
fn a_process_whose_engine_went_before_it_started_stops() {
    let owned = Owned::default();
    let running = owned.0.clone();
    drop(owned);
    let spec = parse_spec(&Data::map([("command", Data::str("sleep")), ("args", Data::List(vec![Data::str("30")]))])).unwrap();
    let e = rune_effect_js::Engine::new(Default::default()).unwrap();
    let handle = e.async_handle();
    let exit = e.enter(|ctx| handle.promise(ctx).map(|(_, exit)| exit)).unwrap();
    start(&spec, Pipes { stdin: None, outputs: [("stdout", None), ("stderr", None)] }, exit, &running).unwrap();
    let start = std::time::Instant::now();
    while !locked(&running).running.is_empty() {
        assert!(start.elapsed() < std::time::Duration::from_secs(5), "it outlived its engine");
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
}

#[cfg(unix)]
#[test]
fn processes_stop_when_their_engine_goes() {
    use std::time::{Duration, Instant};

    use rune_effect_js::{ClockMode, Engine, EngineOptions};

    let alive = |pid: u32| {
        // SAFETY: kill(2) with signal 0 only probes.
        unsafe { libc::kill(pid as i32, 0) == 0 }
    };
    let spawn = |options: &str| format!("__rune_platform.process.spawn({{ stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', {options} }})");
    let e = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
    let [lone, grouped, done] =
        ["command: 'sleep', args: ['30']", "command: 'sleep', args: ['30'], group: true", "command: 'true'"].map(|options| pid(&e, &spawn(options)));
    let start = Instant::now();
    while alive(done) && start.elapsed() < Duration::from_secs(5) {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(alive(lone) && alive(grouped) && !alive(done));
    drop(e);
    while (alive(lone) || alive(grouped)) && start.elapsed() < Duration::from_secs(10) {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(!alive(lone), "a process outlived its engine");
    assert!(!alive(grouped), "a process group outlived its engine");
}

/// Runs this test binary again as a process that starts `sleep 30` and ends with `_exit`, the way
/// a Rune app quits, then checks the sleep went with it.
#[cfg(any(target_os = "linux", target_os = "android"))]
#[test]
fn processes_end_with_a_process_that_exits_at_once() {
    use std::time::{Duration, Instant};

    use rune_effect_js::{ClockMode, Engine, EngineOptions};

    const NAME: &str = "process::tests::processes_end_with_a_process_that_exits_at_once";
    if let Some(out) = std::env::var_os("RUNE_PLATFORM_EXIT_HELPER") {
        let e = Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap();
        let pid = pid(&e, "__rune_platform.process.spawn({ command: 'sleep', args: ['30'], stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', group: true })");
        std::fs::write(out, pid.to_string()).unwrap();
        // SAFETY: ends this helper process at once, as Rune's fast exit does.
        unsafe { libc::_exit(0) }
    }
    let out = std::env::temp_dir().join(format!("rune-platform-exit-{}", std::process::id()));
    let status = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", NAME, "--test-threads=1"])
        .env("RUNE_PLATFORM_EXIT_HELPER", &out)
        .stdout(Stdio::null())
        .status()
        .unwrap();
    assert!(status.success());
    let pid: u32 = std::fs::read_to_string(&out).unwrap().parse().unwrap();
    let _ = std::fs::remove_file(&out);
    let alive = || {
        // SAFETY: kill(2) with signal 0 only probes.
        unsafe { libc::kill(pid as i32, 0) == 0 }
    };
    let start = Instant::now();
    while alive() && start.elapsed() < Duration::from_secs(5) {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(!alive(), "a process outlived the process that started it");
}
