use rune::tok::Family;
use std::num::NonZeroU8;

use rune::{Align, Color, El, LineHeightMode, MiddleTruncate, TextCase, TextShadow, TextStyle};

use rune_effect_js::Data;
use super::values::{self, field, field_num};
use super::{Cx, Env, Step, bad, flag, one_of, opt};
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    color: Option<Color>,
}

fn is_text_shadow(v: &Data) -> bool {
    let Data::Map(fields) = v else { return false };
    fields.iter().all(|(k, x)| match &**k {
        "x" | "y" | "blur" => matches!(x, Data::Nil) || x.as_f32().is_some_and(|n| n.is_finite()),
        "color" => matches!(x, Data::Nil) || values::is_color(x),
        _ => false,
    })
}

fn is_line(v: &Data) -> bool {
    matches!(v, Data::Bool(_)) || values::is_color(v)
}

/// One `textDecoration` line: `{ line, style, color, thickness, offset, start, end }`.
fn is_decoration(v: &Data) -> bool {
    let Data::Map(fields) = v else { return false };
    let num = |x: &Data| x.as_f32().is_some_and(f32::is_finite);
    field(v, "line").is_some()
        && fields.iter().all(|(k, x)| match &**k {
            _ if matches!(x, Data::Nil) => true,
            "line" => matches!(x.as_str(), Some("underline" | "overline" | "line-through")),
            "style" => matches!(x.as_str(), Some("solid" | "double" | "dotted" | "dashed" | "wavy")),
            "color" => values::is_color(x),
            "thickness" | "offset" | "start" | "end" => num(x),
            _ => false,
        })
}

/// `truncate: { tail, ellipsis }`: cut in the middle, keeping `tail` characters at its end.
fn middle(v: &Data) -> Option<MiddleTruncate> {
    let Data::Map(fields) = v else { return None };
    let mut m = MiddleTruncate::new();
    for (k, x) in fields {
        m = match (&**k, x) {
            (_, Data::Nil) => m,
            ("tail", Data::Num(n)) if n.is_finite() && *n >= 0.0 => m.tail_graphemes(*n as usize),
            ("ellipsis", Data::Str(s)) if s.len() <= 16 => m.ellipsis(s.to_string()),
            _ => return None,
        };
    }
    Some(m)
}

/// `textColumns`: a count, or `{ count, gap }` (gap in points, 16 when left out).
fn columns(v: &Data) -> Option<(usize, f32)> {
    let count = v.as_f32().or_else(|| field_num(v, "count")).filter(|n| (1.0..=16.0).contains(n))?;
    let gap = field_num(v, "gap").unwrap_or(16.0);
    (gap.is_finite() && gap >= 0.0).then_some((count as usize, gap))
}

fn line_height_mode(s: &str) -> Option<LineHeightMode> {
    Some(match s {
        "relative" => LineHeightMode::Relative,
        "absolute" => LineHeightMode::Absolute,
        "font-metrics" => LineHeightMode::FontMetrics,
        "top-aligned" => LineHeightMode::TopAligned,
        _ => return None,
    })
}

/// `"chromium"`, or `{ highlight, ink, inactive, inactiveInk }`.
fn is_selection_style(v: &Data) -> bool {
    match v {
        Data::Str(s) => &**s == "chromium",
        Data::Map(fields) => {
            field(v, "highlight").is_some_and(values::is_color)
                && fields.iter().all(|(k, x)| {
                    matches!(&**k, "highlight" | "ink" | "inactive" | "inactiveInk") && (matches!(x, Data::Nil) || values::is_color(x))
                })
        }
        _ => false,
    }
}

fn selection_style(env: &Env, v: &Data) -> Option<rune::SelectionStyle> {
    if v.as_str() == Some("chromium") {
        return Some(rune::SelectionStyle::chromium());
    }
    let color = |k: &str| field(v, k).and_then(|c| values::color(env, c));
    let highlight = color("highlight")?;
    let style = rune::SelectionStyle::new(highlight);
    let style = opt_style(style, color("ink"), |s, c| s.ink(c));
    Some(match (color("inactive"), color("inactiveInk")) {
        (None, None) => style,
        (inactive, ink) => style.inactive(inactive.unwrap_or(highlight), ink),
    })
}

