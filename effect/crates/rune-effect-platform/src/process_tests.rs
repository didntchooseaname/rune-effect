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
