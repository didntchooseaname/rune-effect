use std::rc::Rc;

use rune::{Align, Color, Cursor, El, ScrollSpec, TextStyle};

use rune_effect_js::Data;
use crate::protocol::Prop;

pub type Palette = Rc<dyn Fn(&str, bool) -> Option<Color>>;

pub fn default_palette() -> Palette {
    let themes = [rune::tok::theme(false), rune::tok::theme(true)];
    Rc::new(move |name, dark| {
        let t = &themes[usize::from(dark)];
        Some(match name {
            "bg" => t.bg,
            "card" => t.card,
            "card-border" => t.card_border,
            "text" => t.text,
            "text-secondary" => t.text_secondary,
            "separator" => t.separator,
            "hover" => t.hover,
            "press" => t.press,
            "control-off" => t.control_off,
            "control-track" => t.control_track,
            "indicator" => t.indicator,
            "accent" => rune::tok::accent(0, dark),
            "transparent" => Color::TRANSPARENT,
            "white" => Color::WHITE,
            "black" => Color::BLACK,
            _ => return None,
        })
    })
}

#[derive(Clone)]
pub struct Env {
    pub dark: bool,
    pub reduced_motion: bool,
    pub palette: Palette,
    pub text: TextStyle,
}

impl Env {
    pub fn color(&self, name: &str) -> Option<Color> {
        if name.starts_with('#') { rune::color::hex(name) } else { (self.palette)(name, self.dark) }
    }

    pub fn text_color(&self) -> Color {
        self.color("text").unwrap_or(if self.dark { Color::WHITE } else { Color::BLACK })
    }
}

pub fn check(prop: Prop, v: &Data) -> Result<(), String> {
    let name = prop.name();
    let bad = |want: &str| Err(format!("`{name}` must be {want}, got {}", v.kind()));
    if matches!(v, Data::Nil) {
        return Ok(());
    }
    if let Some(checked) = crate::content::check(prop, v) {
        return checked;
    }
    match prop {
        Prop::Range => match v {
            Data::List(l) if l.len() == 3 && l.iter().all(|x| matches!(x, Data::Num(n) if n.is_finite())) => Ok(()),
            _ => bad("[value, min, max]"),
        },
        Prop::At | Prop::Origin | Prop::Translate => match v {
            Data::List(l) if l.len() == 2 && l.iter().all(|x| matches!(x, Data::Num(n) if n.is_finite())) => Ok(()),
            _ => bad("[x, y]"),
        },
        Prop::Virtual | Prop::Gesture => match v {
            Data::Map(_) => Ok(()),
            _ => bad("an object"),
        },
        Prop::Src => match v {
            Data::Str(_) | Data::Bytes(_) => Ok(()),
            _ => bad("a URL, a file path or bytes"),
        },
        Prop::Fit => one_of(v, name, &["contain", "cover", "fill"]),
        Prop::HasPopup => one_of(v, name, &["menu", "listbox", "tree", "grid", "dialog"]),
        Prop::Orientation => one_of(v, name, &["horizontal", "vertical"]),
        Prop::Side => one_of(v, name, &["top", "bottom", "left", "right", "inline-start", "inline-end"]),
        Prop::AnchorAlign => one_of(v, name, &["start", "center", "end"]),
        Prop::Dir => one_of(v, name, &["ltr", "rtl", "auto"]),
        Prop::Current => one_of(v, name, &["page", "step", "location", "date", "time", "true"]),
        Prop::Anchor => match v {
            Data::Str(_) => Ok(()),
            _ if rect_of(v).is_some() => Ok(()),
            _ => bad("an element id or a window rect [x, y, width, height]"),
        },
        Prop::Controls | Prop::LabelledBy | Prop::DescribedBy | Prop::ActiveDescendant | Prop::AnchorBoundary => match v {
            Data::Str(_) => Ok(()),
            _ => bad("an element id"),
        },
        Prop::Expanded
        | Prop::Mixed
        | Prop::FocusGroup
        | Prop::Modal
        | Prop::Layer
        | Prop::AnchorFit
        | Prop::Raise
        | Prop::TabStop
        | Prop::ReadOnly => {
            match v {
                Data::Bool(_) => Ok(()),
                _ => bad("a boolean"),
            }
        }
        Prop::FormValue => match v {
            Data::Str(_) | Data::Num(_) => Ok(()),
            Data::List(l) if l.iter().all(|x| matches!(x, Data::Str(_))) => Ok(()),
            _ => bad("a string or a list of strings"),
        },
        Prop::Id | Prop::Label | Prop::Help | Prop::Placeholder | Prop::Value | Prop::Name | Prop::Form => match v {
            Data::Str(_) | Data::Num(_) => Ok(()),
            _ => bad("a string"),
        },
        Prop::W | Prop::H => match v {
            Data::Num(n) if *n >= 0.0 => Ok(()),
            Data::Str(s) if parse_size(s).is_some() => Ok(()),
            _ => bad("a non-negative number, \"full\", \"fit\" or a percentage such as \"40%\""),
        },
        Prop::Fill | Prop::Hover | Prop::Press | Prop::Border | Prop::Outline | Prop::Color => match v {
            Data::Str(_) => Ok(()),
            _ => bad("a colour name or #rrggbb[aa]"),
        },
        Prop::Align => one_of(v, name, &["start", "center", "end", "stretch"]),
        Prop::Justify => one_of(v, name, &["start", "center", "end", "between"]),
        Prop::TextAlign => one_of(v, name, &["start", "center", "end"]),
        Prop::Role => match v.as_str().and_then(role) {
            Some(_) => Ok(()),
            None => bad("a supported WAI-ARIA role"),
        },
        Prop::Weight => match v {
            Data::Num(_) => Ok(()),
            Data::Str(s) if weight(s).is_some() => Ok(()),
            _ => bad("regular, medium, semibold, bold or a number"),
        },
        Prop::Cursor => match v.as_str().and_then(cursor) {
            Some(_) => Ok(()),
            None => bad("a cursor name"),
        },
        Prop::Enter | Prop::Exit => match v.as_str() {
            Some(s) => crate::motion::parse(s, prop == Prop::Exit).map(|_| ()),
            None => bad("a transition such as \"fade slide-up:12\""),
        },
        Prop::Center
        | Prop::Wrap
        | Prop::Mono
        | Prop::Italic
        | Prop::NoWrap
        | Prop::Truncate
        | Prop::Selectable
        | Prop::Checked
        | Prop::Disabled
        | Prop::Selected
        | Prop::Focusable
        | Prop::ScrollX
        | Prop::StickBottom
        | Prop::Layout
        | Prop::Secure
        | Prop::Focused
        | Prop::Hidden
        | Prop::Autofocus
        | Prop::DirectionalFocus => match v {
            Data::Bool(_) => Ok(()),
            _ => bad("a boolean"),
        },
        Prop::Clip => match v {
            Data::Bool(_) | Data::Num(_) => Ok(()),
            _ => bad("a boolean or a radius"),
        },
        Prop::Window => crate::system::windows::check(v),
        Prop::DragFiles => match v {
            Data::List(l) if l.iter().all(|x| matches!(x, Data::Str(_))) => Ok(()),
            _ => bad("a list of file paths"),
        },
        _ => match v {
            Data::Num(n) if n.is_finite() => Ok(()),
            _ => bad("a finite number"),
        },
    }
}

