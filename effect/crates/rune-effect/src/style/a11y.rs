use rune::{AutoComplete, El, HelpKey, LiveRegion};

use rune_effect_js::Data;
use super::values::{field, nums};
use super::{Cx, Step, bad, flag, label, one_of, opt, string};
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    selected: bool,
    pos_in_set: Option<usize>,
    set_size: Option<usize>,
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Range => match v {
            Data::List(l) if l.len() == 3 && l.iter().all(|x| matches!(x, Data::Num(n) if n.is_finite())) => Ok(()),
            _ => bad(prop, v, "[value, min, max]"),
        },
        Prop::HasPopup => one_of(prop, v, &["menu", "listbox", "tree", "grid", "dialog"]),
        Prop::Orientation => one_of(prop, v, &["horizontal", "vertical"]),
        Prop::Current => one_of(prop, v, &["page", "step", "location", "date", "time", "true"]),
        Prop::Controls | Prop::LabelledBy | Prop::DescribedBy | Prop::ActiveDescendant | Prop::Owns | Prop::HelpAnchor => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "an element id"),
        },
        Prop::Label | Prop::Help | Prop::Description | Prop::RoleDescription | Prop::ValueText | Prop::TestId | Prop::KeyShortcuts => {
            string(prop, v)
        }
        Prop::Role => match v.as_str().and_then(role) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a supported WAI-ARIA role"),
        },
        Prop::Sorted => one_of(prop, v, &["ascending", "descending", "none"]),
        Prop::AutoComplete => one_of(prop, v, &["none", "inline", "list", "both"]),
        Prop::Live => one_of(prop, v, &["off", "polite", "assertive"]),
        Prop::HelpSide => one_of(prop, v, &["top", "bottom", "left", "right"]),
        Prop::PosInSet | Prop::SetSize | Prop::RowIndex | Prop::ColIndex | Prop::RowSpan | Prop::ColSpan | Prop::ListStart => {
            match v.as_f32() {
                Some(n) if n.is_finite() && n >= 1.0 => Ok(()),
                _ => bad(prop, v, "a whole number from 1"),
            }
        }
        Prop::RowCount | Prop::ColCount => match v.as_f32() {
            Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
            _ => bad(prop, v, "a count"),
        },
        Prop::HelpDelay => match v.as_f32() {
            Some(n) if (0.0..=60.0).contains(&n) => Ok(()),
            _ => bad(prop, v, "seconds"),
        },
        Prop::HelpKeys => match v {
            Data::List(l) if l.len() <= 8 && l.iter().all(|k| matches!(k, Data::Str(_))) => Ok(()),
            _ => bad(prop, v, "a list of key names"),
        },
        Prop::Actions => match v {
            Data::List(l) if l.len() <= 16 && l.iter().all(|a| action(a).is_some()) => Ok(()),
            _ => bad(prop, v, "a list of action names or { name, label }"),
        },
        Prop::HelpRows => match v {
            Data::List(l) if l.len() <= 8 && l.iter().all(|r| help_row(r).is_some()) => Ok(()),
            _ => bad(prop, v, "a list of up to 8 rows: text, or { text, keys }"),
        },
        Prop::Expanded
        | Prop::Mixed
        | Prop::FocusGroup
        | Prop::Modal
        | Prop::TabStop
        | Prop::ReadOnly
        | Prop::Checked
        | Prop::Disabled
        | Prop::Selected
        | Prop::Focusable
        | Prop::Autofocus
        | Prop::DirectionalFocus
        | Prop::Busy
        | Prop::Invalid
        | Prop::Required
        | Prop::Multiselectable
        | Prop::A11yHidden
        | Prop::Unselectable
        | Prop::HelpOpen
        | Prop::HelpWhenTruncated
        | Prop::A11yClip
        | Prop::A11ySelected
        | Prop::A11yFocused
        | Prop::A11yModal
        | Prop::A11yOmitBounds => flag(prop, v),
        Prop::A11yScrollY => match nums::<3>(v) {
            Some([_, min, max]) if min <= max => Ok(()),
            _ => bad(prop, v, "[offset, min, max] in points"),
        },
        _ => return None,
    })
}

pub fn role(s: &str) -> Option<&'static str> {
    const ROLES: &[&str] = &[
        "none", "group", "region", "button", "link", "switch", "checkbox", "radio", "radiogroup", "tab", "tablist",
        "tabpanel", "list", "listitem", "listbox", "option", "menu", "menubar", "menuitem", "menuitemcheckbox",
        "menuitemradio", "heading", "img", "status", "timer", "alert", "alertdialog", "slider", "spinbutton",
        "textbox", "searchbox", "progressbar", "meter", "dialog", "combobox", "tooltip", "toolbar", "tree",
        "treeitem", "grid", "row", "gridcell", "separator", "navigation", "main", "form", "article", "banner",
        "complementary", "contentinfo", "log", "marquee", "note", "figure", "scrollbar", "text", "icon", "image",
        "paragraph", "label", "mark", "code", "blockquote", "document", "table", "rowgroup", "cell", "columnheader",
        "rowheader", "treegrid", "search", "feed", "terminal", "canvas", "window", "toggle", "segmented", "segment",
        "swatch", "section-header", "list-marker", "presentation",
    ];
    ROLES.iter().copied().find(|r| *r == s)
}

