use std::cmp::Ordering;

use icu_collator::options::{AlternateHandling, CaseLevel, CollatorOptions, Strength};
use icu_collator::preferences::{CollationCaseFirst, CollationNumericOrdering, CollationType};
use icu_collator::{CollatorBorrowed, CollatorPreferences};
use icu_locale_core::Locale;

use super::{Error, Natives, State, data_error, js, locale, opt, opt_bool, range};
use crate::Data;

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("colNew", |ctx, s: &State, args| {
        let (key, tag, options) = (args.str(0)?, args.str(1)?, args.data(2));
        js(ctx, s.col.borrow_mut().id(key, || Collation::new(&tag, &options))?)
    })?;
    n.def("colCompare", |ctx, s: &State, args| {
        let c = s.col.borrow().get(args.id(0)?)?;
        let ord = c.compare(&args.str(1)?, &args.str(2)?);
        js(ctx, ord as i32)
    })
}

pub(crate) struct Collation {
    collator: CollatorBorrowed<'static>,
}

impl Collation {
    /// Options are `usage`, `sensitivity`, `ignorePunctuation`, `numeric`, `caseFirst`, `collation`.
    pub(crate) fn new(tag: &str, o: &Data) -> Result<Self, Error> {
        let locale: Locale = locale::parse(tag)?;
        let mut prefs = CollatorPreferences::from(&locale);
        prefs.numeric_ordering =
            opt_bool(o, "numeric").map(|n| if n { CollationNumericOrdering::True } else { CollationNumericOrdering::False });
        prefs.case_first = match opt(o, "caseFirst") {
            Some("upper") => Some(CollationCaseFirst::Upper),
            Some("lower") => Some(CollationCaseFirst::Lower),
            Some("false") => Some(CollationCaseFirst::False),
            _ => prefs.case_first,
        };
        prefs.collation_type = match (opt(o, "usage"), opt(o, "collation")) {
            (Some("search"), _) => Some(CollationType::Search),
            (_, Some(co)) if co != "default" => {
                let value = icu_locale_core::extensions::unicode::Value::try_from_str(co).ok();
                Some(
                    value
                        .and_then(|v| CollationType::try_from(&v).ok())
                        .ok_or_else(|| range(format!("Invalid collation : {co}")))?,
                )
            }
            _ => None,
        };
        let mut options = CollatorOptions::default();
        match opt(o, "sensitivity") {
            Some("base") => options.strength = Some(Strength::Primary),
            Some("accent") => options.strength = Some(Strength::Secondary),
            Some("case") => {
                options.strength = Some(Strength::Primary);
                options.case_level = Some(CaseLevel::On);
            }
            _ => options.strength = Some(Strength::Tertiary),
        }
        if opt_bool(o, "ignorePunctuation") == Some(true) {
            options.alternate_handling = Some(AlternateHandling::Shifted);
        }
        let collator = CollatorBorrowed::try_new(prefs, options)
            .or_else(|_| {
                prefs.collation_type = None;
                CollatorBorrowed::try_new(prefs, options)
            })
            .map_err(data_error)?;
        Ok(Self { collator })
    }

    pub(crate) fn compare(&self, a: &str, b: &str) -> Ordering {
        self.collator.compare(a, b)
    }
}

#[cfg(test)]
#[path = "collator_tests.rs"]
mod tests;
