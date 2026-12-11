use crate::content::Entry;
use crate::content::tests::texts;
use crate::tests::{runtime, settle};

fn lines(rt: &rune::Runtime<crate::EffectUi>) -> (usize, String) {
    let Some(Entry::Ansi(a)) = rt.state.content.entries.get(&1) else { panic!("an ansi entry") };
    (a.log.line_count(), a.log.plain_text())
}

#[test]
fn a_log_draws_its_text_without_escapes_and_parses_only_what_it_gained() {
    let mut rt = runtime(r#"el(1, "ansiLog", 0, { id: "out", w: 300, h: 120, source: "\u001b[32mok\u001b[0m build\n" }, []);"#);
    assert!(texts(&rt).contains("build"), "{}", texts(&rt));
    assert!(!texts(&rt).contains("[32m"), "{}", texts(&rt));
    assert_eq!(lines(&rt).1.trim_end(), "ok build");
    let grow = format!(
        "__rune.prop(1, {}, '\\u001b[32mok\\u001b[0m build\\n\\u001b[1;31merror\\u001b[0m: two\\n'); __rune.commit()",
        crate::protocol::Prop::Source as u32
    );
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(grow)).expect("grows");
    settle(&mut rt);
    let (count, text) = lines(&rt);
    assert!(text.contains("ok build\nerror: two"), "{text}");
    assert!(count >= 2, "{count}");
    let replace = format!("__rune.prop(1, {}, 'fresh'); __rune.commit()", crate::protocol::Prop::Source as u32);
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(replace)).expect("replaces");
    settle(&mut rt);
    assert_eq!(lines(&rt).1.trim_end(), "fresh");
}
