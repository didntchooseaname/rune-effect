use rune::{Key, KeyEvent, Mods, WheelEvent};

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

#[test]
fn keyboard_focus_moves_through_link_spans() {
    let mut rt = runtime(
        r#"el(1, "text", 0, { id: "line", w: 300 }, []);
        r.createText(2, "Read the "); r.insert(1, 2, -1);
        el(3, "span", 1, { id: "docs", href: "https://example.com/docs" }, ["focus", "blur"]);
        r.createText(4, "docs"); r.insert(3, 4, -1);
        r.createText(5, " or the "); r.insert(1, 5, -1);
        el(6, "span", 1, { id: "faq", href: "https://example.com/faq" }, ["focus", "blur"]);
        r.createText(7, "faq"); r.insert(6, 7, -1);"#,
    );
    let tab = |rt: &mut rune::Runtime<crate::EffectUi>| {
        rt.key(KeyEvent { key: Key::Tab, mods: Mods::default() });
        settle(rt);
    };
    let latest = |rt: &rune::Runtime<crate::EffectUi>, event: &str| js(rt, &format!("log.filter((e) => e.event === {event:?}).at(-1)?.id"));
    tab(&mut rt);
    assert_eq!(latest(&rt, "focus"), "3");
    assert_eq!(js(&rt, &format!("{} > 0", last("focus", "width"))), "true", "with the rect of the link's line");
    tab(&mut rt);
    assert_eq!(latest(&rt, "blur"), "3");
    assert_eq!(latest(&rt, "focus"), "6");
    assert_eq!(count(&rt, "focus"), "2");
}

#[test]
fn intersection_reports_crossing_its_thresholds_inside_a_root() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 100, h: 100 }, []);
        el(2, "view", 1, { id: "filler", w: 100, h: 300 }, []);
        el(3, "view", 1, { id: "end", w: 100, h: 40, intersection: { root: "list", margin: 0, thresholds: [0, 1] } }, ["intersection"]);"#,
    );
    assert_eq!(js(&rt, &last("intersection", "intersecting")), "undefined", "off screen at first, and silent");
    let (x, y) = rt.find("list").expect("list");
    for _ in 0..30 {
        rt.wheel(x, y, -100.0);
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(js(&rt, &last("intersection", "intersecting")), "true");
    assert_eq!(js(&rt, &format!("{} > 0.99", last("intersection", "ratio"))), "true");
    assert_eq!(js(&rt, &last("intersection", "target.height")), "40");
}

#[test]
fn a_wheel_handler_hears_deltas_and_preventing_one_keeps_the_view_still() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 100, h: 100 }, ["scroll"]);
        el(2, "view", 1, { id: "pad", w: 100, h: 400 }, ["wheel"]);
        globalThis.hold = false;
        r.register((id, event, payload) => { log.push({ id, event, payload }); return event === "wheel" && hold ? 3 : 1 });"#,
    );
    let (x, y) = rt.find("list").expect("list");
    let wheel = |rt: &mut rune::Runtime<crate::EffectUi>| {
        rt.wheel_event(WheelEvent::new(0.0, -40.0).at(x, y));
        for _ in 0..30 {
            rt.frame(1.0 / 60.0);
        }
        settle(rt);
    };
    wheel(&mut rt);
    assert_eq!(js(&rt, &last("wheel", "dy")), "-40");
    assert_eq!(js(&rt, &last("wheel", "phase")), "moved");
    let scrolled = js(&rt, &last("scroll", "y"));
    assert!(scrolled.parse::<f32>().is_ok_and(|y| y > 0.0), "a wheel left alone scrolls the view: {scrolled}");
    js(&rt, "globalThis.hold = true");
    wheel(&mut rt);
    assert_eq!(count(&rt, "wheel"), "2");
    assert_eq!(js(&rt, &last("scroll", "y")), scrolled, "the handler took the wheel");
}

#[test]
fn dropped_text_reaches_an_element_that_asks_for_it() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "words", w: 200, h: 100, dropText: true }, ["drop"]);
        el(2, "view", 0, { id: "files", w: 200, h: 100 }, ["drop"]);"#,
    );
    let at = rt.find("words");
    rt.drop_text("hello", at);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("drop", "text")), "hello");
    assert_eq!(js(&rt, &last("drop", "paths.length")), "0");
    let at = rt.find("files");
    rt.drop_text("ignored", at);
    settle(&mut rt);
    assert_eq!(count(&rt, "drop"), "1", "an element without dropText takes files only");
}
