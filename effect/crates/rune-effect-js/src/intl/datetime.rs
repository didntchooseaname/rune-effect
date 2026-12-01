use icu_calendar::types::RataDie;
use icu_calendar::{Date, Gregorian};
use icu_datetime::fieldsets::builder::{DateFields, FieldSetBuilder, ZoneStyle};
use icu_datetime::fieldsets::enums::CompositeFieldSet;
use icu_datetime::options::{Length, SubsecondDigits, TimePrecision, YearStyle};
use icu_datetime::pattern::{DateTimePattern, FixedCalendarDateTimeNames};
use icu_datetime::preferences::HourCycle;
use icu_datetime::range::FixedCalendarDateRangeFormatter;
use icu_datetime::{DateTimeFormatterPreferences, FixedCalendarDateTimeFormatter};
use icu_locale_core::Locale;
use icu_time::zone::models::AtTime;
use icu_time::zone::{UtcOffset, ZoneNameTimestamp};
use icu_time::{Time, TimeZoneInfo, ZonedDateTime};

use super::number::numbering_for;
use super::parts::{Pieces, Sink};
use super::zone::{Zone, Zones};
use super::{Error, Natives, State, data_error, js, locale, numbering_system, opt, opt_bool, opt_num, range};
use crate::Data;

type Zoned = ZonedDateTime<Gregorian, TimeZoneInfo<AtTime>>;

const UNIX_EPOCH_RD: i64 = 719_163;
const MS_PER_DAY: f64 = 86_400_000.0;
const MAX_TIME: f64 = 8.64e15;

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("dtfNew", |ctx, s: &State, args| {
        let (key, tag, options) = (args.str(0)?, args.str(1)?, args.data(2));
        let id = s.dtf.borrow_mut().id(key, || DateFormat::new(&s.zones, &tag, &options, &s.time_zone))?;
        js(ctx, id)
    })?;
    n.def("dtfResolved", |ctx, s: &State, args| js(ctx, &s.dtf.borrow().get(args.id(0)?)?.resolved))?;
    n.def("dtfFormat", |ctx, s: &State, args| {
        let f = s.dtf.borrow().get(args.id(0)?)?;
        js(ctx, f.format(&s.zones, args.num(1)?)?.text())
    })?;
    n.def("dtfParts", |ctx, s: &State, args| {
        let f = s.dtf.borrow().get(args.id(0)?)?;
        f.format(&s.zones, args.num(1)?)?.to_js(ctx, None)
    })?;
    n.def("dtfRange", |ctx, s: &State, args| {
        let f = s.dtf.borrow().get(args.id(0)?)?;
        js(ctx, f.format_range(&s.zones, args.num(1)?, args.num(2)?)?.text())
    })?;
    n.def("dtfRangeParts", |ctx, s: &State, args| {
        let f = s.dtf.borrow().get(args.id(0)?)?;
        f.format_range(&s.zones, args.num(1)?, args.num(2)?)?.to_js(ctx, None)
    })
}

pub(crate) struct DateFormat {
    names: FixedCalendarDateTimeNames<Gregorian, CompositeFieldSet>,
    pattern: DateTimePattern,
    range: Option<FixedCalendarDateRangeFormatter<Gregorian, CompositeFieldSet>>,
    separator: String,
    zone: Zone,
    pub(crate) resolved: Data,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Hc {
    H11,
    H12,
    H23,
    H24,
}

impl Hc {
    fn letter(self) -> char {
        match self {
            Hc::H11 => 'K',
            Hc::H12 => 'h',
            Hc::H23 => 'H',
            Hc::H24 => 'k',
        }
    }

    fn of_letter(c: char) -> Option<Self> {
        Some(match c {
            'K' => Hc::H11,
            'h' => Hc::H12,
            'H' => Hc::H23,
            'k' => Hc::H24,
            _ => return None,
        })
    }

    fn name(self) -> &'static str {
        match self {
            Hc::H11 => "h11",
            Hc::H12 => "h12",
            Hc::H23 => "h23",
            Hc::H24 => "h24",
        }
    }
}

