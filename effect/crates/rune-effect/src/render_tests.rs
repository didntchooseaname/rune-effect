use crate::tests::{js, last, rect, runtime, settle};

fn count(rt: &rune::Runtime<crate::EffectUi>, event: &str) -> String {
    js(rt, &format!("log.filter((e) => e.event === {event:?}).length"))
}

fn click(rt: &mut rune::Runtime<crate::EffectUi>, x: f32, y: f32) {
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

#[test]
fn a_background_press_reaches_its_pane_without_making_it_a_button() {
    let mut rt = runtime(
        r#"el(1, "col", 0, { id: "pane", w: 200, h: 100, role: "region", label: "Pane" }, ["backgroundpress"]);
        el(2, "view", 1, { id: "button", w: 40, h: 20 }, ["press"]);"#,
    );
    let pane = rect(&rt, "pane");
    click(&mut rt, pane[0] + 150.0, pane[1] + 80.0);
    assert_eq!(count(&rt, "backgroundpress"), "1");
    let (x, y) = rt.find("button").expect("button");
    click(&mut rt, x, y);
    assert_eq!((count(&rt, "press"), count(&rt, "backgroundpress")), ("1".to_owned(), "1".to_owned()), "the control takes its own press");
    let focusable = rt.elements().into_iter().find(|e| e.key.as_deref() == Some("pane")).is_some_and(|e| e.focusable);
    assert!(!focusable, "a pane takes no focus");
}

#[test]
fn visibility_and_the_bottom_of_a_scroll_view_are_reported() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 100, h: 100, farFromBottom: 50 }, ["atbottom", "farfrombottom"]);
        el(2, "view", 1, { id: "top", w: 100, h: 40 }, ["visible"]);
        el(3, "view", 1, { id: "filler", w: 100, h: 400 }, []);
        el(4, "view", 1, { id: "end", w: 100, h: 40 }, ["visible"]);"#,
    );
    let visible = |rt: &rune::Runtime<crate::EffectUi>, id: u32| js(rt, &format!("log.filter((e) => e.event === 'visible' && e.id === {id}).at(-1)?.payload?.visible"));
    assert_eq!(js(&rt, &last("atbottom", "atBottom")), "false");
    assert_eq!(js(&rt, &last("farfrombottom", "far")), "true");
    assert_eq!(visible(&rt, 2), "true");
    assert_eq!(visible(&rt, 4), "undefined", "it starts off screen and has not shown yet");
    let (x, y) = rt.find("list").expect("list");
    for _ in 0..30 {
        rt.wheel(x, y, -100.0);
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(js(&rt, &last("atbottom", "atBottom")), "true");
    assert_eq!(js(&rt, &last("farfrombottom", "far")), "false");
    assert_eq!(visible(&rt, 4), "true");
    assert_eq!(visible(&rt, 2), "false");
}

#[test]
fn link_spans_hear_the_pointer_and_secondary_presses() {
    let mut rt = runtime(
        r#"el(1, "text", 0, { id: "line", w: 300 }, []);
        r.createText(2, "Read the "); r.insert(1, 2, -1);
        el(3, "span", 1, { id: "docs", href: "https://example.com/" }, ["hover", "contextmenu"]);
        r.createText(4, "docs"); r.insert(3, 4, -1);"#,
    );
    let (x, y) = rt.find("3").expect("the link");
    rt.pointer_move(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("hover", "inside")), "true");
    rt.secondary_down(x, y);
    rt.secondary_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'contextmenu').at(-1)?.id"), "3");
    rt.pointer_move(x, y + 120.0);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("hover", "inside")), "false");
}
