//! rune-kit widgets with no counterpart in the TypeScript kit: badges, keycaps, spinners,
//! progress rings, rolling digits, cards, the colour picker and the split pane.

use rune::{El, Tx, col};
use rune_effect_js::Data;
use rune_kit::{Badge, BadgeVariant, Card, ColorPicker, Hsv, Keybind, KeybindVariant, Loader, ProgressCircle, RollingText, Spinner, SplitAxis, SplitPane};

use super::props::{num, points, str, strings, text};
use super::{Build, Entry, emit};
use crate::protocol::{Event, Prop, Tag};
use crate::tree::NodeId;
use crate::{EffectUi, HostState};

/// The colour a picker last reported, so its hue survives a round trip through hex.
pub(crate) struct ColorEntry {
    hsv: Hsv,
    hex: String,
}

fn hsv_of(ui: &EffectUi, id: NodeId, hex: &str) -> Hsv {
    match ui.content.entries.get(&id) {
        Some(Entry::Color(c)) if c.hex.eq_ignore_ascii_case(hex) => c.hsv,
        _ => Hsv::from_hex(hex).unwrap_or(Hsv::new(0.0, 0.0, 0.0)),
    }
}

fn picked<S: HostState>(s: &mut S, id: NodeId, hsv: Hsv, tx: &mut Tx) {
    let hex = hsv.hex();
    let ui = s.effect_ui_mut();
    ui.bridge.tree.borrow_mut().touch(id);
    ui.content.entries.insert(id, Entry::Color(ColorEntry { hsv, hex: hex.clone() }));
    emit(s, id, Event::Input, Data::map([("value", Data::str(&hex))]), tx);
}

pub(crate) fn build<S: HostState>(b: &Build<S>, tag: Tag, children: Vec<El>) -> El {
    let (n, id, k) = (b.n, b.id, b.kit());
    let size = points(n, Prop::W);
    match tag {
        Tag::Badge => {
            let variant = match str(n, Prop::Variant) {
                Some("accent") => BadgeVariant::Accent,
                Some("subtle") => BadgeVariant::Subtle,
                _ => BadgeVariant::Neutral,
            };
            Badge::new(text(n, Prop::Text).unwrap_or_default()).variant(variant).build(k)
        }
        Tag::Keybind => {
            let variant = if str(n, Prop::Variant) == Some("ghost") { KeybindVariant::Ghost } else { KeybindVariant::Neutral };
            Keybind::new(&strings(n.prop(Prop::Keys))).variant(variant).build(k)
        }
        Tag::Spinner => {
            match size {
                Some(v) => Spinner::new().size(v).build(k),
                None => Spinner::new().build(k),
            }
        }
        Tag::Loader => {
            match size {
                Some(v) => Loader::new().size(v).build(k),
                None => Loader::new().build(k),
            }
        }
        Tag::ProgressCircle => {
            let mut p = ProgressCircle::new(num(n, Prop::Progress).unwrap_or(0.0));
            if let Some(v) = size {
                p = p.size(v);
            }
            if let Some(l) = str(n, Prop::Label) {
                p = p.label(l.to_owned());
            }
            p.build(k)
        }
        Tag::RollingText => {
            let style = crate::style::text_style(&n.props, b.env);
            let color = str(n, Prop::Color).and_then(|c| b.env.color(c)).unwrap_or(b.env.text_color());
            RollingText::new(b.key.clone(), text(n, Prop::Text).unwrap_or_default())
                .font(style)
                .color(color)
                .reduced_motion(b.env.reduced_motion)
                .build(k)
        }
        Tag::Card => {
            let mut card = Card::new();
            if let Some(t) = text(n, Prop::Title) {
                card = card.title(t, None);
            }
            if let Some(d) = text(n, Prop::Description) {
                card = card.description(d);
            }
            children.into_iter().fold(card, Card::child).build(k)
        }
        Tag::ColorPicker => {
            let hsv = hsv_of(b.ui, id, str(n, Prop::Value).unwrap_or("#000000"));
            let swatches = strings(n.prop(Prop::Swatches)).iter().filter_map(|h| Hsv::from_hex(h)).collect::<Vec<_>>();
            let mut picker = ColorPicker::new(hsv).swatches(swatches).disabled(n.prop(Prop::Disabled) == Some(&Data::Bool(true)));
            if let Some(l) = str(n, Prop::Label) {
                picker = picker.label(l.to_owned());
            }
            if let (Some(w), Some(h)) = (points(n, Prop::W), points(n, Prop::H)) {
                picker = picker.size(w, h);
            }
            picker.on_change(move |s: &mut S, hsv: Hsv, tx: &mut Tx| picked(s, id, hsv, tx)).build(k)
        }
        Tag::SplitPane => {
            let mut children = children.into_iter();
            let first = children.next().unwrap_or_else(col);
            let second = children.next().unwrap_or_else(col);
            let axis = if str(n, Prop::Orientation) == Some("vertical") { SplitAxis::Vertical } else { SplitAxis::Horizontal };
            let mut pane = SplitPane::new(axis, num(n, Prop::Ratio).unwrap_or(0.5), first, second).key(b.key.clone());
            if let Some(l) = str(n, Prop::Label) {
                pane = pane.label(l.to_owned());
            }
            pane.on_change_tx(move |s: &mut S, ratio: f32, tx: &mut Tx| {
                emit(s, id, Event::SetValue, Data::map([("value", Data::Num(ratio.into()))]), tx);
            })
            .build(k)
        }
        _ => rune::el(),
    }
}
