//! Touch entry: rune-kit's `NumberPad` (keys reported one by one, the draft stays in the app)
//! and `WheelPicker` (a scroll wheel over a list of options).

use rune::{El, Tx};
use rune_effect_js::Data;
use rune_kit::{NumberPad, PadAppearance, PadKey, WheelOption, WheelPicker, WheelPickerState};

use super::props::{data_text, flag, points, str, strings};
use super::{Build, Content, Entry, emit};
use crate::protocol::{Event, Prop};
use crate::style::values::field;
use crate::tree::{Node, NodeId};
use crate::{EffectUi, HostState};

fn key_name(key: PadKey) -> String {
    match key {
        PadKey::Digit(d) => d.to_string(),
        PadKey::Decimal => "decimal".into(),
        PadKey::Sign => "sign".into(),
        PadKey::Backspace => "backspace".into(),
        PadKey::Clear => "clear".into(),
        PadKey::Action => "action".into(),
    }
}

pub(crate) fn number_pad<S: HostState>(b: &Build<S>) -> El {
    let (n, id) = (b.n, b.id);
    let keys = n.prop(Prop::Keys).map(|v| strings(Some(v)));
    let has = |k: &str| keys.as_ref().is_some_and(|ks| ks.iter().any(|x| x == k));
    let appearance = match str(n, Prop::Variant) {
        Some("subtle") => PadAppearance::Tinted,
        Some("ghost") => PadAppearance::Minimal,
        _ => PadAppearance::Plain,
    };
    let mut pad = NumberPad::new()
        .key(b.key.clone())
        .appearance(appearance)
        .decimal(has("decimal"))
        .negative(has("sign"))
        .clear_key(has("clear"))
        .letters(has("letters"))
        .backspace(keys.is_none() || has("backspace"))
        .route_to_focus(flag(n, Prop::RouteToFocus))
        .disabled(flag(n, Prop::Disabled))
        .on_key(move |s: &mut S, key: PadKey, tx: &mut Tx| {
            emit(s, id, Event::Input, Data::map([("key", Data::str(&key_name(key)))]), tx);
        })
        .on_submit(move |s: &mut S, tx: &mut Tx| {
            emit(s, id, Event::Submit, Data::map([]), tx);
        });
    if let Some(l) = str(n, Prop::Label) {
        pad = pad.label(l.to_owned());
    }
    if let Some(action) = str(n, Prop::Title) {
        pad = pad.action(None, action.to_owned());
    }
    pad.build(b.kit())
}

pub(crate) struct WheelEntry {
    state: WheelPickerState,
    options: Vec<WheelOption<String>>,
}

fn options(n: &Node) -> Vec<WheelOption<String>> {
    let Some(Data::List(items)) = n.prop(Prop::Items) else { return Vec::new() };
    items
        .iter()
        .filter_map(|it| {
            let value = field(it, "value").and_then(data_text)?;
            let label = field(it, "label").and_then(data_text).unwrap_or_else(|| value.clone());
            Some(WheelOption::new(value, label).disabled(field(it, "disabled").and_then(Data::as_bool) == Some(true)))
        })
        .collect()
}

pub(crate) fn sync_wheel(content: &mut Content, id: NodeId, n: &Node) {
    let options = options(n);
    match content.entries.get_mut(&id) {
        Some(Entry::Wheel(w)) => w.options = options,
        _ => {
            content.entries.insert(id, Entry::Wheel(Box::new(WheelEntry { state: WheelPickerState::new(), options })));
        }
    }
}

fn wheel_mut(ui: &mut EffectUi, id: NodeId) -> &mut WheelPickerState {
    ui.bridge.tree.borrow_mut().touch(id);
    match ui.content.entries.get_mut(&id) {
        Some(Entry::Wheel(w)) => &mut w.state,
        _ => &mut ui.content.fallback.wheel,
    }
}

pub(crate) fn wheel<S: HostState>(b: &Build<S>) -> El {
    let Some(Entry::Wheel(w)) = b.ui.content.entries.get(&b.id) else { return rune::col() };
    let (n, id) = (b.n, b.id);
    let mut picker = WheelPicker::new(&w.state, &w.options)
        .key(b.key.clone())
        .value(n.prop(Prop::Value).and_then(data_text))
        .looping(flag(n, Prop::Loop))
        .disabled(flag(n, Prop::Disabled))
        .on_edit(move |s: &mut S| wheel_mut(s.effect_ui_mut(), id))
        .on_change_tx(move |s: &mut S, value: String, tx: &mut Tx| {
            let index = match s.effect_ui().content.entries.get(&id) {
                Some(Entry::Wheel(w)) => w.options.iter().position(|o| o.value == value).map_or(-1.0, |i| i as f64),
                _ => -1.0,
            };
            emit(s, id, Event::Input, Data::map([("value", Data::str(&value)), ("index", Data::Num(index))]), tx);
        });
    if let Some(l) = str(n, Prop::Label) {
        picker = picker.label(l.to_owned());
    }
    if let Some(w) = points(n, Prop::W) {
        picker = picker.width(w);
    }
    picker.build(b.kit())
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "pickers_tests.rs"]
mod tests;
