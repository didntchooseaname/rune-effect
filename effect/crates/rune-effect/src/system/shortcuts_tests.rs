use rune::machine::Attempt;
use rune_effect_js::Data;

use super::{Effect, Event, State, Trigger, parse, step};

fn effects(state: &mut Option<State<u32>>, event: Event<u32>) -> Vec<Effect<u32>> {
    step(state, event).into_iter().collect()
}

#[test]
fn a_registration_is_held_once_the_system_answers() {
    let mut state = None;
    assert_eq!(effects(&mut state, Event::Ask { attempt: Attempt(1) }), [Effect::Register(Attempt(1))]);
    assert!(effects(&mut state, Event::Registered { attempt: Attempt(1), id: 7 }).is_empty());
    assert_eq!(state, Some(State::Held { id: 7 }));
    assert_eq!(effects(&mut state, Event::Remove), [Effect::Unregister(7)]);
    assert_eq!(state, None);
}

#[test]
fn asking_again_replaces_the_held_grab() {
    let mut state = Some(State::Held { id: 7 });
    let out = effects(&mut state, Event::Ask { attempt: Attempt(2) });
    assert_eq!(out, [Effect::Unregister(7), Effect::Register(Attempt(2))]);
    assert_eq!(state, Some(State::Asking { attempt: Attempt(2) }));
}

#[test]
fn a_stale_answer_lets_its_grab_go() {
    let mut state = Some(State::Asking { attempt: Attempt(3) });
    assert_eq!(effects(&mut state, Event::Registered { attempt: Attempt(2), id: 5 }), [Effect::Unregister(5)]);
    assert_eq!(state, Some(State::Asking { attempt: Attempt(3) }));
    assert!(effects(&mut state, Event::Refused { attempt: Attempt(2) }).is_empty());
    assert_eq!(state, Some(State::Asking { attempt: Attempt(3) }), "a stale refusal changes nothing");
}

#[test]
fn removing_while_asked_drops_the_grab_when_it_lands() {
    let mut state = Some(State::Asking { attempt: Attempt(4) });
    assert!(effects(&mut state, Event::Remove).is_empty());
    assert_eq!(state, Some(State::Dropping { attempt: Attempt(4) }));
    assert_eq!(effects(&mut state, Event::Registered { attempt: Attempt(4), id: 9 }), [Effect::Unregister(9)]);
    assert_eq!(state, None);
}

#[test]
fn a_refusal_forgets_the_registration() {
    let mut state = Some(State::Asking { attempt: Attempt(1) });
    assert!(effects(&mut state, Event::Refused { attempt: Attempt(1) }).is_empty());
    assert_eq!(state, None);
    assert!(effects(&mut state, Event::Remove).is_empty(), "nothing to let go");
}

#[test]
fn specs_name_a_chord_or_a_double_press() {
    let chord = parse(&Data::map([("accelerator", Data::str("ctrl+shift+k")), ("hold", Data::Bool(true))])).expect("a chord");
    assert!(matches!(chord.trigger, Trigger::Chord(_)) && chord.hold);
    let double = parse(&Data::map([("doublePress", Data::str("rightAlt")), ("within", Data::Num(300.0))])).expect("a double press");
    let Trigger::Double(d) = double.trigger else { panic!("a double press") };
    assert_eq!(d.max_interval().as_millis(), 300);
    assert!(parse(&Data::map([("accelerator", Data::str("ctrl+nope+"))])).is_err());
    assert!(parse(&Data::Map(Vec::new())).is_err());
}