/// One custom accessibility action: a name, or `{ name, label }`.
fn action(a: &Data) -> Option<(String, String)> {
    match a {
        Data::Str(name) if !name.is_empty() => Some((name.to_string(), name.to_string())),
        a => {
            let name = field(a, "name").and_then(Data::as_str).filter(|n| !n.is_empty())?;
            let label = field(a, "label").and_then(Data::as_str).unwrap_or(name);
            Some((name.to_owned(), label.to_owned()))
        }
    }
}

/// `actions`: the custom actions an assistive technology offers on the element, as `(name, label)`.
pub(crate) fn actions(v: &Data) -> Vec<(String, String)> {
    match v {
        Data::List(l) => l.iter().filter_map(action).collect(),
        _ => Vec::new(),
    }
}

/// A tooltip row after `help`'s: its text, or `{ text, keys }`.
fn help_row(r: &Data) -> Option<(&str, &[Data])> {
    match r {
        Data::Str(s) => Some((&**s, &[][..])),
        r => {
            let text = field(r, "text")?.as_str()?;
            let keys = match field(r, "keys") {
                None => &[][..],
                Some(Data::List(l)) if l.len() <= 8 && l.iter().all(|k| matches!(k, Data::Str(_))) => l.as_slice(),
                _ => return None,
            };
            Some((text, keys))
        }
    }
}

fn help_key(s: &str) -> HelpKey {
    match s {
        "cmd" | "meta" => HelpKey::cmd(),
        "shift" => HelpKey::shift(),
        "option" | "alt" => HelpKey::option(),
        "ctrl" => HelpKey::ctrl(),
        "mod" if cfg!(target_os = "macos") => HelpKey::cmd(),
        "mod" => HelpKey::ctrl(),
        s => HelpKey::text(s),
    }
}

