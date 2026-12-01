use fixed_decimal::{Decimal, RoundingIncrement, Sign, SignedRoundingMode, UnsignedRoundingMode};
use icu_decimal::options::{CompactDecimalFormatterOptions, DecimalFormatterOptions, GroupingStrategy};
use icu_decimal::preferences::CompactDecimalFormatterPreferences;
use icu_decimal::{CompactDecimalFormatter, DecimalFormatter, DecimalFormatterPreferences};
use icu_experimental::dimension::currency::CurrencyType;
use icu_experimental::dimension::currency::formatter::{CurrencyFormatter, CurrencyFormatterPreferences};
use icu_experimental::dimension::currency::options::{CurrencyFormatterOptions, CurrencyUsage};
use icu_experimental::dimension::percent::formatter::{PercentFormatter, PercentFormatterPreferences};
use icu_experimental::dimension::percent::options::{Display, PercentFormatterOptions};
use icu_experimental::dimension::provider::currency::fractions::CurrencyFractionsV1;
use icu_locale_core::Locale;
use icu_provider::prelude::*;
use rquickjs::Value;

use super::parts::{Pieces, Sink, push_affix};
use super::unit::UnitNames;
use super::{Error, Natives, State, data_error, js, locale, numbering_system, opt, opt_num, range};
use crate::Data;

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("nfNew", |ctx, s: &State, args| {
        let (key, tag, options) = (args.str(0)?, args.str(1)?, args.data(2));
        js(ctx, s.nf.borrow_mut().id(key, || NumberFormat::new(&tag, &options))?)
    })?;
    n.def("nfNumbering", |ctx, s: &State, args| js(ctx, s.nf.borrow().get(args.id(0)?)?.numbering))?;
    n.def("nfFormat", |ctx, s: &State, args| {
        let f = s.nf.borrow().get(args.id(0)?)?;
        js(ctx, f.format(&input(args.value(1))?)?.text())
    })?;
    n.def("nfParts", |ctx, s: &State, args| {
        let f = s.nf.borrow().get(args.id(0)?)?;
        f.format(&input(args.value(1))?)?.to_js(ctx, None)
    })?;
    n.def("currencyDigits", |ctx, _, args| js(ctx, currency_digits(&args.str(0)?)?))
}

/// A mathematical value: a JS number, or an exact decimal string from a string or BigInt.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Num {
    NaN,
    Infinity(bool),
    Finite(Decimal),
}

pub(crate) fn input(v: Option<&Value<'_>>) -> Result<Num, Error> {
    match v {
        Some(v) if v.is_number() => Ok(from_f64(v.as_number().unwrap_or(f64::NAN))),
        Some(v) if v.is_string() => from_str(&super::string_of(v.as_string().ok_or_else(|| range("bad number"))?)),
        _ => Err(Error::Type("expected a number or a decimal string".into())),
    }
}

pub(crate) fn from_f64(x: f64) -> Num {
    if x.is_nan() {
        Num::NaN
    } else if x.is_infinite() {
        Num::Infinity(x < 0.0)
    } else {
        // Shortest round-trip digits, as Number::toString picks them.
        Num::Finite(Decimal::try_from_str(&format!("{x}")).unwrap_or_default())
    }
}

/// `[-]digits[.digits][e[+-]digits]`
pub(crate) fn from_str(s: &str) -> Result<Num, Error> {
    let bad = || range(format!("invalid decimal string: {s}"));
    let (mantissa, exp) = match s.find(['e', 'E']) {
        Some(i) => (&s[..i], s[i + 1..].parse::<i32>().map_err(|_| bad())?),
        None => (s, 0),
    };
    let mut d = Decimal::try_from_str(mantissa).map_err(|_| bad())?;
    let exp = i16::try_from(exp).ok().filter(|e| e.abs() < 16_000).ok_or_else(bad)?;
    d.multiply_pow10(exp);
    Ok(Num::Finite(d))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Priority {
    Fraction,
    Significant,
    More,
    Less,
}

/// The digit options of `SetNumberFormatDigitOptions`, resolved by the JS layer.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Digits {
    min_int: i16,
    min_fd: i16,
    max_fd: i16,
    min_sd: i16,
    max_sd: i16,
    priority: Priority,
    increment: u16,
    mode: SignedRoundingMode,
    strip_if_integer: bool,
}

