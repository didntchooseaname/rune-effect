use crate::tests::{js, rect, runtime, settle};

fn count(rt: &rune::Runtime<crate::EffectUi>, event: &str) -> usize {
    js(rt, &format!("log.filter((e) => e.event === {event:?}).length")).parse().expect("a count")
}

#[test]
fn a_live_value_moves_an_element_without_a_new_view() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "box", w: 40, h: 40 }, ["press"]);
        r.live(1, P.translate, [0, 0]);
        r.register((id, event, payload) => {
          log.push({ id, event, payload });
          if (event === "press") { r.live(1, P.translate, [30, 0]); r.commit() }
          return 1
        });"#,
    );
    rt.check_live_only(false);
    let before = rect(&rt, "box");
    let views = rt.stats.rebuilds;
    let (x, y) = rt.find("box").expect("box");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(count(&rt, "press"), 1);
    assert_eq!(rt.stats.rebuilds, views, "the press moved a live value only");
    let (moved, _) = rt.find("box").expect("box");
    assert_eq!(moved, x + 30.0, "{before:?}");
}

/// A list of 1,000 rows whose app draws the rows `rows` asks for, and a button that jumps to row 500.
const LIST: &str = r#"
el(1, "scroll", 0, { id: "viewport", w: 200, h: 100 }, []);
el(2, "col", 1, { id: "list", virtual: { count: 1000, size: 20, overscan: 2 } }, ["rows"]);
el(3, "view", 0, { id: "jump", w: 40, h: 20 }, ["press"]);
globalThis.held = [];
let next = 100;
r.register((id, event, payload) => {
  log.push({ id, event, payload });
  if (event === "press") r.scrollToItem(2, 500, "start", false);
  if (event !== "rows") return 1;
  for (const n of held) r.remove(n);
  held = [];
  for (let i = payload.start; i < payload.end; i++) {
    const n = next++;
    r.create(n, T.row);
    r.prop(n, P.index, i);
    r.prop(n, P.id, "row-" + i);
    r.prop(n, P.h, 20);
    r.insert(2, n, -1);
    held.push(n);
  }
  r.commit();
  return 1;
});
"#;

fn settled(body: &str) -> rune::Runtime<crate::EffectUi> {
    let mut rt = runtime(body);
    for _ in 0..4 {
        settle(&mut rt);
    }
    rt
}

#[test]
fn a_virtual_list_asks_for_rows_only_when_the_ones_it_needs_move() {
    let mut rt = settled(LIST);
    assert!(count(&rt, "rows") >= 1, "it asked for its first rows");
    assert!(rt.find("row-0").is_some() && rt.find("row-60").is_none());
    let asked = count(&rt, "rows");
    let (x, y) = rt.find("viewport").expect("viewport");
    rt.wheel(x, y, -6.0);
    settle(&mut rt);
    assert_eq!(js(&rt, "log.at(-1).payload.start"), "0", "the rows it holds still cover a small scroll");
    assert!(count(&rt, "rows") <= asked + 2, "a small scroll reports what shows, at most");
    for _ in 0..30 {
        rt.wheel(x, y, -200.0);
        settle(&mut rt);
    }
    let first: f64 = js(&rt, "log.at(-1).payload.first").parse().expect("first");
    assert!(first > 40.0, "scrolled to {first}");
    assert!(rt.find("row-0").is_none(), "rows far above are dropped");
    assert!(rt.find(&format!("row-{first}")).is_some(), "row {first} is drawn");
    let held: usize = js(&rt, "held.length").parse().expect("held");
    assert!(held < 40, "it holds a window of rows: {held}");
}

#[test]
fn a_virtual_list_scrolls_to_a_row_it_has_not_drawn() {
    let mut rt = settled(LIST);
    let (x, y) = rt.find("jump").expect("jump");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    for _ in 0..4 {
        settle(&mut rt);
    }
    let top = rect(&rt, "viewport")[1];
    assert_eq!(js(&rt, "log.at(-1).payload.first"), "500");
    assert!((rect(&rt, "row-500")[1] - top).abs() < 1.0, "row 500 sits at the top");
}

