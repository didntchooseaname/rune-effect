use super::*;

#[test]
fn the_table_operations_leave_the_rows_they_promise() {
    for name in ["replace", "select", "swap", "remove", "append"] {
        let samples = samples(1, Some(name));
        assert_eq!(samples.len(), 1, "{name}");
        assert_eq!((samples[0].steps.len(), samples[0].failed), (1, 0), "{name}");
    }
}

#[test]
fn the_list_scrolls_the_slider_slides_and_the_menu_filters() {
    assert_eq!(scroll(30).steps.len(), 30);
    assert_eq!(slide(30).steps.len(), 30);
    assert_eq!(typing(20).steps.len(), 20);
}

#[test]
fn nothing_asks_for_a_frame_at_rest() {
    let mut rt = runtime();
    for page in ["run", "show-list", "show-slider", "show-menu"] {
        press(&mut rt, page);
        assert!(settle(&mut rt), "{page} comes to rest");
        assert!(!rt.frame(DT) && !rt.frame(DT), "{page} stays there");
    }
}

#[test]
fn cleared_rows_leave_the_heap() {
    let heaps = heaps();
    let [start, full, cleared] = [heaps[0].kib, heaps[1].kib, heaps[2].kib];
    assert!(full > start + 1000.0, "rows take room: {start:.0} KiB then {full:.0}");
    assert!(cleared < start + (full - start) * 0.2, "and give it back: {start:.0}, {full:.0}, {cleared:.0} KiB");
}

#[test]
fn a_report_reads_as_json_and_as_a_table() {
    let steps = vec![Step { cpu: 2.0, wall: 3.0, engine: 1.0, phases: [1.0, 0.5, 0.5] }; 3];
    let samples = [Sample { name: "press", steps, rebuilds: 1.0, failed: 0 }];
    let heaps = [Heap { name: "heap", kib: 12.0 }];
    let json = report::json(&samples, &heaps);
    assert!(json.starts_with(r#"{"times":{"press":{"cpu":2.0000,"p90":2.0000,"#) && json.trim_end().ends_with(r#""heap":{"heap":12.0}}"#), "{json}");
    assert_eq!(report::table(&samples, &heaps).lines().count(), 3);
    assert_eq!(report::percentile([4.0, 1.0, 2.0, 3.0].into_iter(), 0.5), 2.5);
}
