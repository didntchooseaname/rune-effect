use crate::tests::{js, last, rect, runtime, settle};

#[test]
fn an_overlay_anchored_to_a_rect_flips_and_reports_where_it_went() {
    let mut rt = runtime(
        r#"el(1, "view", 0, { id: "menu", layer: true, anchor: [20, 380, 10, 10], side: "bottom", anchorAlign: "start", anchorGap: 4, w: 100, h: 80 }, ["place"]);"#,
    );
    let [x, y, _, _] = rect(&rt, "menu");
    assert_eq!((x, y), (20.0, 296.0), "flipped above the rect");
    assert_eq!(js(&rt, &last("place", "side")), "top");
    assert_eq!(js(&rt, &last("place", "align")), "start");
    settle(&mut rt);
    assert_eq!(js(&rt, "log.filter((e) => e.event === 'place').length"), "1", "reported once");
}

#[test]
fn an_anchor_boundary_flips_inside_the_named_element() {
    let rt = runtime(
        r#"el(1, "col", 0, { id: "pane", w: 200, h: 200 }, []);
        el(2, "view", 1, { id: "trigger", w: 20, h: 20, ml: 170, mt: 10 }, []);
        el(3, "view", 0, { id: "card", layer: true, anchor: "trigger", side: "inline-end", anchorAlign: "start", anchorGap: 4, anchorBoundary: "pane", w: 100, h: 40 }, ["place"]);"#,
    );
    let [x, ..] = rect(&rt, "card");
    assert_eq!(x, 66.0, "flipped to the left inside the pane");
    assert_eq!(js(&rt, &last("place", "side")), "left");
}