fn count(n: Option<f32>) -> Option<usize> {
    n.filter(|n| n.is_finite() && *n >= 0.0).map(|n| n as usize)
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32();
    let flag = v.as_bool().unwrap_or(false);
    Step::Done(match prop {
        Prop::Role => opt(e, v.as_str().and_then(role), |e, r| e.role(r)),
        Prop::Label => opt(e, label(v), |e, s| e.label(s)),
        Prop::Help if cx.has(Prop::HelpWhenTruncated, &Data::Bool(true)) => opt(e, label(v), |e, s| e.help_when_truncated(s)),
        Prop::Help => opt(e, label(v), |e, s| e.help(s)),
        Prop::HelpKeys => match v {
            Data::List(l) => e.help_keys(l.iter().filter_map(Data::as_str).map(help_key).collect::<Vec<_>>()),
            _ => e,
        },
        Prop::HelpRows => match v {
            Data::List(l) => l.iter().filter_map(help_row).fold(e, |e, (text, keys)| {
                let e = e.help_row(text);
                if keys.is_empty() { e } else { e.help_keys(keys.iter().filter_map(Data::as_str).map(help_key).collect::<Vec<_>>()) }
            }),
            _ => e,
        },
        Prop::HelpSide => match v.as_str() {
            Some("top") => e.help_side(rune::Side::Top),
            Some("left") => e.help_side(rune::Side::Left),
            Some("right") => e.help_side(rune::Side::Right),
            Some("bottom") => e.help_side(rune::Side::Bottom),
            _ => e,
        },
        Prop::HelpOpen => e.help_open(flag),
        Prop::HelpDelay => opt(e, num, |e, n| e.help_delay(n.into())),
        Prop::HelpAnchor => opt(e, v.as_str(), |e, k| e.help_anchor(k)),
        Prop::Description => opt(e, label(v), |e, s| e.description(s)),
        Prop::RoleDescription => opt(e, label(v), |e, s| e.role_description(s)),
        Prop::ValueText => opt(e, label(v), |e, s| e.a11y_value(s)),
        Prop::TestId => opt(e, label(v), |e, s| e.test_id(s)),
        Prop::KeyShortcuts => opt(e, label(v), |e, s| e.shortcut_hint(s)),
        Prop::Href => opt(e, v.as_str(), |e, s| e.href(s)),
        Prop::Checked => e.checked(flag),
        // A disabled element that stays focusable is only announced as disabled.
        Prop::Disabled if flag && cx.has(Prop::Focusable, &Data::Bool(true)) => e.aria_disabled(true),
        Prop::Disabled => e.disabled(flag),
        Prop::Selected => {
            p.selected = flag;
            e
        }
        Prop::Focusable => e.focusable(flag),
        Prop::Expanded => e.expanded(flag),
        Prop::HasPopup => match v.as_str() {
            Some("menu") => e.has_popup(rune::HasPopup::Menu),
            Some("listbox") => e.has_popup(rune::HasPopup::Listbox),
            Some("tree") => e.has_popup(rune::HasPopup::Tree),
            Some("grid") => e.has_popup(rune::HasPopup::Grid),
            Some("dialog") => e.has_popup(rune::HasPopup::Dialog),
            _ => e,
        },
        // Rune names one controlled element: the first of an ARIA id list.
        Prop::Controls => opt(e, v.as_str().and_then(|s| s.split_whitespace().next()), |e, k| e.controls(k)),
        Prop::LabelledBy => opt(e, v.as_str(), |e, k| e.labelled_by(k)),
        Prop::ActiveDescendant => opt(e, v.as_str(), |e, k| e.active_descendant(k)),
        Prop::DescribedBy => opt(e, v.as_str(), |e, k| e.described_by(k)),
        Prop::Owns => opt(e, v.as_str(), |e, k| e.owns(k)),
        Prop::Mixed if flag => e.checked_mixed(),
        Prop::Range => match v {
            Data::List(l) => match (l.first(), l.get(1), l.get(2)) {
                (Some(Data::Num(x)), Some(Data::Num(lo)), Some(Data::Num(hi))) => e.range_value(*x, *lo, *hi),
                _ => e,
            },
            _ => e,
        },
        Prop::Step => opt(e, num, |e, n| e.range_step(n.into())),
        Prop::Level => opt(e, num.filter(|n| *n >= 1.0), |e, n| e.level(n as u32)),
        Prop::Orientation => match v.as_str() {
            Some("horizontal") => e.orientation(rune::Orientation::Horizontal),
            Some("vertical") => e.orientation(rune::Orientation::Vertical),
            _ => e,
        },
        Prop::FocusGroup if flag => e.focus_group(),
        Prop::TabStop => e.focus_selected(flag),
        Prop::ReadOnly => e.read_only(flag),
        Prop::Autofocus if flag => e.autofocus(),
        Prop::DirectionalFocus if flag => e.directional_focus(),
        Prop::Current => match v.as_str() {
            Some("page") => e.current(rune::Current::Page),
            Some("step") => e.current(rune::Current::Step),
            Some("location") => e.current(rune::Current::Location),
            Some("date") => e.current(rune::Current::Date),
            Some("time") => e.current(rune::Current::Time),
            Some("true") => e.current(rune::Current::True),
            _ => e,
        },
        Prop::Busy => e.busy(flag),
        Prop::Invalid => e.invalid(flag),
        Prop::Required => e.required(flag),
        Prop::Multiselectable => e.multiselectable(flag),
        Prop::A11yHidden if flag => e.a11y_hidden(),
        Prop::Unselectable if flag => e.unselectable(),
        Prop::A11yClip if flag => e.a11y_clip(),
        Prop::A11yScrollY => opt(e, nums::<3>(v), |e, [at, min, max]| e.a11y_scroll_y(at.into(), min.into(), max.into())),
        Prop::A11ySelected => e.a11y_selected(flag),
        Prop::A11yFocused if flag => e.a11y_focused(),
        Prop::A11yModal if flag => e.a11y_modal(),
        Prop::A11yOmitBounds if flag => e.a11y_omit_bounds(),
        Prop::Sorted => match v.as_str() {
            Some("ascending") => e.sorted(Some(true)),
            Some("descending") => e.sorted(Some(false)),
            _ => e.sorted(None),
        },
        Prop::AutoComplete => match v.as_str() {
            Some("inline") => e.auto_complete(AutoComplete::Inline),
            Some("list") => e.auto_complete(AutoComplete::List),
            Some("both") => e.auto_complete(AutoComplete::Both),
            _ => e,
        },
        Prop::Live => match v.as_str() {
            Some("off") => e.live_region(LiveRegion::Off),
            Some("polite") => e.live_region(LiveRegion::Polite),
            Some("assertive") => e.live_region(LiveRegion::Assertive),
            _ => e,
        },
        Prop::PosInSet => {
            p.pos_in_set = count(num);
            e
        }
        Prop::SetSize => {
            p.set_size = count(num);
            e
        }
        Prop::ListStart => opt(e, count(num), |e, n| e.list_start(n as u64)),
        Prop::RowCount => opt(e, count(num), |e, n| e.row_count(n)),
        Prop::ColCount => opt(e, count(num), |e, n| e.column_count(n)),
        Prop::RowIndex => opt(e, count(num), |e, n| e.row_index(n)),
        Prop::ColIndex => opt(e, count(num), |e, n| e.column_index(n)),
        Prop::RowSpan => opt(e, count(num), |e, n| e.row_span(n)),
        Prop::ColSpan => opt(e, count(num), |e, n| e.column_span(n)),
        // Read with the element's events (`render`), and with `help`.
        Prop::Actions | Prop::HelpWhenTruncated => e,
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(mut e: El, p: &Pending, cx: &Cx) -> El {
    if let Some(pos) = p.pos_in_set {
        e = e.position_in_set(pos, p.set_size.unwrap_or(0));
    }
    if p.selected {
        if let Some(c) = cx.env.color("hover") {
            e = e.fill(c);
        }
        e = e.focus_selected(true);
    }
    e
}

#[cfg(test)]
#[path = "a11y_tests.rs"]
mod tests;
