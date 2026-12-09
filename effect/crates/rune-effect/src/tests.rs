use rune::{App, Env, Runtime};

use crate::protocol::{Event, Prop, Tag};
use crate::{ClockMode, EffectUi, Options};

const PNG: [u8; 74] = [
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0, 0, 185, 234, 222, 129,
    0, 0, 0, 17, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 132, 25, 48, 24, 0, 161, 121, 11, 245, 77, 196, 154,
    7, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
];

fn table(names: impl Iterator<Item = &'static str>) -> String {
    let fields: Vec<String> = names.enumerate().map(|(i, n)| format!("{n:?}: {i}")).collect();
    format!("{{ {} }}", fields.join(", "))
}

/// A bundle that drives the bridge directly: `el(id, tag, parent, props, events)` and a log of
/// every dispatched event.
pub(crate) fn bundle(body: &str) -> &'static str {
    let src = format!(
        "const T = {}, P = {}, E = {};\n\
         const r = globalThis.__rune;\n\
         globalThis.log = [];\n\
         r.register((id, event, payload) => {{ log.push({{ id, event, payload }}); return 1 }});\n\
         const el = (id, tag, parent, props, events) => {{\n\
           r.create(id, T[tag]);\n\
           for (const [k, v] of Object.entries(props)) r.prop(id, P[k], v);\n\
           r.events(id, events.reduce((m, e) => m + 2 ** E[e], 0));\n\
           r.insert(parent, id, -1);\n\
         }};\n\
         const png = new Uint8Array([{}]);\n\
         {body}\n\
         r.commit();\n",
        table(Tag::ALL.iter().map(|t| t.name())),
        table(Prop::ALL.iter().map(|p| p.name())),
        table(Event::ALL.iter().map(|e| e.name())),
        PNG.map(|b| b.to_string()).join(","),
    );
    Box::leak(src.into_boxed_str())
}

pub(crate) fn runtime(body: &str) -> Runtime<EffectUi> {
    let mut app = crate::App::new("test", (400.0, 400.0), bundle(body));
    app.options = Options { clock: ClockMode::Manual, ..Options::default() };
    let mut rt = App::new(crate::spec(app)).headless_runtime((400.0, 400.0), Env::new(false, 1.0));
    settle(&mut rt);
    assert_eq!(rt.state.error(), None);
    rt
}

pub(crate) fn settle(rt: &mut Runtime<EffectUi>) {
    rt.frame(0.0);
    for _ in 0..10 {
        rt.frame(1.0 / 60.0);
    }
}

pub(crate) fn js(rt: &Runtime<EffectUi>, expr: &str) -> String {
    rt.state.engine().enter(|ctx| ctx.eval::<String, _>(format!("String({expr})"))).expect("evaluates")
}

pub(crate) fn last(event: &str, field: &str) -> String {
    format!("log.filter((e) => e.event === {event:?}).at(-1)?.payload?.{field}")
}