impl DateFormat {
    pub(crate) fn new(zones: &Zones, tag: &str, o: &Data, default_zone: &str) -> Result<Self, Error> {
        let locale: Locale = locale::parse(tag)?;
        let zone = zones.resolve(opt(o, "timeZone").unwrap_or(default_zone))?;
        let mut prefs = DateTimeFormatterPreferences::from(&locale);
        if let Some(nu) = opt(o, "numberingSystem") {
            prefs.numbering_system = Some(numbering_system(nu)?);
        }
        let requested = match (opt_bool(o, "hour12"), opt(o, "hourCycle")) {
            (Some(true), _) => None,
            (Some(false), _) => Some(Hc::H23),
            (None, Some("h11")) => Some(Hc::H11),
            (None, Some("h12")) => Some(Hc::H12),
            (None, Some("h23")) => Some(Hc::H23),
            (None, Some("h24")) => Some(Hc::H24),
            _ => None,
        };
        prefs.hour_cycle = match (opt_bool(o, "hour12"), requested) {
            (Some(true), _) => Some(HourCycle::Clock12),
            (_, Some(Hc::H11)) => Some(HourCycle::H11),
            (_, Some(Hc::H12)) => Some(HourCycle::H12),
            (_, Some(Hc::H23 | Hc::H24)) => Some(HourCycle::H23),
            _ => None,
        };
        let styled = opt(o, "dateStyle").is_some() || opt(o, "timeStyle").is_some();
        if !styled && opt(o, "dayPeriod").is_some() {
            return Err(range("dayPeriod is not supported"));
        }
        let build = |b: FieldSetBuilder| b.build_composite().map_err(|e| range(format!("unsupported date-time options: {e:?}")));
        let fields = build(if styled { style_fields(o) } else { component_fields(o, false) })?;
        let formatter = FixedCalendarDateTimeFormatter::<Gregorian, CompositeFieldSet>::try_new(prefs, fields)
            .map_err(|e| range(format!("unsupported date-time options: {e}")))?;
        let sample = zoned(zones, &zone, 981_173_106_789.0)?;
        let base = formatter.format(&sample).pattern().to_string();
        let letter = |p: &str| Tok::parse(p).iter().find_map(Tok::hour).and_then(Hc::of_letter);
        let hc = requested.or_else(|| letter(&base));
        // ICU's generator keeps the locale's own hour width unless the cycle changed.
        let default_hc = match requested {
            Some(_) if opt(o, "minute") == Some("2-digit") => {
                let mut plain = prefs;
                plain.hour_cycle = None;
                let mut b = FieldSetBuilder::new();
                b.time_precision = Some(TimePrecision::Minute);
                b.length = Some(Length::Short);
                FixedCalendarDateTimeFormatter::<Gregorian, CompositeFieldSet>::try_new(plain, build(b)?)
                    .ok()
                    .and_then(|f| letter(&f.format(&sample).pattern().to_string()))
            }
            _ => hc,
        };
        let adjusted = adjust(&base, o, styled, hc, hc == default_hc);
        let pattern =
            DateTimePattern::try_from_pattern_str(&adjusted).map_err(|e| range(format!("bad pattern {adjusted}: {e}")))?;
        let mut names = FixedCalendarDateTimeNames::<Gregorian, CompositeFieldSet>::try_new(prefs).map_err(data_error)?;
        names.include_for_pattern(&pattern).map_err(|e| range(format!("{e:?}")))?;
        let timed = opt(o, "timeStyle").is_some() || ["hour", "minute", "second"].iter().any(|k| opt(o, k).is_some());
        let range = if timed {
            let range_fields = if styled { fields } else { build(component_fields(o, true))? };
            FixedCalendarDateRangeFormatter::<Gregorian, CompositeFieldSet>::try_new(prefs, range_fields).ok()
        } else {
            None
        };
        let separator = separator(zones, prefs).unwrap_or_else(|| "\u{2009}\u{2013}\u{2009}".into());
        let mut this = Self { names, pattern, range, separator, zone, resolved: Data::Nil };
        let nu = numbering_for(&locale, prefs.numbering_system);
        this.resolved = resolved(&adjusted, styled, hc, &this.zone.id, nu);
        Ok(this)
    }

    pub(crate) fn format(&self, zones: &Zones, ms: f64) -> Result<Pieces, Error> {
        let input = zoned(zones, &self.zone, ms)?;
        let sink = Sink::try_of(&self.names.with_pattern_unchecked(&self.pattern).format(&input))?;
        Ok(pieces(&sink, false))
    }

