use rune::{El, ElementShader, MaterialParams, ShaderSpec, SystemMaterial};

use rune_effect_js::Data;
use super::values::{self, field, field_num, is_color};
use super::{Cx, Step, bad, flag, opt};
use crate::images::ShaderTexture;
use crate::protocol::Prop;

/// The longest WGSL source a `shader` takes.
const MAX_SHADER: usize = 64 * 1024;

#[derive(Default)]
pub(super) struct Pending {
    shader: Option<ShaderSpec>,
    params: Vec<f32>,
    clock: bool,
}

fn material(s: &str) -> Option<SystemMaterial> {
    Some(match s {
        "glass" => SystemMaterial::Glass,
        "popover" => SystemMaterial::Popover,
        "sidebar" => SystemMaterial::Sidebar,
        _ => return None,
    })
}

fn is_material(v: &Data) -> bool {
    match v {
        Data::Str(s) => material(s).is_some(),
        Data::Map(fields) => {
            field(v, "kind").and_then(Data::as_str).and_then(material).is_some()
                && fields.iter().all(|(k, x)| match &**k {
                    "kind" => true,
                    "tint" => matches!(x, Data::Nil) || is_color(x),
                    "tintOpacity" | "luminosity" | "saturation" => matches!(x, Data::Nil) || x.as_f32().is_some_and(|n| n.is_finite()),
                    _ => false,
                })
        }
        _ => false,
    }
}

fn is_shader(v: &Data) -> bool {
    let source = |s: &Data| s.as_str().is_some_and(|s| !s.is_empty() && s.len() <= MAX_SHADER);
    match v {
        Data::Str(_) => source(v),
        Data::Map(fields) => {
            field(v, "source").is_some_and(source)
                && fields.iter().all(|(k, x)| match &**k {
                    "source" => true,
                    "entry" => matches!(x, Data::Nil | Data::Str(_)),
                    _ => false,
                })
        }
        _ => false,
    }
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let non_neg = |want: &str| match v.as_f32() {
        Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
        _ => bad(prop, v, want),
    };
    Some(match prop {
        Prop::Blur => non_neg("a non-negative blur in points"),
        Prop::Brightness | Prop::LayerOpacity | Prop::Dim => non_neg("a non-negative factor"),
        Prop::Material => match is_material(v) {
            true => Ok(()),
            false => bad(prop, v, "glass, popover, sidebar or { kind, tint, tintOpacity, luminosity, saturation }"),
        },
        Prop::Shader => match is_shader(v) {
            true => Ok(()),
            false => bad(prop, v, &format!("WGSL source (at most {MAX_SHADER} bytes) or {{ source, entry }}")),
        },
        Prop::ShaderParams => match values::num_list(v, rune::MAX_SHADER_UNIFORM_FLOATS) {
            Some(_) => Ok(()),
            None => bad(prop, v, &format!("a list of at most {} numbers", rune::MAX_SHADER_UNIFORM_FLOATS)),
        },
        Prop::ShaderTextures => match v {
            Data::List(l) if l.len() <= rune::MAX_SHADER_TEXTURES && l.iter().all(crate::images::is_texture) => Ok(()),
            _ => bad(prop, v, &format!("a list of at most {} pictures: a source, or {{ src, fit }}", rune::MAX_SHADER_TEXTURES)),
        },
        Prop::Dissolve | Prop::Cache | Prop::PixelSnap | Prop::Hairline | Prop::ShaderClock => flag(prop, v),
        _ => return None,
    })
}

pub(super) fn apply(e: El, p: &mut Pending, cx: &Cx, prop: Prop, v: &Data) -> Step {
    let num = v.as_f32().filter(|n| n.is_finite());
    let flag = v.as_bool().unwrap_or(false);
    Step::Done(match prop {
        Prop::Blur => opt(e, num, |e, n| e.blur(n)),
        Prop::Brightness => opt(e, num, |e, n| e.brightness(n)),
        Prop::LayerOpacity => opt(e, num, |e, n| e.layer_opacity(n)),
        Prop::Material => match v {
            Data::Str(s) => opt(e, material(s), |e, m| e.system_material(m)),
            v => {
                let Some(m) = field(v, "kind").and_then(Data::as_str).and_then(material) else { return Step::Done(e) };
                let mut params = MaterialParams::new();
                if let Some(c) = field(v, "tint").and_then(|c| values::color(cx.env, c)) {
                    params = params.tint(c);
                }
                if let Some(n) = field_num(v, "tintOpacity") {
                    params = params.tint_opacity(n);
                }
                if let Some(n) = field_num(v, "luminosity") {
                    params = params.luminosity_opacity(n);
                }
                if let Some(n) = field_num(v, "saturation") {
                    params = params.saturation(n);
                }
                e.system_material_with(m, params)
            }
        },
        Prop::Dissolve if flag => e.dissolve(),
        Prop::Cache if flag => e.cache(),
        Prop::PixelSnap => e.pixel_snap(flag),
        Prop::Hairline if flag => e.hairline(),
        Prop::Shader => {
            p.shader = match v {
                Data::Str(s) => Some(ShaderSpec::new(&**s)),
                v => field(v, "source").and_then(Data::as_str).map(|s| match field(v, "entry").and_then(Data::as_str) {
                    Some(entry) => ShaderSpec::with_entry_point(s, entry),
                    None => ShaderSpec::new(s),
                }),
            };
            e
        }
        Prop::ShaderParams => {
            p.params = values::num_list(v, rune::MAX_SHADER_UNIFORM_FLOATS).unwrap_or_default();
            e
        }
        Prop::ShaderClock => {
            p.clock = flag;
            e
        }
        // Loaded by `render`, which hands the pictures to `finish`.
        Prop::ShaderTextures => e,
        _ => return Step::Pass(e),
    })
}

pub(super) fn finish(e: El, p: Pending, textures: &[ShaderTexture]) -> El {
    let Some(spec) = p.shader else { return e };
    let mut shader = ElementShader::new(spec).clock(p.clock);
    for n in p.params {
        shader = shader.uniform_f32(n);
    }
    for (pixels, fit) in textures {
        shader = match fit {
            Some(fit) => shader.texture_fit(pixels, *fit),
            None => shader.texture(pixels),
        };
    }
    e.shader(shader)
}

/// What paints over the children once they are in: `dim` fades each paint the subtree has.
pub(super) fn after_children(e: El, props: &[(Prop, Data)]) -> El {
    match props.iter().find(|(p, _)| *p == Prop::Dim).and_then(|(_, v)| v.as_f32()) {
        Some(alpha) if alpha.is_finite() => e.dim(alpha),
        _ => e,
    }
}
