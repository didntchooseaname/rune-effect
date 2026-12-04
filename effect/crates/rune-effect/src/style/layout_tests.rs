use crate::tests::{rect, runtime, settle};

fn info(rt: &rune::Runtime<crate::EffectUi>, key: &str) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.key.as_deref() == Some(key)).unwrap_or_else(|| panic!("no `{key}`"))
}

#[test]
fn grid_columns_place_cells_by_share_and_span() {
    let rt = runtime(
        r#"el(1, "view", 0, { id: "grid", w: 300, gridCols: [100, "1fr", { min: 20, share: 1 }], rowGap: 4, colGap: 10 }, []);
        el(2, "view", 1, { id: "a", h: 20, gridPlace: [0, 1, 0, 2] }, []);
        el(3, "view", 1, { id: "b", h: 20 }, []);
        el(4, "view", 1, { id: "c", h: 20 }, []);
        el(5, "view", 1, { id: "d", h: 20, gridPlace: [1, 2, 1, 1] }, []);"#,
    );
    let (a, b, c, d) = (rect(&rt, "a"), rect(&rt, "b"), rect(&rt, "c"), rect(&rt, "d"));
    assert_eq!(a[2], 100.0, "a fixed track");
    assert_eq!(b[0], a[0] + 100.0 + 10.0, "the column gap sits between tracks");
    assert_eq!(b[2], c[2], "equal shares: {b:?} {c:?}");
    assert_eq!(d[1], b[1] + 20.0 + 4.0, "the second row starts after the row gap");
    assert_eq!(d[2], b[2] + 10.0 + c[2], "spans two tracks and the gap between");
    assert_eq!(d[0], b[0], "the first column stays taken by the cell over both rows: {a:?}");
}

#[test]
fn auto_fit_columns_fill_the_width_and_cells_overlap() {
    let rt = runtime(
        r#"el(1, "view", 0, { id: "grid", w: 300, autoFitCols: 140 }, []);
        el(2, "view", 1, { id: "a", h: 10 }, []);
        el(3, "view", 1, { id: "b", h: 10 }, []);
        el(4, "row", 0, { id: "tabs", w: 200, cols: 2 }, []);
        el(5, "view", 4, { id: "pill", h: 10, gridCell: 1 }, []);
        el(6, "view", 4, { id: "label", h: 10, gridCell: 1 }, []);"#,
    );
    assert_eq!(rect(&rt, "a")[2], 150.0);
    assert_eq!(rect(&rt, "b")[0], rect(&rt, "a")[0] + 150.0);
    assert_eq!(rect(&rt, "pill")[0], rect(&rt, "label")[0], "two children in one cell overlap");
}

#[test]
fn self_alignment_pins_and_vertical_centering() {
    let rt = runtime(
        r#"el(1, "col", 0, { id: "box", w: 200, h: 100, align: "start" }, []);
        el(2, "view", 1, { id: "end", w: 20, h: 10, alignSelf: "end" }, []);
        el(3, "view", 1, { id: "pinned", pin: { right: 5, bottom: 5 }, w: 10, h: 10 }, []);
        el(4, "row", 0, { id: "line", w: 200, h: 60, centerY: true }, []);
        el(5, "view", 4, { id: "dot", w: 10, h: 10 }, []);
        el(6, "row", 0, { id: "around", w: 200, h: 10, justify: "evenly" }, []);
        el(7, "view", 6, { id: "first", w: 20, h: 10 }, []);"#,
    );
    let b = rect(&rt, "box");
    assert_eq!(rect(&rt, "end")[0], b[0] + 180.0, "aligned to its own end");
    let p = rect(&rt, "pinned");
    assert_eq!((p[0], p[1]), (b[0] + 185.0, b[1] + 85.0), "pinned to the right and bottom edges");
    let (line, dot) = (rect(&rt, "line"), rect(&rt, "dot"));
    assert_eq!(dot[1], line[1] + 25.0, "centred on the cross axis");
    assert_eq!(rect(&rt, "first")[0], rect(&rt, "around")[0] + 90.0, "evenly spread");
}

#[test]
fn a_sticky_header_stays_at_the_top_of_its_scroll_view() {
    let mut rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 200, h: 100 }, []);
        el(2, "col", 1, { w: 200 }, []);
        el(3, "view", 2, { id: "head", w: 200, h: 20, stickyTop: 0, fill: "card" }, []);
        el(4, "view", 2, { w: 200, h: 400 }, []);"#,
    );
    let top = rect(&rt, "list")[1];
    let (x, y) = rt.find("list").expect("list");
    rt.wheel(x, y, -80.0);
    settle(&mut rt);
    assert_eq!(rect(&rt, "head")[1], top, "the header stuck");
    assert!(info(&rt, "head").stuck > 0.0);
}

#[test]
fn inert_elements_let_presses_through() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "under", w: 100, h: 100 }, ["press"]);
        el(2, "view", 1, { id: "cover", w: 100, h: 100, inert: true }, ["press"]);"#,
    );
    assert!(info(&rt, "cover").inert);
    let (x, y) = rt.find("cover").expect("cover");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(crate::tests::js(&rt, "log.filter((e) => e.event === 'press').map((e) => e.id).join(',')"), "1");
}