    /// ICU4X's range formatter when the pattern shows a time; date-only ranges repeat the fields
    /// from the greatest difference down (ICU4X's date-only interval patterns can miss names).
    pub(crate) fn format_range(&self, zones: &Zones, a: f64, b: f64) -> Result<Pieces, Error> {
        let (x, y) = (self.format(zones, a)?, self.format(zones, b)?);
        let mut out = Pieces::default();
        if x == y {
            x.0.iter().for_each(|p| out.push_with(p.kind, &p.text, Some("shared")));
            return Ok(out);
        }
        if let Some(range) = &self.range {
            // ICU4X compares zone name timestamps too; both ends use the start's.
            let (start, end) = (zoned_at(zones, &self.zone, a, a)?, zoned_at(zones, &self.zone, b, a)?);
            return Ok(pieces(&Sink::of(&range.format(&start, &end)), true));
        }
        let level = |kind: &str| match kind {
            "era" | "year" | "relatedYear" | "yearName" => 3,
            "month" => 2,
            "day" | "weekday" => 1,
            _ => 0,
        };
        let aligned = x.0.len() == y.0.len() && x.0.iter().zip(&y.0).all(|(p, q)| p.kind == q.kind);
        let diff =
            if aligned { x.0.iter().zip(&y.0).filter(|(p, q)| p.text != q.text).map(|(p, _)| level(p.kind)).max() } else { None };
        let numeric_month = x.0.iter().any(|p| p.kind == "month" && p.text.chars().all(char::is_numeric));
        let repeated: Vec<usize> = match diff {
            Some(d @ (1 | 2)) if !numeric_month => (0..x.0.len()).filter(|&i| (1..=d).contains(&level(x.0[i].kind))).collect(),
            _ => Vec::new(),
        };
        let (from, to) = match (repeated.first(), repeated.last()) {
            (Some(&f), Some(&t)) => (f, t + 1),
            _ => (0, x.0.len()),
        };
        let push = |out: &mut Pieces, ps: &[super::parts::Piece], source| {
            ps.iter().for_each(|p| out.push_with(p.kind, &p.text, Some(source)))
        };
        push(&mut out, &x.0[..from], "shared");
        push(&mut out, &x.0[from..to], "startRange");
        out.push_with("literal", &self.separator, Some("shared"));
        push(&mut out, &y.0[from..to], "endRange");
        push(&mut out, &x.0[to..], "shared");
        Ok(out)
    }
}

/// The locale's range separator, taken from a time range.
fn separator(zones: &Zones, prefs: DateTimeFormatterPreferences) -> Option<String> {
    let mut b = FieldSetBuilder::new();
    b.time_precision = Some(TimePrecision::Minute);
    b.length = Some(Length::Short);
    let f = FixedCalendarDateRangeFormatter::<Gregorian, CompositeFieldSet>::try_new(prefs, b.build_composite().ok()?).ok()?;
    let utc = zones.resolve("UTC").ok()?;
    let (start, end) = (zoned(zones, &utc, 36_000_000.0).ok()?, zoned_at(zones, &utc, 46_800_000.0, 36_000_000.0).ok()?);
    let sink = Sink::of(&f.format(&start, &end));
    let first = sink.spans.iter().find(|s| s.part.value == "startRange")?;
    let second = sink.spans.iter().find(|s| s.part.value == "endRange")?;
    sink.text.get(first.end..second.start).map(str::to_owned).filter(|s| !s.is_empty())
}

/// The local wall time and zone at an epoch instant.
fn zoned(zones: &Zones, zone: &Zone, ms: f64) -> Result<Zoned, Error> {
    zoned_at(zones, zone, ms, ms)
}

/// Like `zoned`, naming the zone as at `named_ms`.
fn zoned_at(zones: &Zones, zone: &Zone, ms: f64, named_ms: f64) -> Result<Zoned, Error> {
    if !ms.is_finite() || ms.abs() > MAX_TIME {
        return Err(range("Invalid time value"));
    }
    let ms = ms.trunc();
    let offset = zones.offset(zone, ms);
    let local = ms + f64::from(offset) * 1000.0;
    let days = (local / MS_PER_DAY).floor();
    let in_day = (local - days * MS_PER_DAY) as u32;
    let date = Date::from_rata_die(RataDie::new(UNIX_EPOCH_RD + days as i64), Gregorian);
    let (h, m, s, milli) = (in_day / 3_600_000, in_day / 60_000 % 60, in_day / 1000 % 60, in_day % 1000);
    let time = Time::try_new(h as u8, m as u8, s as u8, milli * 1_000_000).map_err(|_| range("Invalid time value"))?;
    let stamp = ZoneNameTimestamp::from_epoch_seconds((named_ms.trunc() / 1000.0).floor() as i64);
    let tz = zone.tz.with_offset(UtcOffset::try_from_seconds(offset).ok()).with_zone_name_timestamp(stamp);
    Ok(ZonedDateTime { date, time, zone: tz })
}