/// `caretStyle: { width, inset, radius, pulse }`: points, and a full pulse in milliseconds for a
/// caret that fades instead of blinking.
fn caret_style(v: &Data) -> Option<rune::CaretStyle> {
    let Data::Map(fields) = v else { return None };
    let mut c = rune::CaretStyle::new();
    for (k, x) in fields {
        if matches!(x, Data::Nil) {
            continue;
        }
        let n = x.as_f32().filter(|n| n.is_finite() && *n >= 0.0)?;
        c = match &**k {
            "width" => c.width(n),
            "inset" => c.inset(n),
            "radius" => c.radius(n),
            "pulse" => c.pulse(std::time::Duration::from_millis(n.min(120_000.0) as u64)),
            _ => return None,
        };
    }
    Some(c)
}

/// `lineLayouts`: by source line, `{ firstLineX, wrapX, nowrap }` (points from the line's start for
/// its first and wrapped lines, and whether it wraps), or null for a plain line.
fn line_layouts(v: &Data) -> Option<Vec<rune::LineLayout>> {
    let Data::List(lines) = v else { return None };
    if lines.len() > 16_384 {
        return None;
    }
    let one = |x: &Data| {
        let mut out = rune::LineLayout::default();
        let Data::Map(fields) = x else { return matches!(x, Data::Nil).then_some(out) };
        for (k, y) in fields {
            match (&**k, y) {
                (_, Data::Nil) => {}
                ("firstLineX", Data::Num(n)) if n.is_finite() => out.first_line_x = *n as f32,
                ("wrapX", Data::Num(n)) if n.is_finite() => out.wrap_x = *n as f32,
                ("nowrap", Data::Bool(b)) => out.nowrap = *b,
                _ => return None,
            }
        }
        Some(out)
    };
    lines.iter().map(one).collect()
}