impl Digits {
    pub(crate) fn from_options(o: &Data) -> Self {
        let n = |k: &str, d: f64| opt_num(o, k).unwrap_or(d) as i16;
        let half = |m| SignedRoundingMode::Unsigned(m);
        Self {
            min_int: n("minimumIntegerDigits", 1.0),
            min_fd: n("minimumFractionDigits", 0.0),
            max_fd: n("maximumFractionDigits", 3.0),
            min_sd: n("minimumSignificantDigits", 1.0),
            max_sd: n("maximumSignificantDigits", 21.0),
            priority: match opt(o, "roundingType") {
                Some("significantDigits") => Priority::Significant,
                Some("morePrecision") => Priority::More,
                Some("lessPrecision") => Priority::Less,
                _ => Priority::Fraction,
            },
            increment: opt_num(o, "roundingIncrement").unwrap_or(1.0) as u16,
            mode: match opt(o, "roundingMode") {
                Some("ceil") => SignedRoundingMode::Ceil,
                Some("floor") => SignedRoundingMode::Floor,
                Some("expand") => half(UnsignedRoundingMode::Expand),
                Some("trunc") => half(UnsignedRoundingMode::Trunc),
                Some("halfCeil") => SignedRoundingMode::HalfCeil,
                Some("halfFloor") => SignedRoundingMode::HalfFloor,
                Some("halfTrunc") => half(UnsignedRoundingMode::HalfTrunc),
                Some("halfEven") => half(UnsignedRoundingMode::HalfEven),
                _ => half(UnsignedRoundingMode::HalfExpand),
            },
            strip_if_integer: opt(o, "trailingZeroDisplay") == Some("stripIfInteger"),
        }
    }

    /// `FormatNumericToString` without the sign handling.
    pub(crate) fn round(&self, x: &Decimal) -> Decimal {
        let (mut out, _) = match self.priority {
            Priority::Fraction => self.fixed(x),
            Priority::Significant => self.precision(x),
            Priority::More | Priority::Less => {
                let (s, rs) = self.precision(x);
                let (f, rf) = self.fixed(x);
                let pick_significant = (rs <= rf) == (self.priority == Priority::More);
                if pick_significant { (s, rs) } else { (f, rf) }
            }
        };
        if self.strip_if_integer && out.absolute.nonzero_magnitude_end() >= 0 {
            out.absolute.trim_end();
        }
        out.absolute.pad_start(self.min_int.max(1));
        out
    }

    /// ToRawPrecision: returns the value and its rounding magnitude.
    fn precision(&self, x: &Decimal) -> (Decimal, i16) {
        let mut d = x.clone();
        if d.absolute.is_zero() {
            d.absolute.trim_end();
            d.absolute.pad_end(1 - self.min_sd);
            return (d, 1 - self.max_sd);
        }
        let e = d.absolute.nonzero_magnitude_start();
        d.round_with_mode(e - self.max_sd + 1, self.mode);
        let e = d.absolute.nonzero_magnitude_start();
        d.absolute.trim_end();
        d.absolute.pad_end(e - self.min_sd + 1);
        (d, e - self.max_sd + 1)
    }

    /// ToRawFixed: returns the value and its rounding magnitude.
    fn fixed(&self, x: &Decimal) -> (Decimal, i16) {
        let mut d = x.clone();
        let (step, magnitude) = match self.increment {
            1 => (RoundingIncrement::MultiplesOf1, 0),
            i => {
                let digits = i.ilog10() as i16;
                let lead = i / 10u16.pow(digits as u32);
                let step = match lead {
                    2 if i % 25 == 0 && digits > 0 => RoundingIncrement::MultiplesOf25,
                    2 => RoundingIncrement::MultiplesOf2,
                    5 => RoundingIncrement::MultiplesOf5,
                    _ => RoundingIncrement::MultiplesOf1,
                };
                let digits = if step == RoundingIncrement::MultiplesOf25 { digits - 1 } else { digits };
                (step, digits)
            }
        };
        d.round_with_mode_and_increment(magnitude - self.max_fd, self.mode, step);
        d.absolute.trim_end();
        d.absolute.pad_end(-self.min_fd);
        (d, -self.max_fd)
    }
}