fn length(style: &str) -> Length {
    match style {
        "full" | "long" => Length::Long,
        "medium" => Length::Medium,
        _ => Length::Short,
    }
}

fn style_fields(o: &Data) -> FieldSetBuilder {
    let mut b = FieldSetBuilder::new();
    if let Some(ds) = opt(o, "dateStyle") {
        b.date_fields = Some(if ds == "full" { DateFields::YMDE } else { DateFields::YMD });
        b.year_style = Some(if ds == "short" { YearStyle::Auto } else { YearStyle::Full });
    }
    if let Some(ts) = opt(o, "timeStyle") {
        b.time_precision = Some(if ts == "short" { TimePrecision::Minute } else { TimePrecision::Second });
        b.zone_style = match ts {
            "full" => Some(ZoneStyle::SpecificLong),
            "long" => Some(ZoneStyle::SpecificShort),
            _ => None,
        };
    }
    b.length = Some(length(opt(o, "dateStyle").or(opt(o, "timeStyle")).unwrap_or("medium")));
    b
}

/// `exact` keeps ICU4X's own length mapping, for formatters whose pattern is not adjusted.
fn component_fields(o: &Data, exact: bool) -> FieldSetBuilder {
    let has = |k: &str| opt(o, k).is_some();
    let year = has("year") || has("era");
    let timed =
        ["hour", "minute", "second", "timeZoneName"].iter().any(|k| has(k)) || opt_num(o, "fractionalSecondDigits").is_some();
    let mut b = FieldSetBuilder::new();
    b.date_fields = match (year, has("month"), has("day"), has("weekday")) {
        (false, false, false, false) if !timed => Some(DateFields::YMD),
        (false, false, false, false) => None,
        (_, false, false, false) => Some(DateFields::Y),
        (false, true, false, false) => Some(DateFields::M),
        (true, true, false, false) => Some(DateFields::YM),
        (false, false, true, false) => Some(DateFields::D),
        (false, true, true, false) => Some(DateFields::MD),
        (true, _, true, false) => Some(DateFields::YMD),
        (false, false, false, true) => Some(DateFields::E),
        (false, false, true, true) => Some(DateFields::DE),
        (false, true, _, true) => Some(DateFields::MDE),
        (true, _, _, true) => Some(DateFields::YMDE),
    };
    if b.date_fields.is_some_and(|d| matches!(d, DateFields::Y | DateFields::YM | DateFields::YMD | DateFields::YMDE)) {
        b.year_style = Some(if has("era") { YearStyle::WithEra } else { YearStyle::Full });
    }
    // Long patterns spell the month out in every locale; `adjust` then narrows the width.
    b.length = Some(match (opt(o, "month"), opt(o, "weekday")) {
        (Some("numeric" | "2-digit"), _) | (None, None) => Length::Short,
        (Some("short" | "narrow"), _) | (None, Some("short" | "narrow")) if exact => Length::Medium,
        _ => Length::Long,
    });
    b.time_precision = match opt_num(o, "fractionalSecondDigits") {
        Some(n) => Some(TimePrecision::Subsecond(match n as u8 {
            1 => SubsecondDigits::S1,
            2 => SubsecondDigits::S2,
            _ => SubsecondDigits::S3,
        })),
        None if has("second") => Some(TimePrecision::Second),
        None if has("minute") => Some(TimePrecision::Minute),
        None if has("hour") => Some(TimePrecision::Hour),
        None => None,
    };
    b.zone_style = opt(o, "timeZoneName").map(|z| match z {
        "long" => ZoneStyle::SpecificLong,
        "shortOffset" => ZoneStyle::LocalizedOffsetShort,
        "longOffset" => ZoneStyle::LocalizedOffsetLong,
        "shortGeneric" => ZoneStyle::GenericShort,
        "longGeneric" => ZoneStyle::GenericLong,
        _ => ZoneStyle::SpecificShort,
    });
    b
}

