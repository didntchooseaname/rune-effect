use std::thread;
use std::time::Duration;

use rune_effect_js::rquickjs::Array;
use rune_effect_js::{ClockMode, Engine, EngineOptions};

use super::*;
use crate::mailbox::Mailbox;

fn engine() -> Engine {
    Engine::new(EngineOptions { clock: ClockMode::Manual, ..Default::default() }).unwrap()
}

/// Pulls `n` times from `mailbox` and returns the settled values as JSON.
fn pull(e: &Engine, mailbox: &Mailbox, n: usize) -> String {
    let handle = e.async_handle();
    e.enter(|ctx| {
        let promises = Array::new(ctx.clone())?;
        for i in 0..n {
            let (promise, done) = handle.promise(ctx)?;
            mailbox.pull(done);
            promises.set(i, promise)?;
        }
        ctx.globals().set("pending", promises)?;
        ctx.eval::<(), _>(
            "globalThis.got = undefined; Promise.allSettled(pending).then((r) => { got = r.map((x) => x.status === 'fulfilled' ? x.value ?? null : 'error:' + x.reason.message) })",
        )
    })
    .unwrap();
    e.run_until_idle(0.0).unwrap();
    e.enter(|ctx| ctx.eval::<String, _>("JSON.stringify(got)")).unwrap()
}

#[test]
fn io_errors_map_to_system_error_tags() {
    use std::io::{Error, ErrorKind};
    assert_eq!(error_tag(&Error::from(ErrorKind::NotFound)), "NotFound");
    assert_eq!(error_tag(&Error::from(ErrorKind::PermissionDenied)), "PermissionDenied");
    assert_eq!(error_tag(&Error::from(ErrorKind::AlreadyExists)), "AlreadyExists");
    assert_eq!(error_tag(&Error::from(ErrorKind::DirectoryNotEmpty)), "DirectoryNotEmpty");
    assert_eq!(error_tag(&Error::from(ErrorKind::InvalidInput)), "BadArgument");
    assert_eq!(error_tag(&Error::other("x")), "Unknown");
    #[cfg(unix)]
    assert_eq!(error_tag(&Error::from_raw_os_error(libc::ELOOP)), "BadResource");
    assert!(io_error(&Error::from(ErrorKind::NotFound)).starts_with("NotFound: "));
    assert_eq!(bad_argument("nope"), "BadArgument: nope");
}

#[test]
fn arguments_are_validated() {
    let args = Args(vec![
        Data::str("a"),
        Data::Num(3.0),
        Data::Num(-1.0),
        Data::Num(1.5),
        Data::Bool(true),
        Data::str("text"),
        Data::List(vec![Data::List(vec![Data::str("k"), Data::str("v")])]),
    ]);
    assert_eq!(args.str(0, "x").unwrap(), "a");
    assert!(args.str(1, "x").is_err());
    assert_eq!(args.uint(1, "n").unwrap(), 3);
    assert!(args.uint(2, "n").is_err());
    assert!(args.uint(3, "n").is_err());
    assert_eq!(args.opt_uint(9, "n").unwrap(), None);
    assert!(args.flag(4) && !args.flag(0) && !args.flag(9));
    assert_eq!(&*args.bytes(5, "b").unwrap(), b"text");
    assert!(args.bytes(1, "b").is_err());
    assert_eq!(args.pairs(6, "h").unwrap(), vec![("k".to_owned(), "v".to_owned())]);
    assert!(args.pairs(0, "h").is_err());
    assert!(pairs(&Data::List(vec![Data::List(vec![Data::str("k")])]), "h").is_err());
    assert_eq!(strings(&Data::Nil, "s").unwrap(), Vec::<String>::new());
    assert!(strings(&Data::List(vec![Data::Num(1.0)]), "s").is_err());
}

#[test]
fn tables_hand_out_fresh_ids() {
    let table = Table::<&str>::default();
    let (a, b) = (table.insert("a"), table.insert("b"));
    assert_ne!(a, b);
    assert_eq!(table.with(a, |v| *v).unwrap(), "a");
    assert_eq!(table.remove(a), Some("a"));
    assert!(table.with(a, |v| *v).unwrap_err().starts_with("BadArgument"));
}

#[test]
fn platform_names_follow_node() {
    assert_eq!(sys::platform_name("macos"), "darwin");
    assert_eq!(sys::platform_name("windows"), "win32");
    assert_eq!(sys::platform_name("linux"), "linux");
}

#[test]
fn mailboxes_deliver_in_order_then_end() {
    let e = engine();
    let mailbox = Mailbox::new(4);
    assert!(mailbox.push(Ok(Data::Num(1.0))));
    assert!(mailbox.push(Err("Unknown: broken".into())));
    mailbox.end();
    assert_eq!(pull(&e, &mailbox, 3), r#"[1,"error:Unknown: broken",null]"#);
}

#[test]
fn a_pending_pull_receives_the_next_push() {
    let e = engine();
    let mailbox = Mailbox::new(1);
    let producer = {
        let mailbox = mailbox.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(20));
            (0..3).all(|i| mailbox.push(Ok(Data::Num(f64::from(i))))) && {
                mailbox.end();
                true
            }
        })
    };
    let got: Vec<String> = (0..4).map(|_| pull(&e, &mailbox, 1)).collect();
    assert_eq!(got, ["[0]", "[1]", "[2]", "[null]"]);
    assert!(producer.join().unwrap());
}

#[test]
fn closing_a_mailbox_releases_a_blocked_producer() {
    let mailbox = Mailbox::new(1);
    assert!(mailbox.push(Ok(Data::Nil)));
    let blocked = {
        let mailbox = mailbox.clone();
        thread::spawn(move || mailbox.push(Ok(Data::Nil)))
    };
    thread::sleep(Duration::from_millis(20));
    mailbox.close();
    assert!(!blocked.join().unwrap());
    let e = engine();
    assert_eq!(pull(&e, &mailbox, 1), "[null]");
}

#[test]
fn a_second_concurrent_pull_is_rejected() {
    let e = engine();
    let mailbox = Mailbox::new(1);
    let handle = e.async_handle();
    e.enter(|ctx| {
        let (first, a) = handle.promise(ctx)?;
        let (second, b) = handle.promise(ctx)?;
        mailbox.pull(a);
        mailbox.pull(b);
        ctx.globals().set("first", first)?;
        ctx.globals().set("second", second)?;
        ctx.eval::<(), _>(
            "globalThis.got = []; second.catch((e) => got.push(e.message)); first.then((v) => got.push(v ?? null))",
        )
    })
    .unwrap();
    mailbox.end();
    e.run_until_idle(0.0).unwrap();
    let got: String = e.enter(|ctx| ctx.eval("JSON.stringify(got)")).unwrap();
    assert_eq!(got, r#"["BadArgument: a read is already pending",null]"#);
}
