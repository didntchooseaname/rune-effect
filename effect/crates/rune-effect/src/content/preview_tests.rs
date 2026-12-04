use rune::Runtime;

use crate::EffectUi;
use crate::content::Entry;
use crate::tests::{js, last, runtime, settle};

fn click(rt: &mut Runtime<EffectUi>, key: &str) {
    let (x, y) = rt.find(key).unwrap_or_else(|| panic!("no `{key}`"));
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(rt);
}

fn level(rt: &Runtime<EffectUi>) -> u32 {
    match rt.state.content.entries.get(&1) {
        Some(Entry::Preview(p)) => p.zoom.level(),
        _ => 0,
    }
}

#[test]
fn an_image_preview_glides_its_zoom_and_closes() {
    let mut rt = runtime(r#"el(1, "imagePreview", 0, { id: "preview", layer: true, src: png }, ["dismiss", "load"]);"#);
    for _ in 0..200 {
        if rt.find("image-preview-zoom-in").is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        rt.frame(1.0 / 60.0);
    }
    assert_eq!(js(&rt, &last("load", "status")), "loaded");
    let before = level(&rt);
    click(&mut rt, "image-preview-zoom-in");
    for _ in 0..60 {
        rt.frame(1.0 / 60.0);
    }
    assert!(level(&rt) > before, "the zoom glided from {before}% to {}%", level(&rt));
    click(&mut rt, "image-preview-close");
    assert_eq!(js(&rt, &last("dismiss", "reason")), "close");
}

#[test]
fn a_preview_frame_holds_its_children_and_reports_its_zoom_bar() {
    let mut rt = runtime(
        r#"el(1, "previewFrame", 0, { id: "frame", layer: true, zoomLevel: "100%" }, ["dismiss", "zoom"]);
        el(2, "text", 1, { id: "page" }, []);
        r.createText(3, "Page one"); r.insert(2, 3, -1);"#,
    );
    assert!(rt.find("page").is_some(), "what it holds is drawn");
    click(&mut rt, "image-preview-zoom-in");
    assert_eq!(js(&rt, &last("zoom", "action")), "in");
    click(&mut rt, "image-preview-zoom-out");
    assert_eq!(js(&rt, &last("zoom", "action")), "out");
    click(&mut rt, "image-preview-zoom-level");
    assert_eq!(js(&rt, &last("zoom", "action")), "fit");
    click(&mut rt, "image-preview-close");
    assert_eq!(js(&rt, &last("dismiss", "reason")), "close");
}
