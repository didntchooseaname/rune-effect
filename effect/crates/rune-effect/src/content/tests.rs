use rune::{Key, KeyEvent, Mods, Runtime};

use crate::EffectUi;
use crate::tests::{js, last, runtime, settle};

/// Calls `__rune.content` and logs its answer as a `content` event, or its failure as `failed`.
pub(crate) fn call(rt: &mut Runtime<EffectUi>, op: &str, id: i32, args: &str) {
    let script = format!(
        "__rune.content({op:?}, {id}, {args}).then((v) => log.push({{ event: 'content', payload: {{ value: JSON.stringify(v ?? null) }} }}), \
         (e) => log.push({{ event: 'failed', payload: {{ value: String(e && e.message || e) }} }}))"
    );
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(script)).expect("calls");
    settle(rt);
    // An answer from a worker lands a poll or two later.
    for _ in 0..200 {
        if js(rt, "log.filter((e) => e.event === 'content' || e.event === 'failed').length") != "0" {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
}

pub(crate) fn answer(rt: &Runtime<EffectUi>) -> String {
    let content = js(rt, &last("content", "value"));
    if content != "undefined" { content } else { format!("failed: {}", js(rt, &last("failed", "value"))) }
}

pub(crate) fn texts(rt: &Runtime<EffectUi>) -> String {
    rt.elements().into_iter().filter_map(|e| e.text.or(e.label)).collect::<Vec<_>>().join("|")
}

pub(crate) fn count(rt: &Runtime<EffectUi>, event: &str) -> String {
    js(rt, &format!("log.filter((e) => e.event === {event:?}).length"))
}

const TABLE: &str = r#"
el(1, "table", 0, {
  id: "people", w: 300, h: 200, label: "People",
  columns: [{ id: "name", title: "Name", sortable: true }, { id: "age", title: "Age", align: "end" }],
  rows: [{ key: "ada", cells: ["Ada", "36"] }, { key: "alan", cells: ["Alan", "41"] }],
}, ["sort", "select", "submit"]);
"#;

#[test]
fn a_table_draws_its_rows_and_reports_sorting_and_selection() {
    let mut rt = runtime(TABLE);
    let drawn = texts(&rt);
    assert!(drawn.contains("Ada") && drawn.contains("Alan") && drawn.contains("Name"), "{drawn}");
    let header = rt.elements().into_iter().find(|e| e.text.as_deref() == Some("Name")).expect("header").rect;
    rt.pointer_down(header[0] + 4.0, header[1] + 4.0);
    rt.pointer_up(header[0] + 4.0, header[1] + 4.0);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("sort", "column")), "name");
    assert_eq!(js(&rt, &last("sort", "direction")), "ascending");
    let alan = rt.elements().into_iter().find(|e| e.text.as_deref() == Some("Alan")).expect("row").rect;
    rt.pointer_down(alan[0] + 4.0, alan[1] + 4.0);
    rt.pointer_up(alan[0] + 4.0, alan[1] + 4.0);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("select", "key")), "alan");
}

const TREE: &str = r#"
el(1, "tree", 0, {
  id: "files", w: 300, h: 200, label: "Files",
  items: [{ key: "src", label: "src", children: [{ key: "src/main.rs", label: "main.rs", icon: "file" }] }, { key: "readme", label: "README" }],
}, ["toggle", "select"]);
"#;

#[test]
fn a_tree_opens_branches_and_reports_them() {
    let mut rt = runtime(TREE);
    assert!(!texts(&rt).contains("main.rs"), "branches start closed");
    let src = rt.elements().into_iter().find(|e| e.text.as_deref() == Some("src")).expect("branch").rect;
    rt.pointer_down(src[0] + 4.0, src[1] + 4.0);
    rt.pointer_up(src[0] + 4.0, src[1] + 4.0);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("toggle", "key")), "src");
    assert_eq!(js(&rt, &last("toggle", "open")), "true");
    assert!(texts(&rt).contains("main.rs"), "{}", texts(&rt));
}

#[test]
fn expanded_keys_open_a_tree_from_the_app() {
    let rt = runtime(&TREE.replace("label: \"Files\",", "label: \"Files\", expandedKeys: [\"src\"],"));
    assert!(texts(&rt).contains("main.rs"), "{}", texts(&rt));
}

#[test]
fn charts_name_their_bands() {
    let rt = runtime(
        r#"el(1, "barChart", 0, { id: "langs", w: 300, label: "Languages", unit: " files", bars: [{ label: "Rust", value: 412 }, { label: "TS", value: 180 }] }, []);
           el(2, "lineChart", 0, { id: "cpu", w: 300, label: "CPU", labels: ["Mon", "Tue"], series: [{ name: "CPU", values: [12, null] }] }, []);"#,
    );
    let a11y = rt.accessibility_json().to_string();
    assert!(a11y.contains("Languages") && a11y.contains("Rust") && a11y.contains("CPU"), "{a11y}");
}

