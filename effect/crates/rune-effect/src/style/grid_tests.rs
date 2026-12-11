use rune::GridTrack;
use rune_effect_js::Data;

use super::track;
use crate::protocol::Prop;
use crate::style::check;
use crate::tests::{rect, runtime};

fn nums(n: &[f64]) -> Data {
    Data::List(n.iter().map(|n| Data::Num(*n)).collect())
}

#[test]
fn tracks_size_by_content_and_rows_take_their_own_tracks() {
    let rt = runtime(
        r#"el(1, "view", 0, { id: "grid", w: 300, h: 100, gridCols: ["min-content", "1fr"], gridRows: [30, { minmax: [10, "1fr"] }] }, []);
        el(2, "view", 1, { id: "a", w: 60, h: 10 }, []);
        el(3, "view", 1, { id: "b", h: 10 }, []);
        el(4, "view", 1, { id: "c", h: 10 }, []);"#,
    );
    let (grid, a, b, c) = (rect(&rt, "grid"), rect(&rt, "a"), rect(&rt, "b"), rect(&rt, "c"));
    assert_eq!(b[0], a[0] + 60.0, "the first column is as wide as what it holds");
    assert_eq!(b[2], 240.0, "the share takes the rest");
    assert_eq!(c[1], grid[1] + 30.0, "the second row starts after the first row's 30 points");
}

#[test]
fn grids_align_their_rows_cells_and_flow() {
    let rt = runtime(
        r#"el(1, "col", 0, { gap: 8 }, []);
        el(2, "view", 1, { id: "low", w: 100, h: 100, gridCols: [100], gridRows: [20, 20], alignContent: "end" }, []);
        el(3, "view", 2, { id: "low-a", h: 20 }, []);
        el(4, "view", 1, { id: "cells", w: 200, gridCols: [100, 100], justifyItems: "center" }, []);
        el(5, "view", 4, { id: "mid", w: 20, h: 10 }, []);
        el(6, "view", 4, { id: "right", w: 20, h: 10, justifySelf: "end" }, []);
        el(7, "view", 1, { id: "down", w: 100, gridCols: [50, 50], gridRows: [10, 10], gridAutoFlow: "column" }, []);
        el(8, "view", 7, { id: "d1", h: 10 }, []);
        el(9, "view", 7, { id: "d2", h: 10 }, []);
        el(10, "view", 7, { id: "d3", h: 10 }, []);"#,
    );
    assert_eq!(rect(&rt, "low-a")[1], rect(&rt, "low")[1] + 60.0, "the rows sit at the end");
    let cells = rect(&rt, "cells");
    assert_eq!(rect(&rt, "mid")[0], cells[0] + 40.0, "centred in its cell");
    assert_eq!(rect(&rt, "right")[0], cells[0] + 180.0, "at the end of its cell");
    let (d1, d2, d3) = (rect(&rt, "d1"), rect(&rt, "d2"), rect(&rt, "d3"));
    assert_eq!((d2[0], d2[1]), (d1[0], d1[1] + 10.0), "column flow fills a column first");
    assert_eq!((d3[0], d3[1]), (d1[0] + 50.0, d1[1]));
}

#[test]
fn tracks_parse_every_form() {
    assert_eq!(track(&Data::Num(40.0)), Some(GridTrack::fixed(40.0)));
    assert_eq!(track(&Data::str("2fr")), Some(GridTrack::new(0.0, 2.0)));
    assert_eq!(track(&Data::str("auto")), Some(GridTrack::auto()));
    assert_eq!(track(&Data::str("max-content")), Some(GridTrack::max_content()));
    assert_eq!(track(&Data::map([("fitContent", Data::Num(120.0))])), Some(GridTrack::fit_content(120.0)));
    let minmax = Data::map([("minmax", Data::List(vec![Data::str("min-content"), Data::str("1fr")]))]);
    assert_eq!(track(&minmax), Some(GridTrack::minmax(GridTrack::min_content(), GridTrack::fr(1.0))));
    assert_eq!(track(&Data::map([("min", Data::Num(20.0)), ("share", Data::Num(1.0))])), Some(GridTrack::new(20.0, 1.0)));
}

#[test]
fn grid_values_are_checked() {
    let bad = |p: Prop, v: Data| assert!(check(p, &v).is_err(), "{} took {v:?}", p.name());
    let good = |p: Prop, v: Data| assert_eq!(check(p, &v), Ok(()), "{}", p.name());
    good(Prop::GridRows, Data::List(vec![Data::str("auto"), Data::Num(20.0)]));
    bad(Prop::GridRows, Data::List(vec![]));
    bad(Prop::GridCols, Data::List(vec![Data::str("fit-content")]));
    bad(Prop::GridCols, Data::List(vec![Data::map([("minmax", Data::List(vec![Data::str("1fr"), Data::Num(20.0)]))])]));
    bad(Prop::GridCols, Data::List(vec![Data::map([("fitContent", Data::Num(20.0)), ("min", Data::Num(1.0))])]));
    good(Prop::AutoFitRows, Data::Num(40.0));
    bad(Prop::EqualRows, Data::Num(0.0));
    good(Prop::AlignContent, Data::str("between"));
    bad(Prop::AlignContent, Data::str("space-between"));
    good(Prop::JustifyItems, Data::str("baseline"));
    good(Prop::JustifySelf, Data::str("auto"));
    bad(Prop::JustifyItems, Data::str("auto"));
    good(Prop::GridAutoFlow, Data::str("row-dense"));
    bad(Prop::GridAutoFlow, Data::str("dense"));
    good(Prop::Align, Data::str("baseline"));
    bad(Prop::StickyRight, nums(&[1.0]));
}
