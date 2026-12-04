use super::{Effect, Input, Recording, step};

#[test]
fn one_recording_at_a_time_and_stop_needs_one() {
    let mut s = Recording::Idle;
    let first: Vec<Effect> = step(&mut s, Input::Stop).into_iter().collect();
    assert!(matches!(first.as_slice(), [Effect::Refuse(_)]));
    let begin: Vec<Effect> = step(&mut s, Input::Start("note.wav".into())).into_iter().collect();
    assert!(matches!(begin.as_slice(), [Effect::Begin(_)]));
    assert!(matches!(s, Recording::Recording(_)));
    // Not started yet (no microphone here): a second start replaces it.
    let again: Vec<Effect> = step(&mut s, Input::Start("other.wav".into())).into_iter().collect();
    assert!(matches!(again.as_slice(), [Effect::Begin(_)]));
    let stop: Vec<Effect> = step(&mut s, Input::Stop).into_iter().collect();
    assert!(matches!(stop.as_slice(), [Effect::Finish(_)]));
    assert!(matches!(s, Recording::Idle));
    let cancel: Vec<Effect> = step(&mut s, Input::Cancel).into_iter().collect();
    assert!(matches!(cancel.as_slice(), [Effect::Refuse(_)]));
}

#[test]
fn the_status_of_no_recording_is_idle() {
    use crate::content::tests::{answer, call};
    let mut rt = crate::tests::runtime("");
    call(&mut rt, "recordStatus", -1, "{}");
    assert_eq!(answer(&rt), r#"{"state":"idle"}"#);
}
