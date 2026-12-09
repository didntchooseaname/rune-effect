use crate::content::tests::{count, texts};
use crate::tests::{js, last, runtime, settle};

const TREE: &str = r#"
el(1, "table", 0, {
  id: "files", w: 300, h: 200, label: "Files",
  columns: [{ id: "name", title: "Name" }, { id: "size", title: "Size", align: "end" }],
  rows: [
    { key: "src", cells: ["src", ""], depth: 0, open: false },
    { key: "readme", cells: ["README", "2 KB"], depth: 0, height: 40 },
  ],
}, ["select", "toggle"]);
"#;

fn chevron(rt: &rune::Runtime<crate::EffectUi>) -> rune::ElementInfo {
    rt.elements().into_iter().find(|e| e.path.ends_with("/chevron")).expect("the branch row's chevron")
}

#[test]
fn a_nested_table_reports_toggling_a_branch_from_its_chevron() {
    let mut rt = runtime(TREE);
    assert!(texts(&rt).contains("README"), "{}", texts(&rt));
    let r = chevron(&rt).rect;
    let (x, y) = (r[0] + r[2] * 0.5, r[1] + r[3] * 0.5);
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    settle(&mut rt);
    assert_eq!(js(&rt, &last("toggle", "key")), "src");
    assert_eq!(js(&rt, &last("toggle", "open")), "true");
    assert_eq!(count(&rt, "select"), "0", "a chevron press does not select the row");
}

#[test]
fn a_tree_column_holds_the_chevrons() {
    let rt = runtime(&TREE.replace(r#"align: "end" }"#, r#"tree: true }"#));
    let path = chevron(&rt).path;
    assert!(path.contains("/size/"), "{path}");
}
