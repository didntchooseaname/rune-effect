use fixed_decimal::Sign;
use icu_experimental::relativetime::options::Numeric;
use icu_experimental::relativetime::{RelativeTimeFormatter, RelativeTimeFormatterOptions, RelativeTimeFormatterPreferences};
use icu_locale_core::Locale;
use icu_provider::DataError;

use super::number::{Digits, Num, input, number_pieces};
use super::parts::{Pieces, Sink};
use super::{Error, Natives, State, data_error, js, locale, numbering_system, range};
use crate::Data;

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("rtfNew", |ctx, s: &State, args| {
        let (key, tag, options) = (args.str(0)?, args.str(1)?, args.data(2));
        js(ctx, s.rtf.borrow_mut().id(key, || RelativeFormat::new(&tag, &options))?)
    })?;
    n.def("rtfFormat", |ctx, s: &State, args| {
        let f = s.rtf.borrow().get(args.id(0)?)?;
        js(ctx, f.format(&input(args.value(1))?, &args.str(2)?)?.text())
    })?;
    n.def("rtfParts", |ctx, s: &State, args| {
        let f = s.rtf.borrow().get(args.id(0)?)?;
        let unit = args.str(2)?;
        f.format(&input(args.value(1))?, &unit)?.to_js(ctx, Some(("unit", &unit)))
    })
}

const UNITS: [&str; 8] = ["second", "minute", "hour", "day", "week", "month", "quarter", "year"];

pub(crate) struct RelativeFormat {
    units: Vec<RelativeTimeFormatter>,
    auto: bool,
    digits: Digits,
}

type Ctor = fn(RelativeTimeFormatterPreferences, RelativeTimeFormatterOptions) -> Result<RelativeTimeFormatter, DataError>;

impl RelativeFormat {
    /// Options are `style` (`long`, `short`, `narrow`), `numeric` and `numberingSystem`.
    pub(crate) fn new(tag: &str, o: &Data) -> Result<Self, Error> {
        let locale: Locale = locale::parse(tag)?;
        let mut prefs = RelativeTimeFormatterPreferences::from(&locale);
        if let Some(nu) = o.get("numberingSystem").and_then(Data::as_str) {
            prefs.numbering_system = Some(numbering_system(nu)?);
        }
        let auto = o.get("numeric").and_then(Data::as_str) == Some("auto");
        let mut options = RelativeTimeFormatterOptions::default();
        options.numeric = Some(if auto { Numeric::Auto } else { Numeric::Always });
        let ctors: [Ctor; 8] = match o.get("style").and_then(Data::as_str) {
            Some("short") => [
                RelativeTimeFormatter::try_new_short_second,
                RelativeTimeFormatter::try_new_short_minute,
                RelativeTimeFormatter::try_new_short_hour,
                RelativeTimeFormatter::try_new_short_day,
                RelativeTimeFormatter::try_new_short_week,
                RelativeTimeFormatter::try_new_short_month,
                RelativeTimeFormatter::try_new_short_quarter,
                RelativeTimeFormatter::try_new_short_year,
            ],
            Some("narrow") => [
                RelativeTimeFormatter::try_new_narrow_second,
                RelativeTimeFormatter::try_new_narrow_minute,
                RelativeTimeFormatter::try_new_narrow_hour,
                RelativeTimeFormatter::try_new_narrow_day,
                RelativeTimeFormatter::try_new_narrow_week,
                RelativeTimeFormatter::try_new_narrow_month,
                RelativeTimeFormatter::try_new_narrow_quarter,
                RelativeTimeFormatter::try_new_narrow_year,
            ],
            _ => [
                RelativeTimeFormatter::try_new_long_second,
                RelativeTimeFormatter::try_new_long_minute,
                RelativeTimeFormatter::try_new_long_hour,
                RelativeTimeFormatter::try_new_long_day,
                RelativeTimeFormatter::try_new_long_week,
                RelativeTimeFormatter::try_new_long_month,
                RelativeTimeFormatter::try_new_long_quarter,
                RelativeTimeFormatter::try_new_long_year,
            ],
        };
        let units = ctors.iter().map(|make| make(prefs, options).map_err(data_error)).collect::<Result<_, _>>()?;
        Ok(Self { units, auto, digits: Digits::from_options(&Data::Nil) })
    }

    pub(crate) fn format(&self, value: &Num, unit: &str) -> Result<Pieces, Error> {
        let Num::Finite(value) = value else {
            return Err(range("Invalid value: must be a finite number"));
        };
        let i = UNITS.iter().position(|u| *u == unit).ok_or_else(|| range(format!("Invalid unit argument: {unit}")))?;
        let mut rounded = self.digits.round(value);
        rounded.sign = value.sign;
        if self.auto && rounded.absolute.is_zero() {
            rounded.sign = Sign::None;
        }
        let mut out = Pieces::default();
        number_pieces(&mut out, &Sink::of(&self.units[i].format(rounded)));
        Ok(out)
    }
}

#[cfg(test)]
#[path = "relative_tests.rs"]
mod tests;