/// A UTS 35 pattern token: a field run or raw literal text (quotes kept).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Tok {
    Field(char, usize),
    Lit(String),
}

impl Tok {
    pub(crate) fn parse(pattern: &str) -> Vec<Tok> {
        let mut out = Vec::new();
        let mut chars = pattern.chars().peekable();
        while let Some(c) = chars.next() {
            if c.is_ascii_alphabetic() {
                let mut n = 1;
                while chars.next_if_eq(&c).is_some() {
                    n += 1;
                }
                out.push(Tok::Field(c, n));
                continue;
            }
            let mut lit = String::from(c);
            if c == '\'' {
                while let Some(q) = chars.next() {
                    lit.push(q);
                    if q == '\'' {
                        if chars.peek() == Some(&'\'') {
                            lit.push('\'');
                            chars.next();
                        } else {
                            break;
                        }
                    }
                }
            }
            match out.last_mut() {
                Some(Tok::Lit(prev)) => prev.push_str(&lit),
                _ => out.push(Tok::Lit(lit)),
            }
        }
        out
    }

    fn hour(&self) -> Option<char> {
        match self {
            Tok::Field(c @ ('h' | 'H' | 'K' | 'k'), _) => Some(*c),
            _ => None,
        }
    }

    pub(crate) fn render(toks: &[Tok]) -> String {
        let mut s = String::new();
        for t in toks {
            match t {
                Tok::Field(c, n) => (0..*n).for_each(|_| s.push(*c)),
                Tok::Lit(l) => s.push_str(l),
            }
        }
        s
    }
}

fn text_width(v: &str) -> usize {
    match v {
        "long" => 4,
        "narrow" => 5,
        _ => 3,
    }
}

/// Matches field widths to the requested options, as ICU's pattern generator does,
/// and applies the resolved hour cycle.
pub(crate) fn adjust(pattern: &str, o: &Data, styled: bool, hc: Option<Hc>, default_cycle: bool) -> String {
    let mut toks = Tok::parse(pattern);
    for t in &mut toks {
        let Tok::Field(c, n) = t else { continue };
        if let Some(want) = hc
            && matches!(c, 'h' | 'H' | 'K' | 'k')
        {
            if *c != want.letter() && matches!(want, Hc::H11 | Hc::H24) {
                *n = 1;
            }
            *c = want.letter();
            match (opt(o, "hour"), opt(o, "minute")) {
                (Some("2-digit"), _) => *n = 2,
                (Some("numeric"), Some("2-digit")) if default_cycle => *n = 1,
                _ => {}
            }
        }
        if styled {
            continue;
        }
        // Widths change only within a kind: a numeric month stays numeric when text was asked.
        let numeric = *n <= 2;
        match (*c, opt(o, field_option(*c))) {
            ('G', Some(v)) => *n = text_width(v),
            ('y', Some("2-digit")) => *n = 2,
            ('M' | 'L' | 'd', Some("2-digit")) if numeric => *n = 2,
            ('M' | 'L', Some(v)) if !numeric && v != "numeric" && v != "2-digit" => *n = text_width(v),
            ('E', Some(v)) => *n = text_width(v),
            ('c' | 'e', Some(v)) if !numeric => *n = text_width(v),
            _ => {}
        }
    }
    Tok::render(&toks)
}

fn field_option(c: char) -> &'static str {
    match c {
        'G' => "era",
        'y' => "year",
        'M' | 'L' => "month",
        'd' => "day",
        'E' | 'c' | 'e' => "weekday",
        _ => "",
    }
}