enum Shell {
    Decimal,
    Compact(CompactDecimalFormatter),
    /// The standard and explicit-sign formatters, and whether the value is scaled by 100: the
    /// `percent` unit writes the value as it is.
    Percent(PercentFormatter<DecimalFormatter>, PercentFormatter<DecimalFormatter>, bool),
    Currency(CurrencyFormatter<DecimalFormatter>),
    Unit(UnitNames),
}

pub(crate) struct NumberFormat {
    decimal: DecimalFormatter,
    /// Default grouping, to find the number inside shells that write no parts.
    plain: DecimalFormatter,
    shell: Shell,
    digits: Digits,
    sign_display: String,
    minus: String,
    plus: String,
    pub(crate) numbering: &'static str,
    /// Urdu keeps the ASCII percent sign with Extended Arabic-Indic digits.
    arabic_percent: bool,
}

impl NumberFormat {
    pub(crate) fn new(tag: &str, o: &Data) -> Result<Self, Error> {
        let locale: Locale = locale::parse(tag)?;
        let nu = opt(o, "numberingSystem").map(numbering_system).transpose()?;
        let mut prefs = DecimalFormatterPreferences::from(&locale);
        if nu.is_some() {
            prefs.numbering_system = nu;
        }
        let grouping = match opt(o, "useGrouping") {
            Some("always") => GroupingStrategy::Always,
            Some("min2") => GroupingStrategy::Min2,
            Some("false") => GroupingStrategy::Never,
            _ => GroupingStrategy::Auto,
        };
        let options = DecimalFormatterOptions::from(grouping);
        let decimal = DecimalFormatter::try_new(prefs, options).map_err(data_error)?;
        let plain = DecimalFormatter::try_new(prefs, Default::default()).map_err(data_error)?;
        let compact = opt(o, "notation") == Some("compact");
        let percent = |scaled| {
            let mut pprefs = PercentFormatterPreferences::from(&locale);
            pprefs.numbering_system = prefs.numbering_system;
            let make = |display| {
                let mut options = PercentFormatterOptions::default();
                options.display = display;
                PercentFormatter::try_new(pprefs, options).map_err(data_error)
            };
            Ok::<_, Error>(Shell::Percent(make(Display::Standard)?, make(Display::ExplicitSign)?, scaled))
        };
        let shell = match (opt(o, "style").unwrap_or("decimal"), compact) {
            ("decimal", false) => Shell::Decimal,
            ("decimal", true) => {
                let mut cprefs = CompactDecimalFormatterPreferences::from(&locale);
                cprefs.numbering_system = prefs.numbering_system;
                let copts = CompactDecimalFormatterOptions::from(grouping);
                let f = if opt(o, "compactDisplay") == Some("long") {
                    CompactDecimalFormatter::try_new_long(cprefs, copts)
                } else {
                    CompactDecimalFormatter::try_new_short(cprefs, copts)
                };
                Shell::Compact(f.map_err(data_error)?)
            }
            ("percent", false) => percent(true)?,
            ("unit", false) => {
                let unit = opt(o, "unit").ok_or_else(|| Error::Type("Unit is required with unit style.".into()))?;
                let width = opt(o, "unitDisplay").unwrap_or("short");
                match (unit, width) {
                    // ICU4X has percent symbols but no names for the unit.
                    ("percent", "long") => {
                        return Err(range("Intl.NumberFormat unit \"percent\" is not supported with unitDisplay \"long\""));
                    }
                    ("percent", _) => percent(false)?,
                    _ => Shell::Unit(UnitNames::new(&locale, unit, width)?),
                }
            }
            ("currency", false) => {
                let code =
                    opt(o, "currency").ok_or_else(|| Error::Type("Currency code is required with currency style.".into()))?;
                let currency = CurrencyType::try_from_str(code).map_err(|_| range(format!("Invalid currency code : {code}")))?;
                let mut cprefs = CurrencyFormatterPreferences::from(&locale);
                cprefs.numbering_system = prefs.numbering_system;
                let usage = if opt(o, "currencySign") == Some("accounting") {
                    CurrencyUsage::Accounting
                } else {
                    CurrencyUsage::Standard
                };
                let copts = CurrencyFormatterOptions::from(usage);
                let f = match opt(o, "currencyDisplay") {
                    Some("code") => CurrencyFormatter::try_new_code(cprefs, currency, copts),
                    Some("narrowSymbol") => CurrencyFormatter::try_new_symbol_narrow(cprefs, currency, copts),
                    // Plural currency names cost 1.6 MiB of data for a rarely used display.
                    Some("name") => return Err(range("Intl.NumberFormat currencyDisplay \"name\" is not supported")),
                    _ => CurrencyFormatter::try_new_symbol(cprefs, currency, copts),
                };
                Shell::Currency(f.map_err(data_error)?)
            }
            (style, true) => return Err(range(format!("notation \"compact\" is not supported with style \"{style}\""))),
            (style, false) => return Err(range(format!("style \"{style}\" is not supported"))),
        };
        let sign_of = |sign| {
            let sink = Sink::of(&decimal.format(&Decimal::new(sign, 1u32.into())));
            let span = sink.spans.iter().find(|s| matches!(s.part.value, "minusSign" | "plusSign"));
            span.map(|s| sink.text[s.start..s.end].chars().filter(|c| !super::parts::is_literal_char(*c)).collect())
                .unwrap_or_default()
        };
        let numbering = numbering_of(&Sink::of(&decimal.format(&Decimal::from(1234567890u64))).text);
        Ok(Self {
            minus: sign_of(Sign::Negative),
            plus: sign_of(Sign::Positive),
            decimal,
            plain,
            shell,
            digits: Digits::from_options(o),
            sign_display: opt(o, "signDisplay").unwrap_or("auto").to_owned(),
            numbering,
            arabic_percent: locale.id.language.as_str() != "ur",
        })
    }

