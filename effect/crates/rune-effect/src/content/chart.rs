//! `barChart` and `lineChart`: rune-kit's charts. The hovered band is the host's.

use rune::El;
use rune_effect_js::Data;
use rune_kit::{BarChart, LineChart};

use super::props::{data_text, num, pair, str, strings};
use super::{Build, Content, Entry};
use crate::protocol::{Prop, Tag};
use crate::tree::NodeId;
use crate::{EffectUi, HostState};

#[derive(Default)]
pub(crate) struct ChartEntry {
    hovered: Option<usize>,
}

pub(crate) fn sync(content: &mut Content, id: NodeId) {
    content.entries.entry(id).or_insert_with(|| Entry::Chart(ChartEntry::default()));
}

fn hovered(ui: &EffectUi, id: NodeId) -> Option<usize> {
    match ui.content.entries.get(&id) {
        Some(Entry::Chart(c)) => c.hovered,
        _ => None,
    }
}

fn hover<S: HostState>(s: &mut S, id: NodeId, at: Option<usize>) {
    if let Some(Entry::Chart(c)) = super::entry_mut(s.effect_ui_mut(), id) {
        c.hovered = at;
    }
}

/// `unit` and `decimals` format the values a chart labels.
fn formatter(b: &Build<impl Sized>) -> impl Fn(f32) -> String + 'static {
    let unit = str(b.n, Prop::Unit).unwrap_or("").to_owned();
    let decimals = num(b.n, Prop::Decimals).map(|d| d.min(6.0) as usize);
    move |v| match decimals {
        Some(d) => format!("{v:.d$}{unit}"),
        None => format!("{v}{unit}"),
    }
}

fn values(d: Option<&Data>) -> Vec<f32> {
    match d {
        Some(Data::List(l)) => l.iter().map(|v| v.as_f32().unwrap_or(f32::NAN)).collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn build<S: HostState>(b: &Build<S>, tag: Tag) -> El {
    let (n, id) = (b.n, b.id);
    let label = str(n, Prop::Label).unwrap_or("").to_owned();
    let domain = pair(n, Prop::Domain);
    if tag == Tag::BarChart {
        let mut chart = BarChart::new(b.key.clone()).label(label).format(formatter(b)).hovered(hovered(b.ui, id));
        if let Some(Data::List(bars)) = n.prop(Prop::Bars) {
            for bar in bars {
                let name = bar.get("label").and_then(data_text).unwrap_or_default();
                chart = chart.bar(name, bar.get("value").and_then(Data::as_f32).unwrap_or(f32::NAN));
            }
        }
        if str(n, Prop::Orientation) == Some("horizontal") {
            chart = chart.horizontal();
        }
        if let Some([lo, hi]) = domain {
            chart = chart.range(lo, hi);
        }
        return chart.on_hover(move |s: &mut S, at| hover(s, id, at)).build(b.kit());
    }
    let mut chart = LineChart::new(b.key.clone())
        .label(label)
        .labels(strings(n.prop(Prop::Labels)))
        .format(formatter(b))
        .hovered(hovered(b.ui, id));
    if let Some(Data::List(series)) = n.prop(Prop::Series) {
        for s in series {
            let name = s.get("name").and_then(data_text).unwrap_or_default();
            let color = s.get("color").and_then(Data::as_str).and_then(|c| b.env.color(c));
            chart = match color {
                Some(c) => chart.series_colored(name, values(s.get("values")), c),
                None => chart.series(name, values(s.get("values"))),
            };
        }
    }
    if let Some([lo, hi]) = domain {
        chart = chart.range(lo, hi);
    }
    // 0 hides the labels under the plot; they still name the hovered point.
    if let Some(max) = num(n, Prop::MaxLabels) {
        chart = chart.max_x_labels(max as usize);
    }
    chart.on_hover(move |s: &mut S, at| hover(s, id, at)).build(b.kit())
}
