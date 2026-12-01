use rune::Env;

use crate::{App, ClockMode, EffectUi, Options, spec};

fn runtime(bundle: &'static str) -> rune::Runtime<EffectUi> {
    let mut app = App::new("test", (200.0, 100.0), bundle);
    app.options = Options { clock: ClockMode::Manual, ..Options::default() };
    let mut rt = rune::App::new(spec(app)).headless_runtime((200.0, 100.0), Env::new(false, 1.0));
    rt.frame(0.0);
    assert_eq!(rt.state.error(), None);
    rt
}

fn seen(rt: &rune::Runtime<EffectUi>) -> String {
    rt.state.engine().with(|ctx| ctx.eval::<String, _>("seen.join(' ')")).unwrap()
}

#[test]
fn window_events_wait_for_a_listener_that_comes_late() {
    let mut rt = runtime(
        "globalThis.seen = []
         setTimeout(() => __rune.listen((event) => { seen.push(event); return 0 }), 100)",
    );
    assert_eq!(seen(&rt), "");
    for _ in 0..4 {
        rt.frame(0.05);
    }
    assert_eq!(seen(&rt), "resize appearance reducedmotion");
}