    fn sign(&self, negative: bool, zero: bool) -> Sign {
        match (self.sign_display.as_str(), negative) {
            ("never", _) => Sign::None,
            ("always", true) | ("auto", true) => Sign::Negative,
            ("always", false) => Sign::Positive,
            ("exceptZero", _) if zero => Sign::None,
            ("exceptZero", true) | ("negative", true) if !zero => Sign::Negative,
            ("exceptZero", false) => Sign::Positive,
            _ => Sign::None,
        }
    }

    pub(crate) fn format(&self, x: &Num) -> Result<Pieces, Error> {
        let (value, special) = match x {
            Num::NaN => (Decimal::from(0u32), Some(("nan", "NaN"))),
            Num::Infinity(neg) => {
                (Decimal::new(if *neg { Sign::Negative } else { Sign::None }, 0u32.into()), Some(("infinity", "∞")))
            }
            Num::Finite(d) => (d.clone(), None),
        };
        let mut value = value;
        if matches!(self.shell, Shell::Percent(_, _, true)) {
            value.multiply_pow10(2);
        }
        let negative = value.sign == Sign::Negative;
        let (rounded, exponent) = match (&self.shell, special) {
            (_, Some(_)) => (value.clone(), 0),
            (Shell::Compact(c), None) => self.compact(c, &value),
            _ => (self.digits.round(&value), 0),
        };
        let zero = special.is_none_or(|(kind, _)| kind == "nan") && rounded.absolute.is_zero();
        let sign = match special {
            Some(("nan", _)) if self.sign_display == "always" => Sign::Positive,
            Some(("nan", _)) => Sign::None,
            _ => self.sign(negative, zero),
        };
        let signed = Decimal::new(sign, rounded.absolute.clone());
        let mut core = Pieces::default();
        match special {
            Some((kind, text)) => core.push(kind, text),
            None => {
                number_pieces(&mut core, &Sink::of(&self.decimal.format(&Decimal::new(Sign::None, rounded.absolute.clone()))))
            }
        }
        let one = Decimal::new(sign, 1u32.into());
        let shell = match &self.shell {
            Shell::Decimal => Sink::of(&self.decimal.format(&if special.is_some() { one } else { signed })),
            Shell::Compact(c) if special.is_none() => match c.format_with_exponent(&signed, exponent) {
                Ok(w) => Sink::of(&w),
                Err(_) => Sink::of(&self.decimal.format(&signed)),
            },
            Shell::Compact(_) => Sink::of(&self.decimal.format(&one)),
            Shell::Percent(standard, explicit, _) => {
                let input = if special.is_some() { &one } else { &signed };
                // The explicit-sign formatter adds the plus itself.
                let mut sink = if sign == Sign::Positive {
                    Sink::of(&explicit.format(&Decimal::new(Sign::None, input.absolute.clone())))
                } else {
                    Sink::of(&standard.format(input))
                };
                // ICU4X keeps percent data per locale only; CLDR's `arab` and most `arabext`
                // symbols use U+066A.
                if self.numbering == "arabext" && self.arabic_percent {
                    sink = Sink { text: sink.text.replace('%', "\u{66a}"), spans: Vec::new() };
                }
                if self.numbering == "arab" {
                    sink = Sink {
                        text: sink
                            .text
                            .replace("\u{200e}%\u{200e}", "\u{66a}\u{61c}")
                            .replace("\u{200e}-", "\u{61c}-")
                            .replace("\u{200e}+", "\u{61c}+")
                            .replace('%', "\u{66a}"),
                        spans: Vec::new(),
                    };
                }
                sink
            }
            Shell::Currency(f) => Sink::of(&f.format_fixed_decimal(if special.is_some() { &one } else { &signed })),
            Shell::Unit(names) => {
                names.format(if special.is_some() { &one } else { &signed }, &self.decimal, special.is_some())
            }
        };
        let symbol = match self.shell {
            Shell::Decimal => "literal",
            Shell::Compact(_) => "compact",
            Shell::Percent(_, _, true) => "percentSign",
            Shell::Percent(_, _, false) | Shell::Unit(_) => "unit",
            Shell::Currency(_) => "currency",
        };
        let shown = if special.is_some() { Decimal::from(1u32) } else { Decimal::new(Sign::None, rounded.absolute) };
        Ok(self.splice(&shell, &shown, core, symbol, sign))
    }