fn opt_style<T>(s: rune::SelectionStyle, v: Option<T>, f: impl FnOnce(rune::SelectionStyle, T) -> rune::SelectionStyle) -> rune::SelectionStyle {
    match v {
        Some(x) => f(s, x),
        None => s,
    }
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let string = |want: &str| match v {
        Data::Str(s) if s.len() <= 256 => Ok(()),
        _ => bad(prop, v, want),
    };
    Some(match prop {
        Prop::Color | Prop::SelectionColor | Prop::CaretColor => super::paint::color(prop, v),
        Prop::TextAlign => one_of(prop, v, &["start", "center", "end", "justify", "justify-fit"]),
        Prop::AlignY => one_of(prop, v, &["start", "center", "end"]),
        Prop::TextCase => one_of(prop, v, &["upper", "lower"]),
        Prop::Weight => match v {
            Data::Num(_) => Ok(()),
            Data::Str(s) if weight(s).is_some() => Ok(()),
            _ => bad(prop, v, "regular, medium, semibold, bold or a number"),
        },
        Prop::Truncate => match v {
            Data::Bool(_) => Ok(()),
            Data::Map(_) if middle(v).is_some() => Ok(()),
            Data::Map(_) => bad(prop, v, "{ tail, ellipsis } for a cut in the middle"),
            _ => one_of(prop, v, &["end", "middle", "start"]),
        },
        Prop::TextColumns => match columns(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a number of columns (1 to 16), or { count, gap }"),
        },
        Prop::LineHeightMode => one_of(prop, v, &["relative", "absolute", "font-metrics", "top-aligned"]),
        Prop::BaselineOffset => match v.as_f32() {
            Some(n) if n.is_finite() => Ok(()),
            _ => bad(prop, v, "points to raise the span by"),
        },
        Prop::A11yText | Prop::ReplaceWith => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "a string"),
        },
        Prop::TruncateFade => match v {
            Data::Bool(_) => Ok(()),
            Data::Num(n) if n.is_finite() && *n > 0.0 => Ok(()),
            _ => bad(prop, v, "a boolean or a fade width in em"),
        },
        Prop::TextStroke => match values::field(v, "width").and_then(Data::as_f32).zip(values::field(v, "color")) {
            Some((w, c)) if w >= 0.0 && values::is_color(c) => Ok(()),
            _ => bad(prop, v, "{ width, color }"),
        },
        Prop::TextShadow => match v {
            Data::List(l) if l.len() <= 8 && l.iter().all(is_text_shadow) => Ok(()),
            v if is_text_shadow(v) => Ok(()),
            _ => bad(prop, v, "{ x, y, blur, color } or a list of up to 8"),
        },
        Prop::Underline | Prop::Strike | Prop::Overline | Prop::DoubleUnderline | Prop::DoubleStrike => match is_line(v) {
            true => Ok(()),
            false => bad(prop, v, "a boolean or a colour"),
        },
        Prop::TextDecoration => match v {
            Data::List(l) if l.len() <= 64 && l.iter().all(is_decoration) => Ok(()),
            v if is_decoration(v) => Ok(()),
            _ => bad(prop, v, "{ line, style, color, thickness, offset, start, end } or a list of up to 64"),
        },
        Prop::Highlights => match v {
            Data::List(l) if l.len() <= 512 && l.iter().all(|h| field_num(h, "start").is_some() && field_num(h, "end").is_some()) => Ok(()),
            _ => bad(prop, v, "a list of { start, end, color, fg, radius } in UTF-16 code units"),
        },
        Prop::HighlightText => match v {
            Data::Str(_) => Ok(()),
            Data::Map(_) if field(v, "text").is_some_and(|t| matches!(t, Data::Str(_))) => Ok(()),
            _ => bad(prop, v, "the text to mark, or { text, color, fg }"),
        },
        Prop::Features | Prop::Variations => string("CSS OpenType settings such as \"'tnum' 1\""),
        Prop::Family => string("a font family name or a CSS family list"),
        Prop::Href => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "a URL"),
        },
        Prop::Wrap => match v {
            Data::Bool(_) => Ok(()),
            _ => one_of(prop, v, &["anywhere", "greedy"]),
        },
        Prop::Mono
        | Prop::Italic
        | Prop::NoWrap
        | Prop::Selectable
        | Prop::Tabular
        | Prop::ByLine
        | Prop::DirByParagraph
        | Prop::CaretBlink
        | Prop::SelectionGroup
        | Prop::SelectionEnabled
        | Prop::RoundedLines
        | Prop::CaretBrowsing
        | Prop::LinkMenu
        | Prop::CaretRowStops
        | Prop::TrailingSpaceOnDoubleClick
        | Prop::Conceal => flag(prop, v),
        Prop::HangingIndentChars => match v.as_f32() {
            Some(n) if n.is_finite() && (0.0..=256.0).contains(&n) => Ok(()),
            _ => bad(prop, v, "a number of characters"),
        },
        Prop::LinkCursor => match v {
            Data::Str(s) if super::interaction::cursor(s).is_some() => Ok(()),
            _ => bad(prop, v, "a CSS cursor name"),
        },
        Prop::SelectionStyle => match is_selection_style(v) {
            true => Ok(()),
            false => bad(prop, v, "\"chromium\" or { highlight, ink, inactive, inactiveInk }"),
        },
        Prop::CaretStyle => match caret_style(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "{ width, inset, radius, pulse } in points, pulse in milliseconds"),
        },
        Prop::LineLayouts => match line_layouts(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a list of { firstLineX, wrapX, nowrap } or null, one by source line"),
        },
        _ => return None,
    })
}

pub fn weight(s: &str) -> Option<f32> {
    Some(match s {
        "regular" => 400.0,
        "medium" => 500.0,
        "semibold" => 600.0,
        "bold" => 700.0,
        _ => return None,
    })
}

