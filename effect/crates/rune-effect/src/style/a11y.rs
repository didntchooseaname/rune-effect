use rune::El;

use rune_effect_js::Data;
use super::{Cx, Step, bad, flag, label, one_of, opt, string};
use crate::protocol::Prop;

#[derive(Default)]
pub(super) struct Pending {
    selected: bool,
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
        Prop::Controls | Prop::LabelledBy | Prop::DescribedBy | Prop::ActiveDescendant => match v {
            Data::Str(_) => Ok(()),
            _ => bad(prop, v, "an element id"),
        },
        Prop::Label | Prop::Help => string(prop, v),
        Prop::Role => match v.as_str().and_then(role) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a supported WAI-ARIA role"),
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
        | Prop::DirectionalFocus => flag(prop, v),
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
        "complementary", "contentinfo", "log", "marquee", "note", "figure", "scrollbar",
    ];
    ROLES.iter().copied().find(|r| *r == s)
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32();
    let flag = v.as_bool().unwrap_or(false);
    Step::Done(match prop {
        Prop::Role => opt(e, v.as_str().and_then(role), |e, r| e.role(r)),
        Prop::Label => opt(e, label(v), |e, s| e.label(s)),
        Prop::Help => opt(e, label(v), |e, s| e.help(s)),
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
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(mut e: El, p: &Pending, cx: &Cx) -> El {
    if p.selected {
        if let Some(c) = cx.env.color("hover") {
            e = e.fill(c);
        }
        e = e.focus_selected(true);
    }
    e
}
