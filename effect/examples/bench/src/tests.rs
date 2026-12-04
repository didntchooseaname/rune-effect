#[test]
fn the_table_operations_leave_the_rows_they_promise() {
    for name in ["replace", "select", "swap", "remove", "append"] {
        let samples = super::samples(1, Some(name));
        assert_eq!(samples.len(), 1, "{name}");
        assert_eq!((samples[0].times.len(), samples[0].failed), (1, 0), "{name}");
    }
}

#[test]
fn the_list_scrolls_and_the_slider_slides() {
    assert_eq!(super::scroll(30).times.len(), 30);
    assert_eq!(super::slide(30).times.len(), 30);
}
