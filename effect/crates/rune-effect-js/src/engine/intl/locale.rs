use icu_calendar::week::WeekInformation;
use icu_locale::{LocaleCanonicalizer, LocaleExpander, TransformResult};
use icu_locale_core::extensions::unicode::{Key, Value};
use icu_locale_core::subtags::{Language, Region, Script};
use icu_locale_core::{LanguageIdentifier, Locale};
use icu_time::zone::iana::IanaParserExtended;
use rquickjs::Object;

use super::{Error, Natives, State, js, js_strings, opt, range};
use crate::Data;

pub(crate) fn install(n: &Natives<'_>) -> rquickjs::Result<()> {
    n.def("defaultLocale", |ctx, s: &State, _| js(ctx, s.locale.as_str()))?;
    n.def("defaultTimeZone", |ctx, s: &State, _| js(ctx, s.time_zone.as_str()))?;
    n.def("canonicalize", |ctx, _, args| js_strings(ctx, canonicalize(&args.strings(0)?)?))?;
    n.def("resolve", |ctx, s: &State, args| {
        let keys = args.strings(1)?;
        let (base, ext) = resolve(&args.strings(0)?, &s.locale);
        let out = Object::new(ctx.clone())?;
        out.set("locale", base.to_string())?;
        let found = Object::new(ctx.clone())?;
        for key in keys {
            if let Some(v) = keyword(&ext, &key) {
                found.set(key, v)?;
            }
        }
        out.set("ext", found)?;
        Ok(out.into_value())
    })?;
    n.def("isSupported", |ctx, _, args| js(ctx, parse(&args.str(0)?).is_ok_and(|l| supported(&l.id))))?;
    n.def("localeNew", |ctx, _, args| {
        let mut loc = parse(&args.str(0)?)?;
        apply(&mut loc, &args.data(1))?;
        js(ctx, &describe(&loc))
    })?;
    n.def("maximize", |ctx, _, args| {
        let mut loc = parse(&args.str(0)?)?;
        LocaleExpander::new_extended().maximize(&mut loc.id);
        js(ctx, loc.to_string())
    })?;
    n.def("minimize", |ctx, _, args| {
        let mut loc = parse(&args.str(0)?)?;
        LocaleExpander::new_extended().minimize(&mut loc.id);
        js(ctx, loc.to_string())
    })?;
    n.def("weekInfo", |ctx, _, args| js(ctx, &week_info(&parse(&args.str(0)?)?)))?;
    n.def("supportedValues", |ctx, _, args| js_strings(ctx, supported_values(&args.str(0)?)?))
}

/// Parses and canonicalizes a BCP 47 tag (aliases, case, keyword order).
pub(crate) fn parse(tag: &str) -> Result<Locale, Error> {
    let invalid = || range(format!("Incorrect locale information provided: {tag}"));
    if tag.is_empty() || tag.starts_with("x-") || tag.contains('_') {
        return Err(invalid());
    }
    let mut loc = Locale::try_from_str(tag).map_err(|_| invalid())?;
    LocaleCanonicalizer::new_extended().canonicalize(&mut loc);
    Ok(loc)
}

pub(crate) fn canonicalize(tags: &[String]) -> Result<Vec<String>, Error> {
    let mut out: Vec<String> = Vec::new();
    for tag in tags {
        let s = parse(tag)?.to_string();
        if !out.contains(&s) {
            out.push(s);
        }
    }
    Ok(out)
}

/// The first requested locale with data, else the default; returns it without extensions
/// plus the requested locale's Unicode keywords.
pub(crate) fn resolve(requested: &[String], default: &str) -> (LanguageIdentifier, Locale) {
    for tag in requested {
        let Ok(loc) = parse(tag) else { continue };
        let mut base = loc.id.clone();
        loop {
            if supported(&base) {
                return (base, loc);
            }
            // Lookup: drop trailing subtags until something matches.
            if !base.variants.is_empty() {
                base.variants = Default::default();
            } else if base.region.is_some() {
                base.region = None;
            } else if base.script.is_some() {
                base.script = None;
            } else {
                break;
            }
        }
    }
    let loc = parse(default).unwrap_or(Locale::UNKNOWN);
    (loc.id.clone(), loc)
}

/// Whether CLDR knows the language (its likely subtags resolve).
fn supported(id: &LanguageIdentifier) -> bool {
    let mut lang = LanguageIdentifier { language: id.language, script: None, region: None, variants: Default::default() };
    id.language != Language::UNKNOWN && LocaleExpander::new_extended().maximize(&mut lang) == TransformResult::Modified
}

/// A Unicode extension keyword value; `-u-kn` alone reads as `"true"`.
pub(crate) fn keyword(loc: &Locale, key: &str) -> Option<String> {
    let key = Key::try_from_str(key).ok()?;
    let value = loc.extensions.unicode.keywords.get(&key)?;
    Some(if value.is_empty() { "true".into() } else { value.to_string() })
}

