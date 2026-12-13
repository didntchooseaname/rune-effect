use rune_effect_js::Data;

use crate::protocol::Prop;
use crate::tree::Node;

pub(crate) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let name = prop.name();
    let bad = |want: &str| Some(Err(format!("`{name}` must be {want}, got {}", v.kind())));
    let finite = |x: &Data| matches!(x, Data::Num(n) if n.is_finite());
    if matches!(v, Data::Nil) {
        return Some(Ok(()));
    }
    match prop {
        Prop::Source
        | Prop::Language
        | Prop::Before
        | Prop::After
        | Prop::Patch
        | Prop::Path
        | Prop::Unit
        | Prop::SelectedKey
        | Prop::Text
        | Prop::Title
        | Prop::Description
        | Prop::ZoomLevel
        | Prop::Marker => match v {
            Data::Str(_) | Data::Num(_) => Some(Ok(())),
            _ => bad("a string"),
        },
        Prop::Streaming
        | Prop::LineNumbers
        | Prop::Spellcheck
        | Prop::Split
        | Prop::Playing
        | Prop::Muted
        | Prop::Striped
        | Prop::StreamingMotion
        | Prop::ShortcutKeycaps
        | Prop::LineCursor
        | Prop::RouteToFocus
        | Prop::Essential => {
            match v {
                Data::Bool(_) => Some(Ok(())),
                _ => bad("a boolean"),
            }
        }
        Prop::SoftWrap => match v {
            Data::Bool(_) => Some(Ok(())),
            Data::Str(s) if &**s == "anywhere" => Some(Ok(())),
            _ => bad("a boolean or \"anywhere\""),
        },
        Prop::RevealUnit => match v.as_str() {
            Some("word" | "grapheme") => Some(Ok(())),
            _ => bad("word or grapheme"),
        },
        Prop::LinkPills => match v {
            Data::List(l) if l.iter().all(|x| matches!(x.get("prefix"), Some(Data::Str(_)))) => Some(Ok(())),
            _ => bad("a list of { prefix, fill, color, ring, ringWidth, radius, image }"),
        },
        Prop::MarkedLines => match v {
            Data::List(l) if l.iter().all(|x| matches!(x.get("line"), Some(Data::Num(_)))) => Some(Ok(())),
            _ => bad("a list of { file, side, line }"),
        },
        Prop::Folds => match v {
            Data::List(l) if l.iter().all(|x| matches!((x.get("start"), x.get("end")), (Some(Data::Num(_)), Some(Data::Num(_))))) => {
                Some(Ok(()))
            }
            _ => bad("a list of { start, end, collapsed }"),
        },
        Prop::MinApplies => match v.as_str() {
            Some("layout" | "changes") => Some(Ok(())),
            _ => bad("layout or changes"),
        },
        Prop::Icon => match v {
            Data::Str(_) | Data::Bool(false) => Some(Ok(())),
            _ => bad("SVG markup, or false"),
        },
        Prop::OverlayScrim => match crate::style::values::is_color(v) {
            true => Some(Ok(())),
            false => bad("a colour"),
        },
        Prop::Dialect => match v {
            Data::Map(fields)
                if fields.iter().all(|(k, x)| {
                    matches!(&**k, "autolink" | "hardBreaks" | "htmlAsText" | "mathAllowSuffix") && matches!(x, Data::Nil | Data::Bool(_))
                }) =>
            {
                Some(Ok(()))
            }
            _ => bad("{ autolink, hardBreaks, htmlAsText, mathAllowSuffix }"),
        },
        Prop::DiffColors => match v {
            Data::Map(fields) if fields.iter().all(|(_, x)| matches!(x, Data::Nil | Data::Str(_) | Data::Map(_))) => Some(Ok(())),
            _ => bad("an object of colours"),
        },
        Prop::Precision => match v.as_str() {
            Some("exact" | "keyframe") => Some(Ok(())),
            _ => bad("exact or keyframe"),
        },
        Prop::PillStyle => match v {
            Data::Map(fields) if fields.iter().all(|(k, x)| matches!(&**k, "fill" | "color") && matches!(x, Data::Nil | Data::Str(_))) => {
                Some(Ok(()))
            }
            _ => bad("{ fill, color }"),
        },
        Prop::Reveal
        | Prop::TabSize
        | Prop::Decimals
        | Prop::Rate
        | Prop::Time
        | Prop::MaxSize
        | Prop::Fps
        | Prop::Period
        | Prop::MaxLabels
        | Prop::OverlayBelow
        | Prop::FirstLine
        | Prop::ActiveLine
        | Prop::Lines => match v {
            Data::Num(n) if n.is_finite() && *n >= 0.0 => Some(Ok(())),
            _ => bad("a non-negative number"),
        },
        Prop::Volume | Prop::Progress | Prop::Ratio => match v {
            Data::Num(n) if (0.0..=1.0).contains(n) => Some(Ok(())),
            _ => bad("a number from 0 to 1"),
        },
        Prop::Selection => match v {
            Data::List(l) if l.len() == 2 && l.iter().all(|x| matches!(x, Data::Num(n) if *n >= 0.0)) => Some(Ok(())),
            _ => bad("[anchor, focus]"),
        },
        Prop::Domain | Prop::ContentSize | Prop::MinSizes => match v {
            Data::List(l) if l.len() == 2 && l.iter().all(finite) => Some(Ok(())),
            _ => bad("a pair of numbers"),
        },
        Prop::Sort => match v {
            Data::List(l) if l.len() == 2 && matches!(l[1].as_str(), Some("ascending" | "descending")) && l[0].as_str().is_some() => {
                Some(Ok(()))
            }
            _ => bad("[column, \"ascending\" | \"descending\"]"),
        },
        Prop::Labels | Prop::ExpandedKeys | Prop::Keys | Prop::Swatches | Prop::LinkTargets => match v {
            Data::List(l) if l.iter().all(|x| matches!(x, Data::Str(_) | Data::Num(_))) => Some(Ok(())),
            _ => bad("a list of strings"),
        },
        Prop::Bars | Prop::Series | Prop::Columns | Prop::Rows | Prop::Items | Prop::TextLinks => match v {
            Data::List(l) if l.iter().all(|x| matches!(x, Data::Map(_))) => Some(Ok(())),
            _ => bad("a list of objects"),
        },
        Prop::Variant => match v.as_str() {
            Some("neutral" | "accent" | "subtle" | "ghost" | "info" | "warning" | "danger" | "success") => Some(Ok(())),
            _ => bad("one of neutral, accent, subtle, ghost, info, warning, danger, success"),
        },
        _ => None,
    }
}

