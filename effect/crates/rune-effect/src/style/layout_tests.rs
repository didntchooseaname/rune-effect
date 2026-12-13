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

#[test]
fn scroll_fades_ride_and_direction_props_build_and_are_checked() {
    use crate::protocol::Prop;
    use rune_effect_js::Data;
    let rt = runtime(
        r#"el(1, "scroll", 0, { id: "list", w: 100, h: 60, scrollFade: { width: 16, feather: true, fullAt: 4, belowSticky: true, end: { width: 24, linear: true } }, farFromBottom: { min: 40 } }, []);
        el(2, "view", 1, { id: "tall", w: 100, h: 300 }, []);
        el(3, "row", 0, { id: "rtl", w: 200, h: 20, dir: "rtl" }, []);
        el(4, "view", 3, { id: "kept", w: 20, h: 20, unmirrored: true }, []);
        el(5, "view", 0, { id: "status", w: 20, h: 10, rideBottom: 4 }, []);
        el(6, "text", 0, { id: "hex", textByteOrder: true }, []);"#,
    );
    assert!(info(&rt, "list").clips);
    assert_eq!(rect(&rt, "status")[2], 20.0);
    assert_eq!(rect(&rt, "kept")[2], 20.0);
    let good = |p: Prop, v: Data| assert_eq!(crate::style::check(p, &v), Ok(()), "{}", p.name());
    let bad = |p: Prop, v: Data| assert!(crate::style::check(p, &v).is_err(), "{} took {v:?}", p.name());
    good(Prop::ScrollFade, Data::Num(12.0));
    bad(Prop::ScrollFade, Data::map([("feather", Data::Bool(true))]));
    bad(Prop::ScrollFade, Data::map([("width", Data::Num(8.0)), ("end", Data::map([("width", Data::Num(8.0)), ("feather", Data::Bool(true))]))]));
    good(Prop::FarFromBottom, Data::Num(120.0));
    good(Prop::FarFromBottom, Data::map([("min", Data::Num(40.0)), ("frame", Data::str("pane"))]));
    bad(Prop::FarFromBottom, Data::map([("frame", Data::str("pane"))]));
    bad(Prop::Unmirrored, Data::str("yes"));
}

#[test]
fn wheel_routing_slant_and_anchor_margin_build_and_are_checked() {
    use rune_effect_js::Data;

    use crate::protocol::Prop;
    use crate::style::check;

    let rt = crate::tests::runtime(
        r#"el(1, "scroll", 0, { id: "strip", w: 200, h: 60, scrollX: true, scrollXWheel: true, scrollResizeProportion: true }, []);
        el(2, "row", 1, { w: 600, h: 60 }, []);
        el(3, "view", 0, { id: "chip", w: 80, h: 30, slant: 12, wheelPassesBelow: true, hoverGroupFill: "accent", hoverGroupBorder: "separator" }, []);
        el(4, "view", 0, { id: "tip", w: 60, h: 20, layer: true, anchor: "chip", anchorMargin: 12 }, []);"#,
    );
    assert_eq!(info(&rt, "chip").rect[2], 80.0);
    assert_eq!(info(&rt, "strip").rect[2], 200.0);
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    bad(Prop::Slant, Data::Num(90.0));
    bad(Prop::AnchorMargin, Data::Num(-1.0));
    bad(Prop::ScrollXWheel, Data::Num(1.0));
    bad(Prop::WheelPassesBelow, Data::Num(1.0));
    bad(Prop::HoverGroupFill, Data::Num(1.0));
    bad(Prop::Intersection, Data::map([("thresholds", Data::Num(2.0))]));
    bad(Prop::Intersection, Data::map([("margin", Data::List(vec![Data::Num(1.0)]))]));
    bad(Prop::Intersection, Data::Num(0.5));
    assert_eq!(check(Prop::Intersection, &Data::map([("root", Data::str("strip")), ("thresholds", Data::List(vec![Data::Num(0.0), Data::Num(1.0)]))])), Ok(()));
    bad(Prop::DropText, Data::str("yes"));
}

#[test]
fn a_right_sticky_cell_holds_the_end_of_a_sideways_scroll_view() {
    let rt = runtime(
        r#"el(1, "scroll", 0, { id: "strip", w: 100, h: 20, scrollX: true }, []);
        el(2, "row", 1, { w: 400, h: 20 }, []);
        el(3, "view", 2, { w: 300, h: 20 }, []);
        el(4, "view", 2, { id: "tail", w: 20, h: 20, stickyRight: 0, fill: "card" }, []);"#,
    );
    assert_eq!(rect(&rt, "tail")[0], rect(&rt, "strip")[0] + 80.0);
    assert!(info(&rt, "tail").stuck_xy[0] < 0.0, "moved left from where it lies");
}

