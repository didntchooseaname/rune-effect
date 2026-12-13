use std::rc::Rc;

use rune::{Color, El, TextStyle};

use rune_effect_js::Data;
use crate::protocol::Prop;

mod a11y;
mod effects;
mod filters;
mod focus;
pub(crate) mod gestures;
mod grid;
mod input;
mod interaction;
mod layout;
mod motion;
mod paint;
mod sequence;
pub(crate) mod snap;
mod text;
mod transform;
pub(crate) mod values;

pub use a11y::role;
pub(crate) use a11y::actions as a11y_actions;
pub(crate) use interaction::cursor;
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
    /// The system asks for more contrast: content elements draw with a higher-contrast kit.
    pub increased_contrast: bool,
    pub palette: Palette,
    pub text: TextStyle,
    /// How large `text` is against Rune's body size: content elements draw their kit's text at it.
    pub text_scale: f32,
}

/// How large `text` is against Rune's body size, the size rune-kit's own text starts from.
pub fn text_scale(text: &TextStyle) -> f32 {
    let scale = text.size / rune::tok::type_::BODY.size;
    if scale.is_finite() && scale > 0.0 { scale } else { 1.0 }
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
    effects: effects::Pending,
    text: text::Pending,
    a11y: a11y::Pending,
    motion: motion::Pending,
}

pub fn check(prop: Prop, v: &Data) -> Result<(), String> {
    if matches!(v, Data::Nil) {
        return Ok(());
    }
    if let Some(checked) = crate::content::check(prop, v) {
        return checked;
    }
    let checked = element(prop, v)
        .or_else(|| layout::check(prop, v))
        .or_else(|| paint::check(prop, v))
        .or_else(|| effects::check(prop, v))
        .or_else(|| filters::check(prop, v))
        .or_else(|| transform::check(prop, v))
        .or_else(|| grid::check(prop, v))
        .or_else(|| interaction::check(prop, v))
        .or_else(|| text::check(prop, v))
        .or_else(|| input::check(prop, v))
        .or_else(|| a11y::check(prop, v))
        .or_else(|| focus::check(prop, v))
        .or_else(|| motion::check(prop, v))
        .or_else(|| sequence::check(prop, v))
        .or_else(|| gestures::check(prop, v))
        .or_else(|| snap::check(prop, v));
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
        Prop::Tile => match values::nums::<2>(v) {
            Some([w, h]) if w > 0.0 && h > 0.0 => Ok(()),
            _ => bad(prop, v, "[width, height] of one copy"),
        },
        Prop::ImageWrap => match crate::images::wrap_of(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "{ rect: [x, y, width, height], mode: repeat | mirror | extend }"),
        },
        Prop::FormValue => match v {
            Data::Str(_) | Data::Num(_) => Ok(()),
            Data::List(l) if l.iter().all(|x| matches!(x, Data::Str(_))) => Ok(()),
            _ => bad(prop, v, "a string or a list of strings"),
        },
        Prop::Id | Prop::Placeholder | Prop::Value | Prop::Name | Prop::Form => string(prop, v),
        Prop::Layer | Prop::Secure | Prop::Focused | Prop::Hidden | Prop::DropText => flag(prop, v),
        Prop::Intersection => crate::watch::check(v),
        Prop::Window => crate::system::windows::check(v),
        // A live value (`lives`) moved by the host or a gesture.
        Prop::Translate => match values::nums::<2>(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "[x, y]"),
        },
        Prop::Virtual | Prop::Gesture => match v {
            Data::Map(_) => Ok(()),
            _ => bad(prop, v, "an object"),
        },
        Prop::DragFiles => match v {
            Data::List(l) if l.iter().all(crate::system::clipboard::is_drag_file) => Ok(()),
            _ => bad(prop, v, "a list of file paths or { name, bytes, mime }"),
        },
        Prop::DragUrl if crate::system::clipboard::is_drag_link(v) => Ok(()),
        Prop::DragUrl => bad(prop, v, "a web link, or { url, title }"),
        Prop::Paths => crate::shapes::check_paths(v),
        Prop::ViewBox => match values::nums::<2>(v).or_else(|| v.as_f32().map(|n| [n, n])) {
            Some([w, h]) if w > 0.0 && h > 0.0 => Ok(()),
            _ => bad(prop, v, "a positive size, or [width, height]"),
        },
        Prop::Trim => match v.as_f32().map(|t| [0.0, t]).or_else(|| values::nums::<2>(v)) {
            Some([a, b]) if a.is_finite() && b.is_finite() => Ok(()),
            _ => bad(prop, v, "how far it is drawn (0 to 1), or [start, end]"),
        },
        _ => return None,
    })
}

/// Applies an element's props; `textures` are the pictures its `shader` samples, each with how
/// it fits the element (stretched across it when `None`).
pub fn apply(mut e: El, props: &[(Prop, Data)], env: &Env, text: bool, textures: &[(rune::Pixels, Option<rune::SurfaceFit>)]) -> El {
    let cx = Cx { env, props, text };
    let mut p = Pending::default();
    for (prop, v) in props {
        e = apply_one(e, &mut p, &cx, *prop, v);
    }
    e = layout::finish_box(e, &p.layout);
    e = a11y::finish(e, &p.a11y, &cx);
    e = paint::finish(e, p.paint, &cx);
    e = effects::finish(e, p.effects, textures);
    e = text::finish(e, p.text, &cx);
    e = motion::finish(e, p.motion, &cx);
    layout::finish_place(e, p.layout)
}

/// What applies once the element holds its children.
pub fn after_children(e: El, props: &[(Prop, Data)], text: bool) -> El {
    let e = effects::after_children(e, props);
    if text { text::after_children(e, props) } else { e }
}

/// Tries each module in turn until one takes the prop.
macro_rules! first {
    ($e:expr, $($step:expr),+ $(,)?) => {{
        let e = $e;
        $(let e = match $step(e) {
            Step::Done(e) => return e,
            Step::Pass(e) => e,
        };)+
        e
    }};
}

fn apply_one(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> El {
    first!(
        e,
        |e| text::apply(e, &mut p.text, cx, prop, v),
        |e| input::apply(e, cx, prop, v),
        |e| layout::apply(e, &mut p.layout, cx, prop, v),
        |e| paint::apply(e, &mut p.paint, cx, prop, v),
        |e| effects::apply(e, &mut p.effects, cx, prop, v),
        |e| filters::apply(e, prop, v),
        |e| transform::apply(e, prop, v),
        |e| grid::apply(e, prop, v),
        |e| interaction::apply(e, cx, prop, v),
        |e| a11y::apply(e, &mut p.a11y, cx, prop, v),
        |e| focus::apply(e, cx, prop, v),
        |e| motion::apply(e, &mut p.motion, cx, prop, v),
        |e| sequence::apply(e, prop, v),
        |e| gestures::apply(e, cx, prop, v),
        |e| snap::apply(e, cx, prop, v),
    )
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
