use icu_locale_core::Locale;
use icu_plurals::{PluralCategory, PluralRules};

use super::number::{Digits, Num, input};
use super::{Error, Natives, State, data_error, js, js_strings, locale};
use crate::Data;

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("prNew", |ctx, s: &State, args| {
        let (key, tag, kind, options) = (args.str(0)?, args.str(1)?, args.str(2)?, args.data(3));
        js(ctx, s.pr.borrow_mut().id(key, || Rules::new(&tag, &kind, &options))?)
    })?;
    n.def("prSelect", |ctx, s: &State, args| {
        let rules = s.pr.borrow().get(args.id(0)?)?;
        js(ctx, rules.select(&input(args.value(1))?))
    })?;
    n.def("prCategories", |ctx, s: &State, args| js_strings(ctx, s.pr.borrow().get(args.id(0)?)?.categories()))
}

pub(crate) struct Rules {
    rules: PluralRules,
    digits: Digits,
}

/// Category names in the order `resolvedOptions().pluralCategories` lists them.
const ORDER: [(PluralCategory, &str); 6] = [
    (PluralCategory::Zero, "zero"),
    (PluralCategory::One, "one"),
    (PluralCategory::Two, "two"),
    (PluralCategory::Few, "few"),
    (PluralCategory::Many, "many"),
    (PluralCategory::Other, "other"),
];

fn name(c: PluralCategory) -> &'static str {
    ORDER.iter().find(|(k, _)| *k == c).map_or("other", |(_, n)| n)
}

impl Rules {
    pub(crate) fn new(tag: &str, kind: &str, options: &Data) -> Result<Self, Error> {
        let locale: Locale = locale::parse(tag)?;
        let rules = if kind == "ordinal" {
            PluralRules::try_new_ordinal((&locale).into())
        } else {
            PluralRules::try_new_cardinal((&locale).into())
        };
        Ok(Self { rules: rules.map_err(data_error)?, digits: Digits::from_options(options) })
    }

    pub(crate) fn select(&self, n: &Num) -> &'static str {
        match n {
            Num::Finite(d) => {
                let mut rounded = self.digits.round(d);
                rounded.sign = fixed_decimal::Sign::None;
                name(self.rules.category_for(&rounded))
            }
            _ => "other",
        }
    }

    pub(crate) fn categories(&self) -> Vec<&'static str> {
        let have: Vec<PluralCategory> = self.rules.categories().collect();
        ORDER.iter().filter(|(c, _)| have.contains(c)).map(|(_, n)| *n).collect()
    }
}

#[cfg(test)]
#[path = "plural_tests.rs"]
mod tests;