fn one_of(v: &Data, name: &str, options: &[&str]) -> Result<(), String> {
    match v.as_str() {
        Some(s) if options.contains(&s) => Ok(()),
        _ => Err(format!("`{name}` must be one of {}, got {}", options.join(", "), v.kind())),
    }
}

pub enum Size {
    Points(f32),
    Full,
    Fit,
    Frac(f32),
}

pub fn parse_size(s: &str) -> Option<Size> {
    match s {
        "full" => Some(Size::Full),
        "fit" => Some(Size::Fit),
        _ => {
            let pct: f32 = s.strip_suffix('%')?.trim().parse().ok()?;
            (pct.is_finite() && pct >= 0.0).then(|| Size::Frac(pct / 100.0))
        }
    }
}

fn size_of(v: &Data) -> Option<Size> {
    match v {
        Data::Num(n) => Some(Size::Points(*n as f32)),
        Data::Str(s) => parse_size(s),
        _ => None,
    }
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

fn cursor(s: &str) -> Option<Cursor> {
    Some(match s {
        "default" => Cursor::Default,
        "pointer" => Cursor::Pointer,
        "text" => Cursor::Text,
        "grab" => Cursor::Grab,
        "grabbing" => Cursor::Grabbing,
        "move" => Cursor::Move,
        "crosshair" => Cursor::Crosshair,
        "wait" => Cursor::Wait,
        "copy" => Cursor::Copy,
        "cell" => Cursor::Cell,
        _ => return None,
    })
}

const TOP: u8 = 1;
const RIGHT: u8 = 2;
const BOTTOM: u8 = 4;
const LEFT: u8 = 8;

#[derive(Default)]
struct Pending {
    pad: Option<f32>,
    sides: u8,
    center: bool,
    border: (Option<f32>, Option<Color>),
    outline: (Option<f32>, Option<Color>),
    color: Option<Color>,
    selected: bool,
    clip: Option<Data>,
    scroll_x: bool,
    stick_bottom: bool,
    enter: Option<crate::motion::Presence>,
    exit: Option<crate::motion::Presence>,
    anchor: Option<String>,
    side: Option<rune::Side>,
    anchor_align: Option<Align>,
    anchor_gap: Option<f32>,
    anchor_fit: bool,
    anchor_boundary: Option<String>,
}

pub fn text_style(props: &[(Prop, Data)], env: &Env) -> TextStyle {
    let mut t = env.text;
    for (p, v) in props {
        match (p, v) {
            (Prop::Size, Data::Num(n)) => t.size = *n as f32,
            (Prop::Weight, Data::Num(n)) => t.weight = *n as f32,
            (Prop::Weight, Data::Str(s)) => t.weight = weight(s).unwrap_or(t.weight),
            (Prop::LineHeight, Data::Num(n)) => t = t.lh(*n as f32),
            (Prop::Tracking, Data::Num(n)) => t = t.tracking(*n as f32),
            (Prop::Mono, Data::Bool(true)) => t = t.mono(),
            (Prop::Italic, Data::Bool(true)) => t = t.italic(),
            _ => {}
        }
    }
    t
}

pub fn apply(mut e: El, props: &[(Prop, Data)], env: &Env, text: bool) -> El {
    let mut p = Pending::default();
    for (prop, v) in props {
        e = apply_one(e, &mut p, props, (*prop, v), env, text);
    }
    match (p.pad, p.sides) {
        (Some(v), 0) => e = e.padding(v),
        (Some(v), s) => {
            if s & TOP == 0 {
                e = e.pt(v);
            }
            if s & RIGHT == 0 {
                e = e.pr(v);
            }
            if s & BOTTOM == 0 {
                e = e.pb(v);
            }
            if s & LEFT == 0 {
                e = e.pl(v);
            }
        }
        (None, _) => {}
    }
    if p.center {
        e = e.center();
    }
    if p.selected {
        if let Some(c) = env.color("hover") {
            e = e.fill(c);
        }
        e = e.focus_selected(true);
    }
    if p.border != (None, None) {
        let c = p.border.1.or_else(|| env.color("separator")).unwrap_or(Color::TRANSPARENT);
        e = e.border(p.border.0.unwrap_or(1.0), c);
    }
    if p.outline != (None, None) {
        let c = p.outline.1.or_else(|| env.color("separator")).unwrap_or(Color::TRANSPARENT);
        e = e.outline(p.outline.0.unwrap_or(1.0), 0.0, c);
    }
    if text {
        e = e.font(text_style(props, env)).color(p.color.unwrap_or_else(|| env.text_color()));
    } else if let Some(c) = p.color {
        e = e.color(c);
    }
    match p.clip {
        Some(Data::Bool(true)) => e = e.clip_soft(0.0),
        Some(Data::Num(r)) => e = e.clip_rounded(r as f32),
        _ => {}
    }
    e = crate::motion::apply(e, p.enter, p.exit, env.reduced_motion);
    if let Some(key) = p.anchor {
        let (side, align, gap) = (p.side.unwrap_or(rune::Side::Bottom), p.anchor_align.unwrap_or(Align::Start), p.anchor_gap.unwrap_or(4.0));
        e = if p.anchor_fit { e.anchored_fit(key, side, align, gap) } else { e.anchored(key, side, align, gap) };
        if let Some(boundary) = p.anchor_boundary {
            e = e.anchored_in(boundary);
        }
    }
    if p.scroll_x {
        e = e.scroll_x();
    } else if p.stick_bottom {
        e = e.scroll(ScrollSpec { stick_bottom: true });
    }
    e
}

fn apply_one(e: El, p: &mut Pending, props: &[(Prop, Data)], (prop, v): (Prop, &Data), env: &Env, text: bool) -> El {
    let num = v.as_f32();
    let flag = v.as_bool().unwrap_or(false);
    let color = || v.as_str().and_then(|s| env.color(s));
    match prop {
        Prop::W => match size_of(v) {
            Some(Size::Points(n)) => e.w(n),
            Some(Size::Full) => e.w_full(),
            Some(Size::Fit) => e.w_fit(),
            Some(Size::Frac(f)) => e.w_frac(f),
            None => e,
        },
        Prop::H => match size_of(v) {
            Some(Size::Points(n)) => e.h(n),
            Some(Size::Full) => e.h_full(),
            Some(Size::Fit) => e.h_fit(),
            Some(Size::Frac(f)) => e.h_frac(f),
            None => e,
        },
        Prop::MinW => opt(e, num, |e, n| e.min_w(n)),
        Prop::MinH => opt(e, num, |e, n| e.min_h(n)),
        Prop::MaxW => opt(e, num, |e, n| e.max_w(n)),
        Prop::MaxH => opt(e, num, |e, n| e.max_h(n)),
        Prop::Grow => opt(e, num, |e, n| e.grow(n)),
        Prop::Shrink => if num.unwrap_or(0.0) > 0.0 { e.shrink() } else { e },
        Prop::Aspect => opt(e, num.filter(|n| *n > 0.0), |e, n| e.aspect_ratio(n)),
        Prop::Pad => {
            p.pad = num;
            e
        }
        Prop::Px => opt(e, num, |e, n| {
            p.sides |= LEFT | RIGHT;
            e.px(n)
        }),
        Prop::Py => opt(e, num, |e, n| {
            p.sides |= TOP | BOTTOM;
            e.py(n)
        }),
        Prop::Pt => opt(e, num, |e, n| {
            p.sides |= TOP;
            e.pt(n)
        }),
        Prop::Pr => opt(e, num, |e, n| {
            p.sides |= RIGHT;
            e.pr(n)
        }),
        Prop::Pb => opt(e, num, |e, n| {
            p.sides |= BOTTOM;
            e.pb(n)
        }),
        Prop::Pl => opt(e, num, |e, n| {
            p.sides |= LEFT;
            e.pl(n)
        }),
        Prop::M => opt(e, num, |e, n| e.mx(n).my(n)),
        Prop::Mx => opt(e, num, |e, n| e.mx(n)),
        Prop::My => opt(e, num, |e, n| e.my(n)),
        Prop::Mt => opt(e, num, |e, n| e.mt(n)),
        Prop::Mr => opt(e, num, |e, n| e.mr(n)),
        Prop::Mb => opt(e, num, |e, n| e.mb(n)),
        Prop::Ml => opt(e, num, |e, n| e.ml(n)),
        Prop::Gap => opt(e, num, |e, n| e.gap(n)),
        Prop::Align => match v.as_str() {
            Some("start") => e.items_start(),
            Some("center") => e.items_center(),
            Some("end") => e.items_end(),
            Some("stretch") => e.items_stretch(),
            _ => e,
        },
        Prop::Justify => match v.as_str() {
            Some("start") => e.justify_start(),
            Some("center") => e.justify_center(),
            Some("end") => e.justify_end(),
            Some("between") => e.justify_between(),
            _ => e,
        },
        Prop::Center => {
            p.center = flag;
            e
        }
        Prop::Wrap if text => if flag { e.wrap() } else { e },
        Prop::Wrap => if flag { e.flex_wrap() } else { e },
        Prop::Cols => opt(e, num.filter(|n| *n >= 1.0), |e, n| e.equal_columns(n as usize)),
        Prop::Fill => opt(e, color(), |e, c| e.fill(c)),
        Prop::Hover => opt(e, color(), |e, c| e.hover(c)),
        Prop::Press => opt(e, color(), |e, c| e.press(c)),
        Prop::Border => {
            p.border.1 = color();
            e
        }
        Prop::BorderWidth => {
            p.border.0 = num;
            e
        }
        Prop::Outline => {
            p.outline.1 = color();
            e
        }
        Prop::OutlineWidth => {
            p.outline.0 = num;
            e
        }
        Prop::Radius => opt(e, num, |e, n| e.radius(n)),
        Prop::Opacity => opt(e, num, |e, n| e.opacity(n)),
        Prop::Clip => {
            p.clip = Some(v.clone());
            e
        }
        Prop::Color => {
            p.color = color();
            e
        }
        Prop::NoWrap if text && flag => e.single_line(),
        Prop::Truncate if text && flag => e.truncate(),
        Prop::MaxLines if text => opt(e, num, |e, n| e.max_lines(n.max(0.0) as usize)),
        Prop::Selectable if text => e.selectable(flag),
        Prop::TextAlign if text => match v.as_str() {
            Some("center") => e.align(Align::Center),
            Some("end") => e.align(Align::End),
            _ => e.align(Align::Start),
        },
        Prop::Role => opt(e, v.as_str().and_then(role), |e, r| e.role(r)),
        Prop::Label => opt(e, label(v), |e, s| e.label(s)),
        Prop::Help => opt(e, label(v), |e, s| e.help(s)),
        Prop::Checked => e.checked(flag),
        // A disabled element that stays focusable is only announced as disabled.
        Prop::Disabled if flag && props.iter().any(|(k, v)| *k == Prop::Focusable && *v == Data::Bool(true)) => e.aria_disabled(true),
        Prop::Disabled => e.disabled(flag),
        Prop::Selected => {
            p.selected = flag;
            e
        }
        Prop::Focusable => e.focusable(flag),
        Prop::Cursor => opt(e, v.as_str().and_then(cursor), |e, c| e.cursor(c)),
        Prop::PressScale => opt(e, num.filter(|n| *n > 0.0), |e, n| e.press_scale(n)),
        Prop::ScrollX => {
            p.scroll_x = flag;
            e
        }
        Prop::StickBottom => {
            p.stick_bottom = flag;
            e
        }
        Prop::Layout if flag && !env.reduced_motion => e.animate_layout(),
        Prop::Enter => {
            p.enter = v.as_str().and_then(|s| crate::motion::parse(s, false).ok());
            e
        }
        Prop::Exit => {
            p.exit = v.as_str().and_then(|s| crate::motion::parse(s, true).ok());
            e
        }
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
        Prop::Raise if flag => e.raise(),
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
        Prop::Anchor => {
            p.anchor = v.as_str().map(str::to_owned).or_else(|| rect_of(v).map(rect_anchor_key));
            e
        }
        Prop::AnchorBoundary => {
            p.anchor_boundary = v.as_str().map(str::to_owned);
            e
        }
        Prop::Side => {
            // Layered overlays sit at the root, which lays out left to right: the inline sides are
            // the physical ones.
            p.side = match v.as_str() {
                Some("top") => Some(rune::Side::Top),
                Some("left" | "inline-start") => Some(rune::Side::Left),
                Some("right" | "inline-end") => Some(rune::Side::Right),
                Some("bottom") => Some(rune::Side::Bottom),
                _ => None,
            };
            e
        }
        Prop::AnchorAlign => {
            p.anchor_align = match v.as_str() {
                Some("center") => Some(Align::Center),
                Some("end") => Some(Align::End),
                Some("start") => Some(Align::Start),
                _ => None,
            };
            e
        }
        Prop::AnchorGap => {
            p.anchor_gap = num;
            e
        }
        Prop::AnchorFit => {
            p.anchor_fit = flag;
            e
        }
        Prop::At => match v {
            Data::List(l) => match (l.first().and_then(Data::as_f32), l.get(1).and_then(Data::as_f32)) {
                (Some(x), Some(y)) => e.absolute(x, y),
                _ => e,
            },
            _ => e,
        },
        Prop::Dir => match v.as_str() {
            Some("ltr") => e.dir(rune::Direction::Ltr),
            Some("rtl") => e.dir(rune::Direction::Rtl),
            Some("auto") => e.dir(rune::Direction::Auto),
            _ => e,
        },
        Prop::Scale => opt(e, num, |e, n| e.scale(n)),
        Prop::Origin => match v {
            Data::List(l) => match (l.first().and_then(Data::as_f32), l.get(1).and_then(Data::as_f32)) {
                (Some(x), Some(y)) => e.origin(x, y),
                _ => e,
            },
            _ => e,
        },
        Prop::Rotate => opt(e, num, |e, n| e.rotate(n.to_radians())),
        _ => e,
    }
}

/// `[x, y, width, height]` in window points, as the `anchor` prop takes a rect.
pub fn rect_of(v: &Data) -> Option<[f32; 4]> {
    let Data::List(l) = v else { return None };
    let n: Vec<f32> = l.iter().filter_map(Data::as_f32).filter(|n| n.is_finite()).collect();
    match n.as_slice() {
        [x, y, w, h] if l.len() == 4 && *w >= 0.0 && *h >= 0.0 => Some([*x, *y, *w, *h]),
        _ => None,
    }
}

/// The key of the invisible element `render` places at an anchor rect for overlays to anchor to.
pub fn rect_anchor_key([x, y, w, h]: [f32; 4]) -> String {
    format!("rune-effect-anchor {x} {y} {w} {h}")
}

fn opt<T>(e: El, v: Option<T>, f: impl FnOnce(El, T) -> El) -> El {
    match v {
        Some(x) => f(e, x),
        None => e,
    }
}

fn label(v: &Data) -> Option<String> {
    match v {
        Data::Str(s) => Some(s.to_string()),
        Data::Num(n) => Some(n.to_string()),
        _ => None,
    }
}