fn family(s: &str) -> Option<Family> {
    Some(match s {
        "sans" => Family::Sans,
        "mono" => Family::Mono,
        "system-mono" => Family::SystemMono,
        s => Family::Named(crate::intern::str(s)?),
    })
}

pub fn text_style(props: &[(Prop, Data)], env: &Env) -> TextStyle {
    let mut t = env.text;
    let (mut features, mut tabular) = (None, false);
    for (p, v) in props {
        match (p, v) {
            (Prop::Size, Data::Num(n)) => t.size = *n as f32,
            (Prop::Weight, Data::Num(n)) => t.weight = *n as f32,
            (Prop::Weight, Data::Str(s)) => t.weight = weight(s).unwrap_or(t.weight),
            (Prop::LineHeight, Data::Num(n)) => t = t.lh(*n as f32),
            (Prop::Tracking, Data::Num(n)) => t = t.tracking(*n as f32),
            (Prop::Mono, Data::Bool(true)) => t = t.mono(),
            (Prop::Italic, Data::Bool(true)) => t = t.italic(),
            (Prop::Family, Data::Str(s)) => t = family(s).map_or(t, |f| t.family(f)),
            (Prop::Features, Data::Str(s)) => features = Some(s.to_string()),
            (Prop::Tabular, Data::Bool(on)) => tabular = *on,
            (Prop::Variations, Data::Str(s)) => t = crate::intern::str(s).map_or(t, |s| t.variations(s)),
            (Prop::OpticalSize, Data::Num(n)) if *n > 0.0 => t = t.optical_size(*n as f32),
            _ => {}
        }
    }
    let features = match (features, tabular) {
        (Some(f), true) => Some(format!("'tnum' 1, {f}")),
        (None, true) => Some("'tnum' 1".to_owned()),
        (f, false) => f,
    };
    match features.as_deref().and_then(crate::intern::str) {
        Some(f) => t.features(f),
        None => t,
    }
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32().filter(|n| n.is_finite());
    let flag = v.as_bool().unwrap_or(false);
    let color = || values::color(cx.env, v);
    // These apply to containers as well as texts.
    match prop {
        Prop::Color => {
            p.color = color();
            return Step::Done(e);
        }
        Prop::SelectionGroup => return Step::Done(e.selection_group(flag)),
        Prop::SelectionEnabled => return Step::Done(e.selection_enabled(flag)),
        Prop::SelectionColor => return Step::Done(opt(e, color(), |e, c| e.selection_color(c))),
        Prop::CaretColor => return Step::Done(opt(e, color(), |e, c| e.caret_color(c))),
        Prop::CaretBlink => return Step::Done(e.caret_blink(flag)),
        Prop::CaretStyle => return Step::Done(opt(e, caret_style(v), |e, c| e.caret_style(c))),
        Prop::CaretBrowsing => return Step::Done(e.caret_browsing(flag)),
        Prop::CaretRowStops => return Step::Done(e.caret_row_stops(flag)),
        Prop::TrailingSpaceOnDoubleClick => return Step::Done(e.trailing_space_on_double_click(flag)),
        _ => {}
    }
    if !cx.text {
        return Step::Pass(e);
    }
    Step::Done(match prop {
        Prop::Wrap => match v {
            Data::Bool(true) => e.wrap(),
            Data::Str(s) if &**s == "anywhere" => e.wrap_anywhere(),
            Data::Str(s) if &**s == "greedy" => e.wrap().wrap_greedy(),
            _ => e,
        },
        Prop::NoWrap if flag => e.single_line(),
        Prop::Truncate => match v {
            Data::Bool(true) => e.truncate(),
            Data::Str(s) if &**s == "end" => e.truncate(),
            Data::Str(s) if &**s == "middle" => e.truncate_middle(),
            Data::Str(s) if &**s == "start" => e.truncate_head(),
            v => opt(e, middle(v), |e, m| e.truncate_middle_with(m)),
        },
        Prop::TextColumns => opt(e, columns(v), |e, (count, gap)| e.text_columns(count, gap)),
        Prop::LineHeightMode => opt(e, v.as_str().and_then(line_height_mode), |e, m| e.line_height_mode(m)),
        Prop::TabSize => opt(e, num.filter(|n| *n >= 1.0).and_then(|n| NonZeroU8::new(n.min(255.0) as u8)), |e, c| e.mono_tab_columns(c)),
        Prop::TruncateFade => match v {
            Data::Bool(true) => e.truncate_fade(),
            Data::Num(em) => e.truncate_fade_width(*em as f32),
            _ => e,
        },
        Prop::MaxLines => opt(e, num, |e, n| e.max_lines(n.max(0.0) as usize)),
        Prop::Selectable => e.selectable(flag),
        Prop::TextAlign => match v.as_str() {
            Some("center") => e.align(Align::Center),
            Some("end") => e.align(Align::End),
            Some("justify") => e.justify(),
            Some("justify-fit") => e.justify_total_fit(),
            _ => e.align(Align::Start),
        },
        Prop::AlignY => match v.as_str() {
            Some("center") => e.align_y(Align::Center),
            Some("end") => e.align_y(Align::End),
            _ => e.align_y(Align::Start),
        },
        Prop::TextCase => match v.as_str() {
            Some("upper") => e.text_case(TextCase::Uppercase),
            Some("lower") => e.text_case(TextCase::Lowercase),
            _ => e,
        },
        Prop::Indent => opt(e, num, |e, n| e.text_indent(n)),
        Prop::HangingIndent => opt(e, num, |e, n| e.hanging_indent(n)),
        Prop::HangingIndentChars => opt(e, num.filter(|n| *n >= 0.0), |e, n| e.hanging_indent_chars(n as usize)),
        Prop::LinkCursor => opt(e, v.as_str().and_then(super::interaction::cursor), |e, c| e.link_cursor(c)),
        Prop::LinkMenu => e.link_menu(flag),
        Prop::SelectionStyle => opt(e, selection_style(cx.env, v), |e, s| e.selection_style(s)),
        Prop::TextStroke => match (field_num(v, "width"), field(v, "color").and_then(|c| values::color(cx.env, c))) {
            (Some(w), Some(c)) => e.text_stroke(w, c),
            _ => e,
        },
        Prop::TextShadow => {
            let one = |s: &Data| {
                let color = field(s, "color").and_then(|c| values::color(cx.env, c)).unwrap_or_else(|| Color::BLACK.alpha(0.5));
                TextShadow::new(field_num(s, "x").unwrap_or(0.0), field_num(s, "y").unwrap_or(0.0), field_num(s, "blur").unwrap_or(0.0), color)
            };
            match v {
                Data::List(l) => e.text_shadows(l.iter().map(one)),
                v => e.text_shadows([one(v)]),
            }
        }
        Prop::LineLayouts => opt(e, line_layouts(v), |e, l| e.line_layouts(l)),
        Prop::ByLine if flag => e.by_line(),
        Prop::RoundedLines if flag => e.rounded_lines(),
        // The text reads these when it is built (`rich`), or once it holds its spans.
        Prop::TextGradient
        | Prop::Highlights
        | Prop::HighlightText
        | Prop::Underline
        | Prop::Strike
        | Prop::Overline
        | Prop::DoubleUnderline
        | Prop::DoubleStrike
        | Prop::TextDecoration => e,
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(e: El, p: Pending, cx: &Cx) -> El {
    if cx.text {
        let e = e.font(text_style(cx.props, cx.env)).color(p.color.unwrap_or_else(|| cx.env.text_color()));
        super::paint::text_gradient(e, cx.props, cx)
    } else {
        opt(e, p.color, |e, c| e.color(c))
    }
}

/// `dirByParagraph` lays each paragraph out in its own direction; Rune takes it last.
pub(super) fn after_children(e: El, props: &[(Prop, Data)]) -> El {
    if props.iter().any(|(p, v)| *p == Prop::DirByParagraph && *v == Data::Bool(true)) { e.dir_by_paragraph() } else { e }
}

#[cfg(test)]
#[path = "text_tests.rs"]
mod tests;