fn first_offset(rt: &rune::Runtime<crate::EffectUi>) -> f64 {
    js(rt, &crate::tests::last("rows", "firstOffset")).parse().expect("firstOffset")
}

#[test]
fn a_virtual_list_says_how_far_into_its_first_row_it_starts() {
    let mut rt = settled(LIST);
    assert_eq!(first_offset(&rt), 0.0);
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>("globalThis.__rune.scrollTo(1, 0, 55, false)")).expect("scrolls");
    for _ in 0..4 {
        settle(&mut rt);
    }
    assert_eq!(js(&rt, &crate::tests::last("rows", "first")), "2");
    assert!((first_offset(&rt) - 15.0).abs() < 0.5, "15 points into row 2: {}", first_offset(&rt));
}

#[test]
fn a_virtual_list_scrolls_to_a_place_inside_a_row() {
    let mut rt = settled(&LIST.replace(r#"scrollToItem(2, 500, "start", false)"#, r#"scrollToItem(2, 500, "start", false, 7)"#));
    let (x, y) = rt.find("jump").expect("jump");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    for _ in 0..4 {
        settle(&mut rt);
    }
    let top = rect(&rt, "viewport")[1];
    assert!((rect(&rt, "row-500")[1] - (top - 7.0)).abs() < 1.0, "row 500 starts 7 points above the viewport");
    assert_eq!(js(&rt, &crate::tests::last("rows", "first")), "500");
    assert!((first_offset(&rt) - 7.0).abs() < 0.5, "{}", first_offset(&rt));
}

#[test]
fn a_slider_gesture_reports_steps_not_moves() {
    let mut rt = runtime(r#"el(1, "row", 0, { id: "control", w: 100, h: 20, gesture: { axis: "x", steps: 10 } }, ["drag"]);"#);
    let [x, y, _, h] = rect(&rt, "control");
    let y = y + h / 2.0;
    rt.pointer_down(x + 1.0, y);
    rt.frame(1.0 / 60.0);
    for i in 1..=50 {
        rt.pointer_move(x + 1.0 + i as f32, y);
        rt.frame(1.0 / 60.0);
    }
    rt.pointer_up(x + 51.0, y);
    settle(&mut rt);
    let moves: usize = js(&rt, "log.filter((e) => e.payload?.phase === 'move').length").parse().expect("moves");
    assert!((4..=6).contains(&moves), "five steps crossed: {moves} moves reported");
    assert_eq!(js(&rt, "log.at(-1).payload.phase"), "up");
}

#[test]
fn a_slider_drags_from_its_thumb() {
    let mut rt = runtime(
        r#"el(1, "row", 0, { id: "control", w: 100, h: 20, gesture: { axis: "x", steps: 10 } }, ["drag"]);
        el(2, "view", 1, { id: "thumb", w: 16, h: 16, role: "slider", focusable: true, range: [0, 0, 10] }, ["step", "setvalue", "focus", "blur"]);"#,
    );
    let (x, y) = rt.find("thumb").expect("thumb");
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    for i in 1..=10 {
        rt.pointer_move(x + i as f32 * 5.0, y);
        rt.frame(1.0 / 60.0);
    }
    rt.pointer_up(x + 50.0, y);
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'drag').map((e) => e.payload.phase).at(0)"), "down");
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'drag').at(-1).payload.phase"), "up");
}

#[test]
fn a_followed_panel_moves_with_the_pointer_and_reports_its_start_and_end() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "panel", w: 100, h: 100, gesture: { axis: "y", follow: [0, 60] } }, ["drag"]);"#);
    rt.check_live_only(false);
    let (x, y) = rt.find("panel").expect("panel");
    rt.pointer_down(x, y);
    rt.frame(1.0 / 60.0);
    for i in 1..=20 {
        rt.pointer_move(x, y + i as f32 * 5.0);
        rt.frame(1.0 / 60.0);
    }
    let (_, moved) = rt.find("panel").expect("panel");
    assert_eq!(moved, y + 60.0, "it follows the pointer as far as it may");
    rt.pointer_up(x, y + 100.0);
    settle(&mut rt);
    let phases = js(&rt, "log.map((e) => e.payload.phase).join(' ')");
    assert_eq!(phases, "down move up");
    assert_eq!(rt.find("panel").map(|p| p.1), Some(y), "it goes back on release");
}

