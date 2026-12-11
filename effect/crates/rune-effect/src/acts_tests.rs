use rune_effect_js::Data;

use super::{Act, parse};
use crate::tests::{js, last, rect, runtime, settle};
use crate::tree::Tree;

const LIST: &str = r#"
el(1, "scroll", 0, { id: "list", w: 200, h: 100 }, ["scroll"]);
el(2, "col", 1, { w: 200, h: 1000 }, []);
el(3, "text", 0, { id: "words", w: 300, selectable: true }, []);
r.createText(4, "café au lait"); r.insert(3, 4, -1);
el(5, "view", 0, { id: "button", w: 40, h: 20, focusable: true }, ["focus"]);
"#;

fn act(rt: &mut rune::Runtime<crate::EffectUi>, id: u32, action: &str, arg: &str) {
    let call = format!("globalThis.__rune.act({id}, {action:?}, {arg})");
    rt.state.engine().enter(|ctx| ctx.eval::<(), _>(call)).expect("acts");
    settle(rt);
}

#[test]
fn acts_parse_their_options() {
    let tree = Tree::default();
    assert_eq!(parse(&tree, 0, "scrollPage", &Data::Num(-2.0)), Ok(Act::ScrollPage(-2)));
    assert!(parse(&tree, 0, "scrollPage", &Data::Num(0.5)).is_err());
    assert_eq!(parse(&tree, 0, "scrollToBottom", &Data::map([("smooth", Data::Bool(true))])), Ok(Act::ScrollToBottom { smooth: true }));
    assert!(parse(&tree, 0, "explode", &Data::Nil).is_err());
    assert_eq!(parse(&tree, 0, "releaseStickBottom", &Data::Nil), Ok(Act::ReleaseStickBottom));
    assert_eq!(
        parse(&tree, 0, "scrollCenterUnlessVisible", &Data::map([("within", Data::str("list")), ("smooth", Data::Bool(true))])),
        Ok(Act::ScrollCenterUnlessVisible { within: Some("list".into()), smooth: true })
    );
    assert_eq!(
        parse(&tree, 0, "scrollCenterUnlessVisible", &Data::Nil),
        Ok(Act::ScrollCenterUnlessVisible { within: None, smooth: false })
    );
}

#[test]
fn a_scroll_view_scrolls_to_its_end_and_by_pages() {
    let mut rt = runtime(LIST);
    act(&mut rt, 1, "scrollToBottom", "{}");
    assert_eq!(js(&rt, &last("scroll", "y")), "900");
    act(&mut rt, 1, "scrollPage", "-1");
    let y: f32 = js(&rt, &last("scroll", "y")).parse().expect("a number");
    assert!(y < 900.0, "a page back: {y}");
}

#[test]
fn a_text_selects_by_utf16_range_and_clears() {
    let mut rt = runtime(LIST);
    act(&mut rt, 3, "selectText", "[0, 4]");
    assert_eq!(rt.selected_text().as_deref(), Some("caf\u{e9}"));
    act(&mut rt, 0, "clearSelection", "{}");
    assert_eq!(rt.selected_text(), None);
    act(&mut rt, 3, "selectAll", "{}");
    assert_eq!(rt.selected_text().as_deref(), Some("caf\u{e9} au lait"));
    assert!(rect(&rt, "words")[2] > 0.0);
}

#[test]
fn focus_with_a_ring_reaches_the_element() {
    let mut rt = runtime(LIST);
    act(&mut rt, 5, "focus", "{ ring: true }");
    let button = rt.elements().into_iter().find(|e| e.key.as_deref() == Some("button")).expect("button");
    assert!(button.focused && button.focus_visible);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'focus').length"), "1");
}

#[test]
fn an_element_out_of_view_is_centred_and_one_in_view_stays() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 200, h: 100 }, ["scroll"]);
        el(2, "view", 1, { id: "first", w: 200, h: 40 }, []);
        el(3, "view", 1, { w: 200, h: 600 }, []);
        el(4, "view", 1, { id: "far", w: 200, h: 40 }, []);"#,
    );
    act(&mut rt, 2, "scrollCenterUnlessVisible", "{ within: 'list' }");
    let still = js(&rt, &last("scroll", "y"));
    assert!(still == "undefined" || still == "0", "the first row already shows: {still}");
    act(&mut rt, 4, "scrollCenterUnlessVisible", "{}");
    let y: f32 = js(&rt, &last("scroll", "y")).parse().expect("a number");
    assert!(y > 500.0, "scrolled to the far row: {y}");
    // A view that doesn't stick to its end takes it as nothing.
    act(&mut rt, 1, "releaseStickBottom", "{}");
    assert_eq!(js(&rt, &last("scroll", "y")), y.to_string());
}

#[test]
fn wheel_and_anchor_acts_parse() {
    let tree = Tree::default();
    assert_eq!(parse(&tree, 0, "forwardWheel", &Data::Nil), Ok(Act::ForwardWheel));
    assert_eq!(parse(&tree, 0, "releaseWheel", &Data::Nil), Ok(Act::ReleaseWheel));
    let anchor = Data::map([("key", Data::str("row-4")), ("offset", Data::Num(-12.0))]);
    assert_eq!(parse(&tree, 0, "scrollToAnchor", &anchor), Ok(Act::ScrollToAnchor { row: "row-4".into(), offset: -12.0 }));
    assert!(parse(&tree, 0, "scrollToAnchor", &Data::Nil).is_err());
}

#[test]
fn a_scroll_view_goes_back_to_an_anchor() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 200, h: 100 }, ["scroll"]);
        el(2, "view", 1, { id: "top", w: 200, h: 40 }, []);
        el(3, "view", 1, { w: 200, h: 600 }, []);
        el(4, "view", 1, { id: "row", w: 200, h: 40 }, []);"#,
    );
    act(&mut rt, 1, "scrollToAnchor", "{ key: 'row', offset: 0 }");
    let y: f32 = js(&rt, &last("scroll", "y")).parse().expect("a number");
    assert!(y > 500.0, "scrolled to the row: {y}");
}