#[test]
fn widgets_draw_their_text_and_hold_their_children() {
    let rt = runtime(
        r#"el(1, "badge", 0, { id: "beta", text: "Beta", variant: "accent" }, []);
           el(2, "keybind", 0, { id: "save", keys: ["Ctrl", "s"] }, []);
           el(3, "progressCircle", 0, { id: "ring", progress: 0.4, label: "Upload" }, []);
           el(4, "card", 0, { id: "card", title: "Card title", description: "Below the title", w: 300 }, []);
           el(5, "text", 4, { id: "inside" }, []);
           r.createText(6, "Inside the card"); r.insert(5, 6, -1);
           el(7, "splitPane", 0, { id: "split", w: 300, h: 100, ratio: 0.3 }, ["setvalue"]);
           el(8, "col", 7, { id: "left" }, []);
           el(9, "col", 7, { id: "right" }, []);
           el(10, "rollingText", 0, { id: "count", text: "42" }, []);"#,
    );
    let drawn = texts(&rt);
    for want in ["Beta", "S", "Card title", "Below the title", "Inside the card", "42"] {
        assert!(drawn.contains(want), "{want} in {drawn}");
    }
    let [l, r] = [crate::tests::rect(&rt, "left"), crate::tests::rect(&rt, "right")];
    assert!(l[2] > 0.0 && r[0] > l[0], "the split holds both: {l:?} {r:?}");
}

#[test]
fn find_folds_case_and_accents_in_utf16_ranges() {
    let mut rt = runtime("");
    call(&mut rt, "find", -1, r#"{ text: "😀 Café and CAFE", query: "cafe" }"#);
    assert_eq!(answer(&rt), "[[3,7],[12,16]]");
}

#[test]
fn an_unknown_call_fails_with_a_reason() {
    let mut rt = runtime("");
    call(&mut rt, "teleport", -1, "{}");
    assert!(answer(&rt).contains("isn't available"), "{}", answer(&rt));
}

#[test]
fn zoom_pan_draws_its_children_and_zooms_on_request() {
    let mut rt = runtime(
        r#"el(1, "zoomPan", 0, { id: "board", w: 200, h: 150, contentSize: [400, 300] }, []);
           el(2, "view", 1, { id: "tile", w: 400, h: 300, fill: "accent" }, []);"#,
    );
    settle(&mut rt);
    assert!(rt.elements().iter().any(|e| e.key.as_deref() == Some("tile")), "the child is drawn");
    call(&mut rt, "zoom", 1, r#"{ action: "in" }"#);
    assert_eq!(answer(&rt), "null");
}

#[test]
fn an_input_takes_the_spellcheck_prop() {
    let mut rt = runtime(r#"el(1, "input", 0, { id: "field", w: 200, h: 30, spellcheck: true }, ["input"]);"#);
    let (x, y) = rt.find("field").expect("field");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.key(KeyEvent { key: Key::Text("teh".into()), mods: Mods::default() });
    settle(&mut rt);
    assert_eq!(js(&rt, &last("input", "value")), "teh");
}

#[test]
fn a_table_follows_rows_the_app_reorders() {
    let mut rt = runtime(TABLE);
    let y = |rt: &Runtime<EffectUi>, name: &str| rt.elements().into_iter().find(|e| e.text.as_deref() == Some(name)).expect(name).rect[1];
    assert!(y(&rt, "Ada") < y(&rt, "Alan"));
    let reorder = format!(
        "__rune.prop(1, {}, [{{ key: 'alan', cells: ['Alan', '41'] }}, {{ key: 'ada', cells: ['Ada', '36'] }}]); __rune.commit()",
        crate::protocol::Prop::Rows as u32
    );
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(reorder)).expect("reorders");
    settle(&mut rt);
    assert!(y(&rt, "Alan") < y(&rt, "Ada"), "rows follow the new order");
}

#[cfg(feature = "kit")]
#[test]
fn content_kits_take_the_text_scale_and_only_the_last_few_are_kept() {
    use std::rc::Rc;

    use super::{ByKit, neutral_kit};
    assert_eq!(crate::style::text_scale(&rune::TextStyle::new(26.0, 400.0)), 2.0);
    assert_eq!(crate::style::text_scale(&rune::TextStyle::new(0.0, 400.0)), 1.0);
    assert_eq!(neutral_kit(true, false, 1.5).ty.ui.size, 19.5);
    assert_eq!(neutral_kit(false, true, 1.0).text_scale(), 1.0);
    let kits = ByKit::default();
    let key = |dark: bool, scale: f32| (dark, false, scale.to_bits());
    let first = kits.get(key(false, 1.0), || neutral_kit(false, false, 1.0));
    assert!(Rc::ptr_eq(&first, &kits.get(key(false, 1.0), || unreachable!("kept"))));
    for i in 0..8 {
        kits.get(key(true, 1.0 + i as f32 / 8.0), || neutral_kit(true, false, 1.0));
    }
    let again = kits.get(key(false, 1.0), || neutral_kit(false, false, 1.0));
    assert!(!Rc::ptr_eq(&first, &again), "the oldest was dropped");
}
