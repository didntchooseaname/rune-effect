use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::style::check;
use crate::tests::runtime;

#[test]
fn text_looks_build_and_are_checked() {
    let rt = runtime(
        r##"el(1, "col", 0, { id: "doc", w: 200, caretBrowsing: true, selectionGroup: true }, []);
        el(2, "text", 1, { id: "log", w: 200, wrap: "anywhere", selectable: true, hangingIndentChars: 4, linkCursor: "default", linkMenu: false,
          selectionStyle: { highlight: "accent", ink: "white", inactive: "#cccccc" } }, []);
        r.createText(3, "web | GET /health 200"); r.insert(2, 3, -1);
        el(4, "input", 1, { id: "field", w: 200, selectionStyle: "chromium", lineHomeEnd: true, revealCaretOnFocus: true, animateEditLayout: true }, []);"##,
    );
    let drawn = rt.elements().into_iter().filter_map(|e| e.key).collect::<Vec<_>>();
    assert!(drawn.iter().any(|k| k == "log") && drawn.iter().any(|k| k == "field"), "{drawn:?}");
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    good(Prop::SelectionStyle, Data::str("chromium"));
    bad(Prop::SelectionStyle, Data::str("firefox"));
    bad(Prop::SelectionStyle, Data::map([("ink", Data::str("white"))]));
    bad(Prop::SelectionStyle, Data::map([("highlight", Data::str("accent")), ("glow", Data::str("white"))]));
    bad(Prop::LinkCursor, Data::str("hand"));
    bad(Prop::HangingIndentChars, Data::Num(-2.0));
    bad(Prop::LineHomeEnd, Data::Num(1.0));
}