fn resolved(pattern: &str, styled: bool, hc: Option<Hc>, zone: &str, nu: &str) -> Data {
    let mut fields = vec![("calendar", Data::str("gregory")), ("numberingSystem", Data::str(nu)), ("timeZone", Data::str(zone))];
    let toks = Tok::parse(pattern);
    if let Some(hc) =
        toks.iter().find_map(Tok::hour).and_then(Hc::of_letter).or(hc).filter(|_| toks.iter().any(|t| t.hour().is_some()))
    {
        fields.push(("hourCycle", Data::str(hc.name())));
        fields.push(("hour12", Data::Bool(matches!(hc, Hc::H11 | Hc::H12))));
    }
    if styled {
        return Data::map(fields);
    }
    let numeric = |n: usize| Data::str(if n == 2 { "2-digit" } else { "numeric" });
    let text = |n: usize| {
        Data::str(match n {
            4 => "long",
            5 => "narrow",
            _ => "short",
        })
    };
    for t in toks {
        let Tok::Field(c, n) = t else { continue };
        let field = match c {
            'G' => ("era", text(n)),
            'y' => ("year", numeric(n)),
            'M' | 'L' if n <= 2 => ("month", numeric(n)),
            'M' | 'L' => ("month", text(n)),
            'd' => ("day", numeric(n)),
            'E' | 'c' | 'e' => ("weekday", text(n)),
            'h' | 'H' | 'K' | 'k' => ("hour", numeric(n)),
            'm' => ("minute", numeric(n)),
            's' => ("second", numeric(n)),
            'S' => ("fractionalSecondDigits", Data::Num(n as f64)),
            'z' => ("timeZoneName", Data::str(if n == 4 { "long" } else { "short" })),
            'O' => ("timeZoneName", Data::str(if n == 4 { "longOffset" } else { "shortOffset" })),
            'v' => ("timeZoneName", Data::str(if n == 4 { "longGeneric" } else { "shortGeneric" })),
            _ => continue,
        };
        if !fields.iter().any(|(k, _)| *k == field.0) {
            fields.push(field);
        }
    }
    Data::map(fields)
}

fn js_type(value: &str) -> &'static str {
    match value {
        "era" => "era",
        "year" | "extendedYear" => "year",
        "relatedYear" => "relatedYear",
        "yearName" => "yearName",
        "month" => "month",
        "day" => "day",
        "weekday" => "weekday",
        "dayPeriod" => "dayPeriod",
        "hour" => "hour",
        "minute" => "minute",
        "second" => "second",
        "timeZoneName" => "timeZoneName",
        _ => "literal",
    }
}

/// Flattens ICU4X parts into `formatToParts` entries; with `range`, tags each with its source.
fn pieces(sink: &Sink, range: bool) -> Pieces {
    let text = &sink.text;
    let mut out = Pieces::default();
    let within = |at: usize, value: &str| sink.spans.iter().any(|s| s.part.value == value && s.start <= at && at < s.end);
    let source = |at: usize| {
        range.then(|| {
            if within(at, "startRange") {
                "startRange"
            } else if within(at, "endRange") {
                "endRange"
            } else {
                "shared"
            }
        })
    };
    let field_at = |at: usize| {
        sink.spans
            .iter()
            .filter(|s| s.part.category == "datetime" && !matches!(s.part.value, "startRange" | "endRange"))
            .filter(|s| s.start <= at && at < s.end)
            .max_by_key(|s| s.end - s.start)
            .copied()
    };
    let mut i = 0;
    while i < text.len() {
        if let Some(span) = field_at(i) {
            let kind = js_type(span.part.value);
            let src = source(span.start);
            if kind == "second"
                && let Some(sep) = sink.part_at_value(span.start, span.end, "decimal")
            {
                out.push_with("second", &text[span.start..sep.start], src);
                out.push_with("literal", &text[sep.start..sep.end], src);
                out.push_with("fractionalSecond", &text[sep.end..span.end], src);
            } else {
                out.push_with(kind, &text[span.start..span.end], src);
            }
            i = span.end;
        } else {
            let mut j = i + text[i..].chars().next().map_or(1, char::len_utf8);
            while j < text.len() && field_at(j).is_none() && source(j) == source(i) {
                j += text[j..].chars().next().map_or(1, char::len_utf8);
            }
            out.push_with("literal", &text[i..j], source(i));
            i = j;
        }
    }
    // As V8 does for web compatibility: CLDR's narrow no-break spaces become plain spaces.
    for p in &mut out.0 {
        if p.text.contains('\u{202f}') {
            p.text = p.text.replace('\u{202f}', " ");
        }
    }
    out
}

impl Sink {
    /// The first span with a given part value inside `[start, end)`.
    fn part_at_value(&self, start: usize, end: usize, value: &str) -> Option<super::parts::Span> {
        self.spans.iter().filter(|s| s.part.value == value && s.start >= start && s.end <= end).min_by_key(|s| s.start).copied()
    }
}

#[cfg(test)]
#[path = "datetime_tests.rs"]
mod tests;