const KEYWORDS: [(&str, &str); 6] = [
    ("calendar", "ca"),
    ("collation", "co"),
    ("hourCycle", "hc"),
    ("caseFirst", "kf"),
    ("numberingSystem", "nu"),
    ("numeric", "kn"),
];

fn apply(loc: &mut Locale, options: &Data) -> Result<(), Error> {
    let bad = |what: &str, v: &str| range(format!("Incorrect locale information provided: {what} {v}"));
    if let Some(v) = opt(options, "language") {
        let lang = Language::try_from_str(v).map_err(|_| bad("language", v))?;
        if v.len() == 4 {
            return Err(bad("language", v));
        }
        loc.id.language = lang;
    }
    if let Some(v) = opt(options, "script") {
        loc.id.script = Some(Script::try_from_str(v).map_err(|_| bad("script", v))?);
    }
    if let Some(v) = opt(options, "region") {
        loc.id.region = Some(Region::try_from_str(v).map_err(|_| bad("region", v))?);
    }
    for (name, key) in KEYWORDS {
        let value = match (name, options.get(name)) {
            ("numeric", Some(Data::Bool(b))) => Some(if *b { "true" } else { "false" }.to_owned()),
            (_, Some(Data::Str(s))) => Some(s.to_string()),
            _ => None,
        };
        if let Some(v) = value {
            // `true` parses to the empty value, as `-u-kn` means `-u-kn-true`.
            let parsed = Value::try_from_str(&v).ok().filter(|p| !p.is_empty() || v == "true").ok_or_else(|| bad(name, &v))?;
            let key = Key::try_from_str(key).map_err(|_| bad(name, &v))?;
            loc.extensions.unicode.keywords.set(key, parsed);
        }
    }
    let tag = loc.to_string();
    *loc = parse(&tag)?;
    Ok(())
}

fn describe(loc: &Locale) -> Data {
    let id = &loc.id;
    let mut fields = vec![
        ("tag", Data::str(&loc.to_string())),
        ("baseName", Data::str(&id.to_string())),
        ("language", Data::str(id.language.as_str())),
    ];
    if let Some(s) = id.script {
        fields.push(("script", Data::str(s.as_str())));
    }
    if let Some(r) = id.region {
        fields.push(("region", Data::str(r.as_str())));
    }
    if !id.variants.is_empty() {
        fields.push(("variants", Data::str(&id.variants.to_string())));
    }
    for (name, key) in KEYWORDS {
        if let Some(v) = keyword(loc, key) {
            let v = if name == "numeric" { Data::Bool(v == "true") } else { Data::str(&v) };
            fields.push((name, v));
        }
    }
    if keyword(loc, "kn").is_none() {
        fields.push(("numeric", Data::Bool(false)));
    }
    Data::map(fields)
}

/// `{ firstDay, weekend }` with ISO weekday numbers (Monday is 1).
fn week_info(loc: &Locale) -> Data {
    let info = WeekInformation::try_new(loc.into()).ok();
    let first = info.map_or(1, |w| w.first_weekday as u8);
    let mut weekend = info.map_or_else(|| vec![6, 7], |w| w.weekend().map(|d| d as u8).collect::<Vec<_>>());
    weekend.sort_unstable();
    let weekend = weekend.into_iter().map(|d| Data::Num(f64::from(d))).collect();
    Data::map([("firstDay", Data::Num(f64::from(first))), ("weekend", Data::List(weekend))])
}

const NUMBERING_SYSTEMS: &str = "adlm ahom arab arabext bali beng bhks brah cakm cham deva diak fullwide gara gong gonm gujr gukh guru hanidec hmng hmnp java kali kawi khmr knda krai lana lanatham laoo latn lepc limb mathbold mathdbl mathmono mathsanb mathsans mlym modi mong mroo mtei mymr mymrepka mymrpao mymrshan mymrtlng nagm newa nkoo olck onao orya osma outlined rohg saur segment shrd sind sinh sora sund sunu takr talu tamldec telu thai tibt tirh tnsa tols vaii wara wcho";

// ISO 4217 active codes.
const CURRENCIES: &str = "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG";

fn supported_values(key: &str) -> Result<Vec<String>, Error> {
    let words = |s: &str| s.split(' ').map(str::to_owned).collect::<Vec<_>>();
    Ok(match key {
        "calendar" => words("gregory iso8601"),
        "collation" => Vec::new(),
        "currency" => words(CURRENCIES),
        "numberingSystem" => words(NUMBERING_SYSTEMS),
        "timeZone" => {
            let mut zones: Vec<String> = IanaParserExtended::new()
                .iter()
                .map(|z| if z.canonical == "Etc/UTC" { "UTC".to_owned() } else { z.canonical.to_owned() })
                .filter(|z| z != "Etc/Unknown")
                .collect();
            zones.sort();
            zones.dedup();
            zones
        }
        "unit" => Vec::new(),
        _ => return Err(range(format!("Invalid key : {key}"))),
    })
}

#[cfg(test)]
#[path = "locale_tests.rs"]
mod tests;
