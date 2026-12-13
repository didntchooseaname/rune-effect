use rune::{FileHandle, Runtime};
use rune_effect_js::Data;

use crate::EffectUi;
use crate::system::tests::{eval, runtime, until};
use crate::tests::js;

/// Asks `op` alone and waits for its answer, which comes from a task.
fn answer(rt: &mut Runtime<EffectUi>, op: &str, args: &str) -> String {
    let n: usize = js(rt, "answers.length").parse().expect("a count");
    eval(rt, &format!("ask({op:?}, {args})"));
    until(rt, &format!("answers[{n}]"))
}

fn picked(rt: &mut Runtime<EffectUi>, handle: FileHandle) -> String {
    eval(rt, r#"ask("pickFile", { title: "Open", confirmLabel: "Import" })"#);
    rt.resolve_file_dialog_handle(Some(handle)).expect("the picker is open");
    until(rt, "answers[0]")
}

#[test]
fn a_picked_file_reads_whole_or_by_range() {
    let (mut rt, _) = runtime("");
    let file = FileHandle::from_bytes("notes.txt", b"hello world".to_vec()).with_mime("text/plain");
    assert_eq!(picked(&mut rt, file), r#"pickFile:{"ok":{"id":1,"name":"notes.txt","mime":"text/plain","size":11}}"#);
    assert_eq!(
        answer(&mut rt, "fileRead", "{ id: 1 }"),
        r#"fileRead:{"ok":{"0":104,"1":101,"2":108,"3":108,"4":111,"5":32,"6":119,"7":111,"8":114,"9":108,"10":100}}"#
    );
    assert_eq!(answer(&mut rt, "fileRead", "{ id: 1, offset: 6, length: 3 }"), r#"fileRead:{"ok":{"0":119,"1":111,"2":114}}"#);
    assert_eq!(answer(&mut rt, "fileRead", "{ id: 1, offset: 9 }"), r#"fileRead:{"ok":{"0":108,"1":100}}"#);
    assert_eq!(answer(&mut rt, "fileRead", "{ id: 1, offset: 40, length: 4 }"), r#"fileRead:{"ok":{}}"#);
}

#[test]
fn a_picked_file_takes_new_contents_and_goes_once_released() {
    let (mut rt, _) = runtime("");
    picked(&mut rt, FileHandle::from_bytes("draft.bin", vec![9u8; 4]));
    assert_eq!(answer(&mut rt, "fileWrite", "{ id: 1, bytes: new Uint8Array([1, 2]) }"), "fileWrite:{}");
    assert_eq!(answer(&mut rt, "fileRead", "{ id: 1 }"), r#"fileRead:{"ok":{"0":1,"1":2}}"#);
    assert_eq!(rt.state.system.files.len(), 1);
    assert_eq!(answer(&mut rt, "fileRelease", "{ id: 1 }"), "fileRelease:{}");
    assert_eq!(rt.state.system.files.len(), 0);
    assert!(answer(&mut rt, "fileRead", "{ id: 1 }").starts_with(r#"fileRead:{"error":"failed""#));
    assert!(answer(&mut rt, "fileWrite", "{ id: 7 }").starts_with(r#"fileWrite:{"error":"failed""#));
}

#[test]
fn several_files_come_as_a_list_and_a_cancel_as_nothing() {
    let (mut rt, _) = runtime("");
    eval(&mut rt, r#"ask("pickFile", { multiple: true })"#);
    let files = vec![FileHandle::from_bytes("a.txt", vec![1u8]), FileHandle::from_bytes("b.txt", vec![1u8, 2])];
    rt.resolve_file_dialog_handles(Some(files)).expect("the picker is open");
    assert_eq!(until(&mut rt, "answers[0]"), r#"pickFile:{"ok":[{"id":1,"name":"a.txt","size":1},{"id":2,"name":"b.txt","size":2}]}"#);
    eval(&mut rt, r#"ask("pickFile", { save: true, fileName: "out.txt", nameFieldLabel: "Export as:", message: "Pick a place" })"#);
    rt.resolve_file_dialog_handle(None).expect("the save picker is open");
    assert_eq!(until(&mut rt, "answers[1]"), "pickFile:{}");
}

#[test]
fn dialog_labels_and_message_reach_the_options() {
    let args = Data::map([
        ("confirmLabel", Data::str("Export")),
        ("nameFieldLabel", Data::str("Export as:")),
        ("message", Data::str("Choose where the report goes")),
    ]);
    let o = super::super::dialogs::options(&args);
    assert_eq!(o.confirm_label.as_deref(), Some("Export"));
    assert_eq!(o.name_field_label.as_deref(), Some("Export as:"));
    assert_eq!(o.message.as_deref(), Some("Choose where the report goes"));
}