pub(crate) fn str(n: &Node, p: Prop) -> Option<&str> {
    n.prop(p).and_then(Data::as_str)
}

/// A string or a number, as text.
pub(crate) fn text(n: &Node, p: Prop) -> Option<String> {
    match n.prop(p)? {
        Data::Str(s) => Some(s.to_string()),
        Data::Num(v) => Some(v.to_string()),
        _ => None,
    }
}

pub(crate) fn num(n: &Node, p: Prop) -> Option<f32> {
    n.prop(p).and_then(Data::as_f32).filter(|v| v.is_finite())
}

pub(crate) fn flag(n: &Node, p: Prop) -> bool {
    n.prop(p).and_then(Data::as_bool).unwrap_or(false)
}

#[cfg_attr(not(feature = "code"), allow(dead_code))]
pub(crate) fn flag_or(n: &Node, p: Prop, default: bool) -> bool {
    n.prop(p).and_then(Data::as_bool).unwrap_or(default)
}

pub(crate) fn strings(d: Option<&Data>) -> Vec<String> {
    match d {
        Some(Data::List(l)) => l.iter().filter_map(data_text).collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn data_text(d: &Data) -> Option<String> {
    match d {
        Data::Str(s) => Some(s.to_string()),
        Data::Num(v) => Some(v.to_string()),
        _ => None,
    }
}

pub(crate) fn pair(n: &Node, p: Prop) -> Option<[f32; 2]> {
    match n.prop(p)? {
        Data::List(l) => Some([l.first()?.as_f32()?, l.get(1)?.as_f32()?]),
        _ => None,
    }
}

/// A point size for `w` or `h`, when it is a number.
pub(crate) fn points(n: &Node, p: Prop) -> Option<f32> {
    match n.prop(p)? {
        Data::Num(v) if v.is_finite() => Some(*v as f32),
        _ => None,
    }
}

/// The byte offset in `text` of a JavaScript (UTF-16) index, clamped to the text.
pub(crate) fn byte_of(text: &str, utf16: usize) -> usize {
    let mut units = 0;
    for (byte, c) in text.char_indices() {
        if units >= utf16 {
            return byte;
        }
        units += c.len_utf16();
    }
    text.len()
}

/// The JavaScript (UTF-16) index of a byte offset in `text`.
pub(crate) fn utf16_of(text: &str, byte: usize) -> usize {
    let byte = byte.min(text.len());
    text.char_indices().take_while(|(b, _)| *b < byte).map(|(_, c)| c.len_utf16()).sum()
}