pub(crate) fn rect(rt: &Runtime<EffectUi>, key: &str) -> [f32; 4] {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`")).rect
}

const SCROLLER: &str = r#"
el(1, "scroll", 0, { id: "list", w: 200, h: 100 }, ["scroll", "layout", "contextmenu"]);
el(2, "col", 1, { w: 200, h: 400 }, []);
"#;

#[test]
fn layout_and_scroll_report_rects_offsets_and_sizes() {
    let mut rt = runtime(SCROLLER);
    assert_eq!(js(&rt, &last("layout", "width")), "200");
    assert_eq!(js(&rt, &last("layout", "height")), "100");
    assert_eq!(js(&rt, &last("scroll", "y")), "0");
    assert_eq!(js(&rt, &last("scroll", "viewportHeight")), "100");
    assert_eq!(js(&rt, &last("scroll", "contentHeight")), "400");
    let before = js(&rt, "log.filter((e) => e.event === 'scroll').length");
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'scroll').length"), before, "an idle viewport reports nothing");
    let (x, y) = rt.find("list").expect("list");
    rt.wheel(x, y, -60.0);
    settle(&mut rt);
    let scrolled: f32 = js(&rt, &last("scroll", "y")).parse().expect("a number");
    assert!(scrolled > 0.0, "scrolled to {scrolled}");
}

#[test]
fn a_secondary_press_reports_its_window_point() {
    let mut rt = runtime(SCROLLER);
    let [x, y, _, _] = rect(&rt, "list");
    rt.secondary_down(x + 10.0, y + 20.0);
    rt.secondary_up(x + 10.0, y + 20.0);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("contextmenu", "x")), (x + 10.0).to_string());
    assert_eq!(js(&rt, &last("contextmenu", "y")), (y + 20.0).to_string());
}

#[test]
fn images_decode_from_bytes_and_report_load() {
    let mut rt = runtime(r#"el(1, "image", 0, { id: "pic", w: 20, h: 30, src: png, fit: "contain" }, ["load"]);"#);
    for _ in 0..200 {
        if js(&rt, &last("load", "status")) != "undefined" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(js(&rt, &last("load", "status")), "loaded");
    assert_eq!(js(&rt, &last("load", "width")), "2");
    assert_eq!(js(&rt, &last("load", "height")), "3");
    assert_eq!(js(&rt, &last("load", "frames")), "1");
    assert_eq!(js(&rt, &last("load", "duration")), "undefined", "a still picture has no loop");
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'load').length"), "1", "reported once");
    assert_eq!(rect(&rt, "pic")[2..], [20.0, 30.0]);
}

#[test]
fn a_missing_file_reports_an_error() {
    let mut rt = runtime(r#"el(1, "image", 0, { id: "pic", w: 20, h: 20, src: "/nonexistent/rune-effect.png" }, ["load"]);"#);
    for _ in 0..200 {
        if js(&rt, &last("load", "status")) != "undefined" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(js(&rt, &last("load", "status")), "error");
}

#[test]
fn dropped_files_reach_the_element_under_them() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "drop", w: 200, h: 100 }, ["drop", "drophover"]);"#);
    let at = rt.find("drop");
    rt.drag_files(vec!["/tmp/a.txt".into()], at);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("drophover", "inside")), "true");
    rt.drop_files(vec!["/tmp/a.txt".into(), "/tmp/b.txt".into()], at);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("drop", "paths.join(',')")), "/tmp/a.txt,/tmp/b.txt");
}

#[test]
fn at_places_a_layered_element_at_a_window_point() {
    let rt = runtime(
        r#"el(1, "col", 0, { w: 100, h: 100, pad: 20 }, []);
        el(2, "view", 1, { id: "pin", layer: true, at: [40, 300], w: 10, h: 10 }, []);"#,
    );
    let [x, y, w, _] = rect(&rt, "pin");
    assert_eq!((x, y, w), (40.0, 300.0, 10.0));
}

#[test]
fn an_input_with_focus_handlers_still_takes_typing() {
    let mut rt = runtime(r#"el(1, "input", 0, { id: "field", w: 200, h: 30 }, ["input", "focus", "blur"]);"#);
    let (x, y) = rt.find("field").expect("field");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'focus').length"), "1");
    rt.key(rune::KeyEvent { key: rune::Key::Text("ab".into()), mods: rune::Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("input", "value")), "ab");
}

#[test]
fn a_non_modal_popup_hears_presses_outside_it() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "other", w: 100, h: 40 }, []);
        el(2, "view", 0, { id: "popup", w: 100, h: 40, activeDescendant: "other" }, ["dismiss"]);"#,
    );
    let (x, y) = rt.find("popup").expect("popup");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'dismiss').length"), "0", "a press inside");
    let (x, y) = rt.find("other").expect("other");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("dismiss", "reason")), "outside");
}

#[test]
fn escape_dismisses_a_non_modal_popup_with_nothing_focused() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "popup", w: 100, h: 40, layer: true }, ["dismiss"]);"#);
    rt.key(rune::KeyEvent { key: rune::Key::Escape, mods: rune::Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("dismiss", "reason")), "escape");
}

#[test]
fn scroll_reports_coalesce_until_the_next_poll() {
    let mut s = crate::scrolls::Scrolls::default();
    let pos = |y: f32| {
        let mut p = rune::ScrollPos::default();
        (p.offset, p.max, p.viewport) = ([0.0, y], [0.0, 300.0], [200.0, 100.0]);
        p
    };
    s.queue(1, &pos(10.0));
    s.queue(1, &pos(20.0));
    s.queue(2, &pos(5.0));
    let taken = s.take();
    assert_eq!(taken.iter().map(|(id, _)| *id).collect::<Vec<_>>(), vec![1, 2]);
    assert_eq!(taken[0].1.get("y"), Some(&rune_effect_js::Data::Num(20.0)));
    s.queue(1, &pos(20.0));
    assert!(s.take().is_empty(), "an unchanged position is not reported again");
}

#[test]
fn a_scroll_with_scroll_x_scrolls_both_ways() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "grid", w: 200, h: 100, scrollX: true }, ["scroll"]);
        el(2, "col", 1, { w: 400, h: 400 }, []);"#,
    );
    assert_eq!(js(&rt, &last("scroll", "contentWidth")), "400");
    let (x, y) = rt.find("grid").expect("grid");
    rt.wheel(x, y, -60.0);
    settle(&mut rt);
    let scrolled: f32 = js(&rt, &last("scroll", "y")).parse().expect("a number");
    assert!(scrolled > 0.0, "the vertical axis scrolls too: {scrolled}");
}

#[test]
fn scroll_to_moves_a_viewport_instantly() {
    let mut rt = runtime(&format!(
        "{SCROLLER}\nel(3, \"row\", 0, {{ id: \"jump\", w: 50, h: 20 }}, [\"press\"]);\n\
         r.register((id, event, payload) => {{ log.push({{ id, event, payload }}); if (event === \"press\") r.scrollTo(2, 0, 120, false); return 1 }});"
    ));
    let (x, y) = rt.find("jump").expect("jump");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("scroll", "y")), "120", "the viewport around node 2 scrolled");
}

#[test]
fn a_layer_coming_in_keeps_a_scrolled_view_where_it_was() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 200, h: 100 }, []);
        el(2, "col", 1, { id: "content", w: 200, h: 400 }, []);
        el(3, "row", 0, { id: "open", w: 50, h: 20 }, ["press"]);
        r.register((id, event) => {
          if (event === "press") { el(4, "view", 0, { id: "popup", layer: true, w: 40, h: 40 }, []); r.commit() }
          return 1
        });"#,
    );
    let (x, y) = rt.find("list").expect("list");
    rt.wheel(x, y, -60.0);
    settle(&mut rt);
    let scrolled = rect(&rt, "content")[1];
    assert!(scrolled < 0.0, "scrolled: {scrolled}");
    let (x, y) = rt.find("open").expect("open");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert!(rt.find("popup").is_some(), "the layer came in");
    assert_eq!(rect(&rt, "content")[1], scrolled);
}

#[test]
fn tab_enters_a_focus_group_on_its_tab_stop() {
    let mut rt = runtime(
        r#"el(1, "row", 0, { id: "group", focusGroup: true, role: "grid" }, []);
        el(2, "view", 1, { id: "a", w: 20, h: 20, focusable: true }, []);
        el(3, "view", 1, { id: "b", w: 20, h: 20, focusable: true, tabStop: true }, []);
        el(4, "view", 1, { id: "c", w: 20, h: 20, focusable: true }, []);"#,
    );
    rt.key(rune::KeyEvent { key: rune::Key::Tab, mods: rune::Mods::default() });
    settle(&mut rt);
    let focused: Vec<_> = rt.elements().into_iter().filter(|e| e.focused).filter_map(|e| e.key).collect();
    assert_eq!(focused, ["b"]);
}

#[test]
fn a_read_only_input_refuses_typing() {
    let mut rt = runtime(r#"el(1, "input", 0, { id: "field", w: 200, h: 30, value: "kept", readOnly: true }, ["input"]);"#);
    let (x, y) = rt.find("field").expect("field");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    rt.key(rune::KeyEvent { key: rune::Key::Text("ab".into()), mods: rune::Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'input').length"), "0");
    assert_eq!(rt.elements().into_iter().find(|e| e.key.as_deref() == Some("field")).and_then(|e| e.text).as_deref(), Some("kept"));
}

mod window_events {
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
        assert_eq!(seen(&rt), "resize appearance reducedmotion keyboard system");
    }
}
