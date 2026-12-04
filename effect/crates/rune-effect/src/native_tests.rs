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

#[test]
fn the_engine_collects_once_the_app_has_been_idle() {
    let mut rt = runtime(r#"el(1, "view", 0, { id: "box", w: 40, h: 40 }, []);"#);
    assert!(rt.state.engine().gc_deadline().is_some(), "the entries so far owe a collection");
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(rt.state.engine().gc_deadline(), None, "Rune woke the app to collect once it was idle");
}
