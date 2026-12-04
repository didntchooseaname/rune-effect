use std::rc::Rc;

use rune::{Color, El, TextStyle};

use rune_effect_js::Data;
use crate::protocol::Prop;

mod a11y;
mod layout;
mod motion;
mod paint;
mod text;

pub use a11y::role;
pub use layout::{Size, parse_size, rect_anchor_key, rect_of};
pub use text::{text_style, weight};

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

/// What an element's props are applied with.
struct Cx<'a> {
    env: &'a Env,
    props: &'a [(Prop, Data)],
    text: bool,
}

impl Cx<'_> {
    fn has(&self, prop: Prop, v: &Data) -> bool {
        self.props.iter().any(|(k, x)| *k == prop && x == v)
    }
}

/// What a capability module did with a prop: applied it, or passed the element on.
enum Step {
    Done(El),
    Pass(El),
}

/// Props that combine with others, gathered while the props are read and applied at the end.
#[derive(Default)]
struct Pending {
    layout: layout::Pending,
    paint: paint::Pending,
    text: text::Pending,
    a11y: a11y::Pending,
    motion: motion::Pending,
}

pub fn check(prop: Prop, v: &Data) -> Result<(), String> {
    if matches!(v, Data::Nil) {
        return Ok(());
    }
    let checked = element(prop, v)
        .or_else(|| layout::check(prop, v))
        .or_else(|| paint::check(prop, v))
        .or_else(|| text::check(prop, v))
        .or_else(|| a11y::check(prop, v))
        .or_else(|| motion::check(prop, v));
    checked.unwrap_or_else(|| match v {
        Data::Num(n) if n.is_finite() => Ok(()),
        _ => bad(prop, v, "a finite number"),
    })
}

/// Props of the element itself rather than of how it looks.
fn element(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    Some(match prop {
        Prop::Src => match v {
            Data::Str(_) | Data::Bytes(_) => Ok(()),
            _ => bad(prop, v, "a URL, a file path or bytes"),
        },
        Prop::Fit => one_of(prop, v, &["contain", "cover", "fill"]),
        Prop::FormValue => match v {
            Data::Str(_) | Data::Num(_) => Ok(()),
            Data::List(l) if l.iter().all(|x| matches!(x, Data::Str(_))) => Ok(()),
            _ => bad(prop, v, "a string or a list of strings"),
        },
        Prop::Id | Prop::Placeholder | Prop::Value | Prop::Name | Prop::Form => string(prop, v),
        Prop::Layer | Prop::Secure | Prop::Focused | Prop::Hidden => flag(prop, v),
        _ => return None,
    })
}

pub fn apply(mut e: El, props: &[(Prop, Data)], env: &Env, text: bool) -> El {
    let cx = Cx { env, props, text };
    let mut p = Pending::default();
    for (prop, v) in props {
        e = apply_one(e, &mut p, &cx, *prop, v);
    }
    e = layout::finish_box(e, &p.layout);
    e = a11y::finish(e, &p.a11y, &cx);
    e = paint::finish(e, &p.paint, &cx);
    e = text::finish(e, &p.text, &cx);
    e = motion::finish(e, p.motion, &cx);
    layout::finish_place(e, p.layout)
}

fn apply_one(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> El {
    let e = match text::apply(e, &mut p.text, cx, prop, v) {
        Step::Done(e) => return e,
        Step::Pass(e) => e,
    };
    let e = match layout::apply(e, &mut p.layout, cx, prop, v) {
        Step::Done(e) => return e,
        Step::Pass(e) => e,
    };
    let e = match paint::apply(e, &mut p.paint, cx, prop, v) {
        Step::Done(e) => return e,
        Step::Pass(e) => e,
    };
    let e = match a11y::apply(e, &mut p.a11y, cx, prop, v) {
        Step::Done(e) => return e,
        Step::Pass(e) => e,
    };
    match motion::apply(e, &mut p.motion, cx, prop, v) {
        Step::Done(e) | Step::Pass(e) => e,
    }
}

fn bad(prop: Prop, v: &Data, want: &str) -> Result<(), String> {
    Err(format!("`{}` must be {want}, got {}", prop.name(), v.kind()))
}

fn one_of(prop: Prop, v: &Data, options: &[&str]) -> Result<(), String> {
    match v.as_str() {
        Some(s) if options.contains(&s) => Ok(()),
        _ => Err(format!("`{}` must be one of {}, got {}", prop.name(), options.join(", "), v.kind())),
    }
}

fn flag(prop: Prop, v: &Data) -> Result<(), String> {
    match v {
        Data::Bool(_) => Ok(()),
        _ => bad(prop, v, "a boolean"),
    }
}

fn string(prop: Prop, v: &Data) -> Result<(), String> {
    match v {
        Data::Str(_) | Data::Num(_) => Ok(()),
        _ => bad(prop, v, "a string"),
    }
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
