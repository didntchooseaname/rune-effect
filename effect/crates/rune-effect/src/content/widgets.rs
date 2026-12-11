//! rune-kit widgets with no counterpart in the TypeScript kit: badges, keycaps, spinners,
//! progress rings, rolling digits, cards, the colour picker, the split pane, skeletons, callouts
//! and description lists.

use rune::{El, Icon, Tx, col};
use rune_effect_js::Data;
use rune_kit::{
    Badge, BadgeVariant, Callout, CalloutVariant, Card, ColorPicker, DescriptionList, DescriptionListLayout, Hsv, Keybind, KeybindVariant, Loader,
    MinApplies, ProgressCircle, RollingText, Skeleton, Spinner, SplitAxis, SplitPane,
};

use super::props::{data_text, flag, num, pair, points, str, strings, text};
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
                Some("warning") => BadgeVariant::Warning,
                Some("danger") => BadgeVariant::Danger,
                Some("success") => BadgeVariant::Success,
                _ => BadgeVariant::Neutral,
            };
            let mut badge = Badge::new(text(n, Prop::Text).unwrap_or_default()).variant(variant);
            if let Some(i) = icon(b) {
                badge = badge.icon(i);
            }
            if flag(n, Prop::Mono) {
                badge = badge.mono();
            }
            badge.build(k)
        }
        Tag::Keybind => {
            let variant = if str(n, Prop::Variant) == Some("ghost") { KeybindVariant::Ghost } else { KeybindVariant::Neutral };
            Keybind::new(&strings(n.prop(Prop::Keys))).variant(variant).build(k)
        }
        Tag::Spinner => {
            let mut spinner = Spinner::new().essential(flag(n, Prop::Essential));
            if let Some(v) = size {
                spinner = spinner.size(v);
            }
            if let Some(c) = ink(b) {
                spinner = spinner.color(c);
            }
            spinner.build(k)
        }
        Tag::Loader => {
            let mut loader = Loader::new().paused(n.prop(Prop::Playing) == Some(&Data::Bool(false))).essential(flag(n, Prop::Essential));
            if let Some(v) = size {
                loader = loader.size(v);
            }
            if let Some(c) = ink(b) {
                loader = loader.color(c);
            }
            if let Some(fps) = num(n, Prop::Fps).filter(|f| *f > 0.0) {
                loader = loader.fps(fps);
            }
            if let Some(p) = num(n, Prop::Period) {
                loader = loader.period(p.into());
            }
            loader.build(k)
        }
        Tag::ProgressCircle => {
            let mut p = ProgressCircle::new(num(n, Prop::Progress).unwrap_or(0.0));
            if let Some(v) = size {
                p = p.size(v);
            }
            if let Some(l) = str(n, Prop::Label) {
                p = p.label(l.to_owned());
            }
            if let Some(t) = text(n, Prop::ValueText) {
                p = p.value_text(t);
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
            if let Some([a, z]) = pair(n, Prop::MinSizes) {
                pane = pane.min_sizes(a, z);
            }
            if str(n, Prop::MinApplies) == Some("changes") {
                pane = pane.min_applies(MinApplies::Changes);
            }
            if let Some(below) = num(n, Prop::OverlayBelow) {
                pane = pane.overlay_below(below);
            }
            if let Some(c) = str(n, Prop::OverlayScrim).and_then(|c| b.env.color(c)) {
                pane = pane.overlay_scrim(c);
            }
            if b.wants(Event::Dismiss) {
                pane = pane.on_overlay_dismiss_tx(move |s: &mut S, tx: &mut Tx| {
                    emit(s, id, Event::Dismiss, Data::map([("reason", Data::str("overlay"))]), tx);
                });
            }
            pane.on_change_tx(move |s: &mut S, ratio: f32, tx: &mut Tx| {
                emit(s, id, Event::SetValue, Data::map([("value", Data::Num(ratio.into()))]), tx);
            })
            .build(k)
        }
        Tag::Skeleton => {
            let mut skeleton = Skeleton::new();
            if let Some(w) = size {
                skeleton = skeleton.width(w);
            }
            if let Some(h) = points(n, Prop::H) {
                skeleton = skeleton.height(h);
            }
            if let Some(c) = ink(b) {
                skeleton = skeleton.color(c);
            }
            if let Some(lines) = num(n, Prop::Lines).filter(|l| *l >= 1.0) {
                skeleton = skeleton.lines((lines as usize).min(64));
            }
            skeleton.build(k)
        }
        Tag::Callout => {
            let variant = match str(n, Prop::Variant) {
                Some("warning") => CalloutVariant::Warning,
                Some("danger") => CalloutVariant::Danger,
                Some("success") => CalloutVariant::Success,
                Some("neutral") => CalloutVariant::Neutral,
                _ => CalloutVariant::Info,
            };
            let mut callout = Callout::new().variant(variant).children(children);
            if let Some(t) = text(n, Prop::Title) {
                callout = callout.title(t);
            }
            if let Some(d) = text(n, Prop::Description) {
                callout = callout.description(d);
            }
            if n.prop(Prop::Icon) == Some(&Data::Bool(false)) {
                callout = callout.hide_icon();
            } else if let Some(i) = icon(b) {
                callout = callout.icon(i);
            }
            if let Some(l) = str(n, Prop::Label) {
                callout = callout.label(l.to_owned());
            }
            if b.wants(Event::Dismiss) {
                callout = callout.on_close_tx(move |s: &mut S, tx: &mut Tx| {
                    emit(s, id, Event::Dismiss, Data::map([("reason", Data::str("close"))]), tx);
                });
            }
            callout.build(k)
        }
        Tag::DescriptionList => {
            let mut list = DescriptionList::new().key(b.key.clone());
            if str(n, Prop::Orientation) == Some("vertical") {
                list = list.layout(DescriptionListLayout::Stacked);
            }
            if let Some(l) = str(n, Prop::Label) {
                list = list.label(l.to_owned());
            }
            if let Some(Data::List(items)) = n.prop(Prop::Items) {
                for item in items {
                    let field = |name: &str| item.get(name).and_then(data_text).unwrap_or_default();
                    list = if item.get("mono") == Some(&Data::Bool(true)) {
                        list.item_mono(field("label"), field("value"))
                    } else {
                        list.item(field("label"), field("value"))
                    };
                }
            }
            list.build(k)
        }
        _ => rune::el(),
    }
}

/// `color`, resolved.
fn ink<S>(b: &Build<S>) -> Option<rune::Color> {
    str(b.n, Prop::Color).and_then(|c| b.env.color(c))
}

/// `icon`: SVG markup, or the inner elements of a 24 point square.
fn icon<S>(b: &Build<S>) -> Option<&'static Icon> {
    str(b.n, Prop::Icon).and_then(|svg| crate::intern::icon(svg, 24.0))
}

#[cfg(all(test, not(target_arch = "wasm32")))]
#[path = "widgets_tests.rs"]
mod tests;