#[test]
fn a_hidden_element_takes_no_room_until_it_shows_again() {
    let mut rt = runtime(
        r#"el(1, "col", 0, { id: "stack" }, []);
        el(2, "view", 1, { id: "first", w: 20, h: 10 }, ["press"]);
        el(3, "scroll", 1, { id: "gone", w: 20, h: 30, hidden: true }, []);
        el(4, "view", 3, { w: 20, h: 300 }, []);
        el(5, "view", 1, { id: "last", w: 20, h: 10 }, []);
        r.register((id, event, payload) => {
          log.push({ id, event, payload });
          if (event === "press") { r.prop(3, P.hidden, false); r.commit() }
          return 1
        });"#,
    );
    let first = rect(&rt, "first");
    assert_eq!(rect(&rt, "last")[1], first[1] + 10.0, "the hidden scroll view takes no room");
    let (x, y) = rt.find("first").expect("first");
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    // Showing it again animates, so read the layout target, not the presented rect.
    let laid = |key: &str| info(&rt, key).target;
    assert_eq!(laid("last")[1], laid("first")[1] + 40.0, "shown again, it takes its room back");
    assert_eq!(laid("gone")[3], 30.0);
}

#[test]
fn baseline_alignment_lines_up_text_of_different_sizes() {
    let rt = runtime(
        r#"el(1, "row", 0, { id: "line", w: 300, align: "baseline" }, []);
        el(2, "text", 1, { id: "big", size: 30 }, []);
        r.createText(3, "Big"); r.insert(2, 3, -1);
        el(4, "text", 1, { id: "small", size: 10, alignSelf: "baseline" }, []);
        r.createText(5, "small"); r.insert(4, 5, -1);
        el(6, "scroll", 0, { id: "soft", w: 100, h: 60, scrollFade: { width: 16, blur: 4, end: { width: 24, blur: 8 } } }, []);
        el(7, "view", 6, { w: 100, h: 300 }, []);"#,
    );
    assert!(rect(&rt, "small")[1] > rect(&rt, "big")[1], "the small text sits lower, on the big one's baseline");
    assert!(info(&rt, "soft").clips);
}

#[test]
fn limits_and_basis_take_percentages_of_the_parent() {
    use rune_effect_js::Data;

    use crate::protocol::Prop;
    use crate::style::check;

    let rt = runtime(
        r#"el(1, "col", 0, { w: 200, h: 200 }, []);
        el(2, "view", 1, { id: "capped", w: 300, h: 10, maxW: "25%" }, []);
        el(3, "view", 1, { id: "floor", w: 10, h: 10, minW: "40%" }, []);
        el(4, "view", 1, { id: "short", w: 10, h: 300, maxH: "10%" }, []);
        el(5, "row", 0, { w: 200, h: 20 }, []);
        el(6, "view", 5, { id: "half", h: 20, basis: "50%" }, []);
        el(7, "view", 5, { id: "points", h: 20, basis: 30 }, []);"#,
    );
    assert_eq!(rect(&rt, "capped")[2], 50.0, "25% of 200");
    assert_eq!(rect(&rt, "floor")[2], 80.0, "40% of 200");
    assert_eq!(rect(&rt, "short")[3], 20.0, "10% of 200");
    assert_eq!(rect(&rt, "half")[2], 100.0, "half the row");
    assert_eq!(rect(&rt, "points")[2], 30.0);
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::MinW, Data::str("40%"));
    good(Prop::MaxH, Data::Num(120.0));
    bad(Prop::MaxW, Data::str("full"));
    bad(Prop::Basis, Data::Num(-1.0));
    good(Prop::Basis, Data::str("33.5%"));
    good(Prop::Overscroll, Data::List(vec![Data::str("auto"), Data::str("none")]));
    bad(Prop::Overscroll, Data::str("stop"));
}

/// Where the outer of two nested scroll views stands once the wheel runs on past the inner one's end.
fn outer_after_wheeling_past_the_inner_end(overscroll: &str) -> String {
    let mut rt = runtime(&format!(
        r#"el(1, "scroll", 0, {{ id: "outer", w: 300, h: 300 }}, ["scroll"]);
        el(2, "view", 1, {{ w: 300, h: 100 }}, []);
        el(3, "scroll", 1, {{ id: "inner", w: 300, h: 150, overscroll: {overscroll:?} }}, []);
        el(4, "view", 3, {{ w: 300, h: 500 }}, []);
        el(5, "view", 1, {{ w: 300, h: 1000 }}, []);"#
    ));
    rt.set_trackpad_momentum(false);
    let (x, y) = rt.find("inner").expect("inner");
    for _ in 0..4 {
        rt.wheel_event(rune::WheelEvent::new(0.0, -120.0).at(x, y));
        rt.frame(1.0 / 60.0);
    }
    rt.frame(1.0);
    rt.wheel_event(rune::WheelEvent::new(0.0, -60.0).at(x, y));
    settle(&mut rt);
    crate::tests::js(&rt, &crate::tests::last("scroll", "y"))
}

#[test]
fn overscroll_contain_keeps_the_wheel_in_its_scroll_view() {
    let chained = outer_after_wheeling_past_the_inner_end("auto");
    assert!(chained.parse::<f32>().is_ok_and(|y| y > 0.0), "auto passes the wheel on: {chained}");
    let kept = outer_after_wheeling_past_the_inner_end("contain");
    assert!(matches!(kept.as_str(), "undefined" | "0"), "contain keeps it: {kept}");
}
