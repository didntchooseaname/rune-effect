use icu_time::TimeZone;
use icu_time::zone::iana::IanaParserExtended;
use zoneinfo64::ZoneInfo64;

use super::{Error, range};

/// IANA identifiers that name UTC itself.
const UTC_NAMES: [&str; 11] = [
    "Etc/UTC",
    "Etc/UCT",
    "Etc/Universal",
    "Etc/Zulu",
    "UCT",
    "Universal",
    "Zulu",
    "Etc/GMT",
    "GMT",
    "Etc/Greenwich",
    "Greenwich",
];

/// Time zone transitions from ICU's zoneinfo64 bundle (shipped by ICU4X's `zoneinfo64` crate).
pub(crate) struct Zones {
    info: ZoneInfo64<'static>,
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Zone {
    /// The identifier `resolvedOptions().timeZone` reports.
    pub(crate) id: String,
    pub(crate) tz: TimeZone,
    kind: Kind,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Named(u16),
    Fixed(i32),
}

impl Zones {
    pub(crate) fn new() -> Self {
        let info = ZoneInfo64::try_from_u32s(zoneinfo64::ZONEINFO64_RES_FOR_TESTING).expect("bundled zoneinfo64 data parses");
        Self { info }
    }

    pub(crate) fn resolve(&self, name: &str) -> Result<Zone, Error> {
        let invalid = || range(format!("Invalid time zone specified: {name}"));
        if let Some(seconds) = parse_offset(name) {
            return Ok(Zone { id: format_offset(seconds), tz: TimeZone::UNKNOWN, kind: Kind::Fixed(seconds) });
        }
        if !name.is_ascii() {
            return Err(invalid());
        }
        let parsed = IanaParserExtended::new().parse(name);
        if parsed.time_zone == TimeZone::UNKNOWN {
            return Err(invalid());
        }
        let zone = self.info.get(parsed.normalized).or_else(|| self.info.get(parsed.canonical)).ok_or_else(invalid)?;
        let utc = UTC_NAMES.iter().any(|u| u.eq_ignore_ascii_case(parsed.normalized)) || parsed.normalized == "UTC";
        let id = if utc { "UTC".to_owned() } else { parsed.normalized.to_owned() };
        Ok(Zone { id, tz: parsed.time_zone, kind: Kind::Named(zone.into_raw_parts().0) })
    }

    /// The UTC offset in seconds at an instant.
    pub(crate) fn offset(&self, zone: &Zone, epoch_ms: f64) -> i32 {
        match zone.kind {
            Kind::Fixed(s) => s,
            Kind::Named(idx) => {
                let seconds = (epoch_ms / 1000.0).floor() as i64;
                zoneinfo64::Zone::from_raw_parts((idx, &self.info)).for_timestamp(seconds).offset.seconds()
            }
        }
    }
}

/// `±HH`, `±HHMM` or `±HH:MM`.
pub(crate) fn parse_offset(s: &str) -> Option<i32> {
    let b = s.as_bytes();
    let sign = match b.first()? {
        b'+' => 1,
        b'-' => -1,
        _ => return None,
    };
    let digits = |r: &[u8]| -> Option<i32> {
        if r.len() == 2 && r.iter().all(u8::is_ascii_digit) {
            Some(i32::from(r[0] - b'0') * 10 + i32::from(r[1] - b'0'))
        } else {
            None
        }
    };
    let (h, m) = match b.len() {
        3 => (digits(&b[1..3])?, 0),
        5 => (digits(&b[1..3])?, digits(&b[3..5])?),
        6 if b[3] == b':' => (digits(&b[1..3])?, digits(&b[4..6])?),
        _ => return None,
    };
    (h <= 23 && m <= 59).then_some(sign * (h * 3600 + m * 60))
}

pub(crate) fn format_offset(seconds: i32) -> String {
    let sign = if seconds < 0 { '-' } else { '+' };
    let a = seconds.unsigned_abs();
    format!("{sign}{:02}:{:02}", a / 3600, a / 60 % 60)
}

/// The host's zone: `TZ`, then the `/etc/localtime` link, then `/etc/timezone`.
pub(crate) fn system() -> Option<String> {
    let from_path = |p: &str| p.split_once("zoneinfo/").map(|(_, z)| z.to_owned());
    if let Ok(tz) = std::env::var("TZ") {
        let tz = tz.trim_start_matches(':');
        if !tz.is_empty() {
            return Some(from_path(tz).unwrap_or_else(|| tz.to_owned()));
        }
    }
    if let Ok(link) = std::fs::read_link("/etc/localtime")
        && let Some(zone) = link.to_str().and_then(from_path)
    {
        return Some(zone);
    }
    std::fs::read_to_string("/etc/timezone").ok().map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
}

#[cfg(test)]
#[path = "zone_tests.rs"]
mod tests;