    /// Replaces the number in a formatted shell with `core`, classifying the affixes.
    fn splice(&self, shell: &Sink, shown: &Decimal, core: Pieces, symbol: &'static str, sign: Sign) -> Pieces {
        let number = shell.spans.iter().filter(|s| s.part.category == "decimal" && is_number_part(s.part.value));
        let (start, end) = match (number.clone().map(|s| s.start).min(), number.map(|s| s.end).max()) {
            (Some(start), Some(end)) => (start, end),
            _ => {
                let plain = Sink::of(&self.plain.format(shown)).text;
                match shell.text.find(&plain) {
                    Some(at) => (at, at + plain.len()),
                    // A unit pattern can name the quantity without the number, as Arabic's "one".
                    None => (shell.text.len(), shell.text.len()),
                }
            }
        };
        let mut sign = match sign {
            Sign::Negative => Some((self.minus.as_str(), "minusSign")),
            Sign::Positive => Some((self.plus.as_str(), "plusSign")),
            Sign::None => None,
        };
        let mut out = Pieces::default();
        if start == shell.text.len() && matches!(self.shell, Shell::Unit(_)) {
            push_affix(&mut out, &shell.text, symbol, &mut sign);
            return out;
        }
        push_affix(&mut out, &shell.text[..start], symbol, &mut sign);
        out.0.extend(core.0);
        push_affix(&mut out, &shell.text[end.max(start)..], symbol, &mut sign);
        out
    }

