use rune::{Autofill, BudgetScope, El, InputBudget, InputMode, LengthUnit};

use rune_effect_js::Data;
use super::{Cx, Step, bad, flag, one_of, opt, values};
use crate::protocol::Prop;

const INPUT_MODES: &[&str] = &["text", "email", "url", "search", "numeric", "decimal", "tel", "none"];

const AUTOFILL: &[&str] = &[
    "off",
    "username",
    "email",
    "current-password",
    "new-password",
    "one-time-code",
    "name",
    "given-name",
    "family-name",
    "organization",
    "tel",
    "url",
    "street-address",
    "postal-code",
];

fn input_mode(s: &str) -> Option<InputMode> {
    Some(match s {
        "text" => InputMode::Text,
        "email" => InputMode::Email,
        "url" => InputMode::Url,
        "search" => InputMode::Search,
        "numeric" => InputMode::Numeric,
        "decimal" => InputMode::Decimal,
        "tel" => InputMode::Tel,
        "none" => InputMode::None,
        _ => return None,
    })
}

fn autofill(s: &str) -> Option<Autofill> {
    Some(match s {
        "off" => Autofill::Off,
        "username" => Autofill::Username,
        "email" => Autofill::Email,
        "current-password" => Autofill::CurrentPassword,
        "new-password" => Autofill::NewPassword,
        "one-time-code" => Autofill::OneTimeCode,
        "name" => Autofill::Name,
        "given-name" => Autofill::GivenName,
        "family-name" => Autofill::FamilyName,
        "organization" => Autofill::Organization,
        "tel" => Autofill::Tel,
        "url" => Autofill::Url,
        "street-address" => Autofill::StreetAddress,
        "postal-code" => Autofill::PostalCode,
        _ => return None,
    })
}

/// `maxLength`: a number of characters, or `{ max, unit, userOnly }` where `unit` is `"utf16"`
/// (as `String.length` counts) and `userOnly` leaves text the app sets uncounted.
fn budget(v: &Data) -> Option<InputBudget> {
    let max = v.as_f32().or_else(|| values::field_num(v, "max")).filter(|n| n.is_finite() && *n >= 0.0)? as usize;
    let unit = match values::field(v, "unit").map(Data::as_str) {
        None | Some(Some("chars")) => LengthUnit::Chars,
        Some(Some("utf16")) => LengthUnit::Utf16,
        _ => return None,
    };
    let scope = match values::field(v, "userOnly").and_then(Data::as_bool) {
        Some(true) => BudgetScope::UserInputOnly,
        _ => BudgetScope::AllEdits,
    };
    Some(InputBudget::new(max, unit, scope))
}

pub(super) fn check(prop: Prop, v: &Data) -> Option<Result<(), String>> {
    let count = |want: &str| match v.as_f32() {
        Some(n) if n.is_finite() && n >= 0.0 => Ok(()),
        _ => bad(prop, v, want),
    };
    Some(match prop {
        Prop::MaxLength => match budget(v) {
            Some(_) => Ok(()),
            None => bad(prop, v, "a number of characters, or { max, unit: \"chars\" | \"utf16\", userOnly }"),
        },
        Prop::MinRows | Prop::MaxRows => count("a number of lines"),
        Prop::InputMode => one_of(prop, v, INPUT_MODES),
        Prop::Autofill => one_of(prop, v, AUTOFILL),
        Prop::Selection => match values::nums::<2>(v) {
            Some([a, b]) if a >= 0.0 && b >= 0.0 => Ok(()),
            _ => bad(prop, v, "[start, end] in UTF-16 code units"),
        },
        Prop::PlaceholderColor => super::paint::color(prop, v),
        Prop::NoWrapRanges | Prop::SpellcheckSkip => match v {
            Data::List(l) if l.iter().all(|r| matches!(values::nums::<2>(r), Some([a, b]) if a >= 0.0 && b >= a)) => Ok(()),
            _ => bad(prop, v, "a list of [start, end] in UTF-16 code units"),
        },
        Prop::Spellcheck
        | Prop::Revealed
        | Prop::LineHomeEnd
        | Prop::RevealCaretOnFocus
        | Prop::AnimateEditLayout
        | Prop::FieldMenu
        | Prop::SelectAllOnFocus
        | Prop::ReturnInsertsNewline => flag(prop, v),
        _ => return None,
    })
}

pub(super) fn apply(e: El, _cx: &Cx, prop: Prop, v: &Data) -> Step {
    Step::Done(match prop {
        Prop::MaxLength => opt(e, budget(v), |e, b| e.input_budget(b)),
        Prop::FieldMenu if v.as_bool() == Some(false) => e.without_field_menu(),
        Prop::Spellcheck => e.spellcheck(v.as_bool().unwrap_or(false)),
        Prop::InputMode => opt(e, v.as_str().and_then(input_mode), |e, m| e.input_mode(m)),
        Prop::Autofill => opt(e, v.as_str().and_then(autofill), |e, a| e.autofill(a)),
        Prop::LineHomeEnd => e.line_home_end(v.as_bool().unwrap_or(false)),
        Prop::RevealCaretOnFocus => e.reveal_caret_on_focus(v.as_bool().unwrap_or(false)),
        Prop::AnimateEditLayout if v.as_bool() == Some(true) => e.animate_edit_layout(),
        Prop::SelectAllOnFocus => e.select_all_on_focus(v.as_bool().unwrap_or(false)),
        // The field reads these when it is built (`inputs`).
        Prop::Revealed
        | Prop::Selection
        | Prop::MinRows
        | Prop::MaxRows
        | Prop::PlaceholderColor
        | Prop::ReturnInsertsNewline
        | Prop::NoWrapRanges
        | Prop::SpellcheckSkip => e,
        _ => return Step::Pass(e),
    })
}