/// A four-row list whose rows ask for their growth: the second folds on its own spring.
const GROWING: &str = r#"
el(1, "scroll", 0, { id: "viewport", w: 200, h: 200 }, []);
el(2, "col", 1, { id: "list", virtual: { count: 4, size: 20 }, wholeRows: true }, []);
el(3, "col", 2, { id: "row-0", index: 0, h: 20, arrivesWhole: true, rowFace: "message" }, ["growthsettled"]);
el(4, "col", 2, { id: "row-1", index: 1, h: 20, foldGlide: "0.3:0", foldFeather: 6 }, ["growthsettled"]);
el(5, "col", 2, { id: "row-2", index: 2, h: 20, streaming: true }, []);
el(6, "col", 2, { id: "row-3", index: 3, h: 20 }, []);
"#;

#[test]
fn growth_rows_take_their_rows_props_and_land() {
    let mut rt = settled(GROWING);
    assert_eq!(rect(&rt, "row-1")[3], 20.0);
    let grow = format!("__rune.prop(4, {}, 80); __rune.commit();", crate::protocol::Prop::H as u16);
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(grow)).expect("grows");
    for _ in 0..120 {
        rt.frame(1.0 / 60.0);
    }
    settle(&mut rt);
    assert_eq!(rect(&rt, "row-1")[3], 80.0, "the fold landed");
    assert!(rect(&rt, "row-2")[1] >= rect(&rt, "row-1")[1] + 20.0, "the rows keep their order");
    let bad = |p: crate::protocol::Prop, v: rune_effect_js::Data| assert!(crate::style::check(p, &v).is_err(), "{} took {v:?}", p.name());
    bad(crate::protocol::Prop::FoldGlide, rune_effect_js::Data::str("slow"));
    bad(crate::protocol::Prop::FoldFeather, rune_effect_js::Data::Num(-1.0));
    bad(crate::protocol::Prop::RowFace, rune_effect_js::Data::str(""));
}

/// Two sections of 50 by 40 tiles in a 200 point wide grid, each after a full-width header.
const SECTIONS: &str = r#"
el(1, "scroll", 0, { id: "viewport", w: 200, h: 300 }, []);
el(2, "col", 1, { id: "grid", w: 200, virtual: { count: 0, size: 40, grid: { cell: [50, 40], sections: [{ count: 6, headerHeight: 20 }, { count: 3, headerHeight: 20, sticky: true }] } } }, ["rows"]);
for (let i = 0; i < 11; i++) {
  const header = i === 0 || i === 7;
  el(10 + i, "view", 2, { id: "item-" + i, index: i, w: header ? 200 : 50, h: header ? 20 : 40 }, []);
}
"#;

#[test]
fn a_virtual_grid_wraps_its_tiles_under_each_section_header() {
    let rt = settled(SECTIONS);
    let at = |i: usize| rect(&rt, &format!("item-{i}"));
    assert_eq!(at(2)[0] - at(1)[0], 50.0, "tiles sit side by side");
    assert_eq!((at(1)[1] - at(0)[1], at(4)[1]), (20.0, at(1)[1]), "the first row holds four tiles under the header");
    assert_eq!((at(5)[0], at(5)[1] - at(1)[1]), (at(1)[0], 40.0), "the fifth tile wraps");
    assert_eq!(at(7)[1] - at(5)[1], 40.0, "the next header starts a row of its own");
    assert_eq!((at(8)[0], at(8)[1] - at(7)[1]), (at(0)[0], 20.0), "its tiles start under it");
    assert_eq!(js(&rt, &crate::tests::last("rows", "last")), "10", "rows counts headers and tiles as items");
}

#[test]
fn the_engine_collects_once_the_app_has_been_idle() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "box", w: 40, h: 40 }, []);"#);
    assert!(rt.state.engine().gc_deadline().is_some(), "the entries so far owe a collection");
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
    assert!(rt.state.engine().gc_deadline().is_some(), "it waits while one frame is drawn after another");
    rt.frame(0.2);
    assert_eq!(rt.state.engine().gc_deadline(), None, "Rune woke the app to collect once it was idle");
}
