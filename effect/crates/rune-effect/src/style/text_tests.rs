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

#[test]
fn columns_middle_cuts_spoken_spans_and_budgets_build_and_are_checked() {
    let rt = runtime(
        r##"el(1, "col", 0, { id: "doc", w: 300, selectionGroup: true, caretBrowsing: true, caretRowStops: true, trailingSpaceOnDoubleClick: false }, []);
        el(2, "text", 1, { id: "path", w: 120, truncate: { tail: 8, ellipsis: "..." }, lineHeightMode: "font-metrics", doubleUnderline: true, doubleStrike: "accent", tabSize: 4, mono: true }, []);
        r.createText(3, "src/components/editor/toolbar/main.ts"); r.insert(2, 3, -1);
        el(4, "text", 1, { id: "cols", w: 300, textColumns: { count: 2, gap: 12 } }, []);
        r.createText(5, "One two three four five six seven eight nine ten"); r.insert(4, 5, -1);
        el(6, "text", 1, { id: "line", w: 300 }, []);
        r.createText(7, "Signed in as "); r.insert(6, 7, -1);
        el(8, "span", 6, { conceal: true, a11yText: "a hidden name", baselineOffset: -2, help: "Your account" }, []);
        r.createText(9, "someone"); r.insert(8, 9, -1);
        el(10, "span", 6, { replaceWith: "[more]", textCase: "upper" }, []);
        r.createText(11, " here"); r.insert(10, 11, -1);
        el(12, "input", 1, { id: "field", w: 200, maxLength: { max: 4, unit: "utf16", userOnly: true }, fieldMenu: false }, []);"##,
    );
    let drawn = rt.elements().into_iter().filter_map(|e| e.key).collect::<Vec<_>>();
    for key in ["path", "cols", "line", "field"] {
        assert!(drawn.iter().any(|k| k == key), "{key} in {drawn:?}");
    }
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    good(Prop::Truncate, Data::map([("tail", Data::Num(6.0))]));
    bad(Prop::Truncate, Data::map([("tail", Data::Num(6.0)), ("ellipsis", Data::str("and much more after this"))]));
    bad(Prop::Truncate, Data::map([("head", Data::Num(6.0))]));
    good(Prop::TextColumns, Data::Num(3.0));
    bad(Prop::TextColumns, Data::Num(17.0));
    bad(Prop::TextColumns, Data::map([("count", Data::Num(2.0)), ("gap", Data::Num(-1.0))]));
    bad(Prop::LineHeightMode, Data::str("tall"));
    bad(Prop::BaselineOffset, Data::str("up"));
    bad(Prop::DoubleUnderline, Data::Num(1.0));
    bad(Prop::Conceal, Data::Num(1.0));
    bad(Prop::A11yText, Data::Num(1.0));
    bad(Prop::CaretRowStops, Data::Num(1.0));
    good(Prop::MaxLength, Data::Num(4.0));
    bad(Prop::MaxLength, Data::map([("max", Data::Num(4.0)), ("unit", Data::str("bytes"))]));
    bad(Prop::FieldMenu, Data::Num(0.0));
}

#[test]
fn carets_line_layouts_and_field_keys_build_and_are_checked() {
    let rt = runtime(
        r##"el(1, "col", 0, { id: "doc", w: 300, caretBrowsing: true, caretStyle: { width: 2, radius: 1 } }, []);
        el(2, "text", 1, { id: "list", w: 300, lineLayouts: [{ firstLineX: -12, wrapX: 0 }, null, { nowrap: true }] }, []);
        r.createText(3, "- one\ntwo\nthree runs on past the edge of the text"); r.insert(2, 3, -1);
        el(4, "input", 1, { id: "field", w: 200, caretStyle: { width: 3, inset: 2, pulse: 1200 }, selectAllOnFocus: true }, []);
        el(5, "textarea", 1, { id: "notes", w: 200, returnInsertsNewline: false, lineLayouts: [{ wrapX: 16 }] }, []);"##,
    );
    let drawn = rt.elements().into_iter().filter_map(|e| e.key).collect::<Vec<_>>();
    for key in ["list", "field", "notes"] {
        assert!(drawn.iter().any(|k| k == key), "{key} in {drawn:?}");
    }
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    good(Prop::CaretStyle, Data::map([("width", Data::Num(2.0)), ("pulse", Data::Nil)]));
    bad(Prop::CaretStyle, Data::map([("width", Data::Num(-1.0))]));
    bad(Prop::CaretStyle, Data::map([("color", Data::str("accent"))]));
    bad(Prop::CaretStyle, Data::Num(2.0));
    good(Prop::LineLayouts, Data::List(vec![Data::Nil, Data::map([("nowrap", Data::Bool(true))])]));
    bad(Prop::LineLayouts, Data::List(vec![Data::map([("indent", Data::Num(4.0))])]));
    bad(Prop::LineLayouts, Data::List(vec![Data::Num(4.0)]));
    bad(Prop::LineLayouts, Data::map([("wrapX", Data::Num(4.0))]));
    bad(Prop::SelectAllOnFocus, Data::Num(1.0));
    bad(Prop::ReturnInsertsNewline, Data::str("yes"));
}