    /// Scales into the compact range and rounds, moving up a power when rounding overflows.
    fn compact(&self, c: &CompactDecimalFormatter, x: &Decimal) -> (Decimal, u8) {
        let magnitude = |d: &Decimal| if d.absolute.is_zero() { 0 } else { d.absolute.nonzero_magnitude_start() };
        let mut exponent = c.compact_exponent_for_magnitude(magnitude(x));
        for _ in 0..2 {
            let mut scaled = x.clone();
            scaled.multiply_pow10(-i16::from(exponent));
            let rounded = self.digits.round(&scaled);
            let next = c.compact_exponent_for_magnitude(magnitude(&rounded) + i16::from(exponent));
            if next == exponent || rounded.absolute.is_zero() {
                return (rounded, exponent);
            }
            exponent = next;
        }
        let mut scaled = x.clone();
        scaled.multiply_pow10(-i16::from(exponent));
        (self.digits.round(&scaled), exponent)
    }
}

fn is_number_part(value: &str) -> bool {
    matches!(value, "integer" | "group" | "decimal" | "fraction")
}

/// Number parts by kind; everything else becomes literal text.
pub(crate) fn number_pieces(out: &mut Pieces, sink: &Sink) {
    for (start, end, span) in sink.segments(|s| s.part.category == "decimal" && is_number_part(s.part.value)) {
        let kind = match span.map(|s| s.part.value) {
            Some("integer") => "integer",
            Some("group") => "group",
            Some("decimal") => "decimal",
            Some(_) => "fraction",
            None => "literal",
        };
        out.push(kind, &sink.text[start..end]);
    }
}

pub(crate) fn currency_digits(code: &str) -> Result<u8, Error> {
    let currency = CurrencyType::try_from_str(code).map_err(|_| range(format!("Invalid currency code : {code}")))?;
    let fractions: DataResponse<CurrencyFractionsV1> =
        icu_experimental::provider::Baked.load(Default::default()).map_err(data_error)?;
    Ok(fractions.payload.get().resolve(currency).digits)
}

/// The numbering system numbers use in a locale, with an optional `-u-nu` override.
pub(crate) fn numbering_for(
    locale: &Locale,
    nu: Option<icu_locale_core::preferences::extensions::unicode::keywords::NumberingSystem>,
) -> &'static str {
    let mut prefs = DecimalFormatterPreferences::from(locale);
    if nu.is_some() {
        prefs.numbering_system = nu;
    }
    DecimalFormatter::try_new(prefs, Default::default())
        .map_or("latn", |d| numbering_of(&Sink::of(&d.format(&Decimal::from(0u32))).text))
}

/// The numbering system whose zero digit appears first in `text`.
pub(crate) fn numbering_of(text: &str) -> &'static str {
    const ZEROS: [(u32, &str); 22] = [
        (0x30, "latn"),
        (0x660, "arab"),
        (0x6f0, "arabext"),
        (0x966, "deva"),
        (0x9e6, "beng"),
        (0xa66, "guru"),
        (0xae6, "gujr"),
        (0xb66, "orya"),
        (0xbe6, "tamldec"),
        (0xc66, "telu"),
        (0xce6, "knda"),
        (0xd66, "mlym"),
        (0xe50, "thai"),
        (0xed0, "laoo"),
        (0xf20, "tibt"),
        (0x1040, "mymr"),
        (0x17e0, "khmr"),
        (0x1810, "mong"),
        (0xff10, "fullwide"),
        (0x1946, "limb"),
        (0x7c0, "nkoo"),
        (0x1e950, "adlm"),
    ];
    for c in text.chars() {
        let c = c as u32;
        if let Some((_, name)) = ZEROS.iter().find(|(zero, _)| (*zero..*zero + 10).contains(&c)) {
            return name;
        }
    }
    "latn"
}

#[cfg(test)]
#[path = "number_tests.rs"]
mod tests;
