//! Compares the engine's `Intl` with Node's on the cases in `tests/intl/cases.js`.
//!
//! Node 26 ships ICU 78 (CLDR 48); the engine uses ICU4X 2.4 compiled data and the zoneinfo64
//! bundle of the `zoneinfo64` crate. Every case must match exactly unless listed in `KNOWN`.
#![cfg(feature = "intl")]

use std::process::Command;
use std::time::Duration;

use rune_effect_js::{ClockMode, Engine, EngineOptions};

const CASES: &str = include_str!("intl/cases.js");

/// Cases where ICU4X and ICU4C legitimately differ: a regex over case names, how to compare
/// instead, and why. Modes: `types` compares `formatToParts` types (strings and plain objects
/// by shape), `loose` only checks that both sides produced the same kind of value, `error`
/// requires the engine to throw for an option it documents as unsupported.
const KNOWN: &[(&str, &str, &str)] = &[
    (
        r"^(dtf|dtf parts|dtf resolved) (de-DE|ja-JP) (default|datetime)|^zone .* (de-DE|ja-JP) datetime$|^toLocaleDateString$",
        "types",
        "numeric dates: ICU4C pads from CLDR availableFormats (d.M.y, y/M/d), ICU4X from its own skeleton data (dd.MM.y, y/MM/dd)",
    ),
    (
        r"^zone .* (fr-FR|ar-EG) (short|long|shortOffset|longOffset)$",
        "types",
        "localized offsets: ICU4X signs them with the locale's number symbols (hyphen, ALM), ICU4C with CLDR hourFormat (U+2212, plain)",
    ),
    (
        r"^zone .* (shortGeneric|longGeneric)$",
        "types",
        "generic names: ICU4C appends the country for secondary zones of a metazone and names UTC by offset; ICU4X does neither and falls back to offsets for historical offsets",
    ),
    (
        r"^zone Asia/Kolkata resolved$",
        "types",
        "time zone ids: ICU4X keeps the IANA primary id, Node resolves to CLDR's Asia/Calcutta",
    ),
    (r"^nf (parts |resolved )?\S+ eurName$", "error", "currencyDisplay name is not supported (its plural name data costs 1.6 MiB)"),
    (r"^nf (parts )?ar-EG ", "types", "NaN: ICU4X has no localized NaN symbol, the engine prints NaN"),
    (
        r"^nf (parts )?(en-US|ja-JP) usdCode$|^nf (parts )?fr-FR jpy$",
        "loose",
        "currency data: the JPY symbol in fr (JP¥) and spacing next to NaN come from ICU4X's currency data",
    ),
    (r"^nf numbering$", "loose", "-u-nu-arab on en: ICU4X keeps en symbols with arab digits, ICU4C switches to arab symbols"),
    (
        r"^nf unit (unsupported|compound|percent long)$",
        "error",
        "units: ICU4X has names for length, mass, volume, area and duration only, no compound patterns and no percent names",
    ),
    (r"^kit nf parts fa-IR usdAccounting$", "loose", "currency data: ICU4X's fa accounting pattern writes the symbol after the number"),
    (r"^kit nf parts de-CH eur$", "types", "currency data: ICU4C writes EUR by its code in de-CH, ICU4X with the symbol of de"),
    (
        r"^kit col de-DE base$",
        "types",
        "search collation: ICU4X's compiled data has no search tailorings, so German search matches ä, ö and ü with a, o and u",
    ),
];

// The documented differences were checked against Node 26's ICU 78 (CLDR 48); other Node
// versions format some cases differently, so the comparison runs only there.
const NODE_MAJOR: &str = "26";
const ICU_MAJOR: &str = "78";

fn node() -> Option<String> {
    let versions = Command::new("node").arg("-p").arg("process.versions.node + ' ' + process.versions.icu").output().ok()?;
    let versions = String::from_utf8_lossy(&versions.stdout).trim().to_owned();
    let mut parts = versions.split_whitespace();
    let node = parts.next().unwrap_or("");
    let icu = parts.next().unwrap_or("");
    if node.split('.').next() != Some(NODE_MAJOR) {
        eprintln!("skipping: node is {node}, the expectations are for Node {NODE_MAJOR}");
        return None;
    }
    if icu.split('.').next() != Some(ICU_MAJOR) {
        eprintln!("skipping: node has ICU {icu}, the expectations are for ICU {ICU_MAJOR}");
        return None;
    }
    let script = format!("{CASES}\nprocess.stdout.write(JSON.stringify(intlCases()))");
    match Command::new("node").env("TZ", "UTC").arg("-e").arg(script).output() {
        Ok(out) if out.status.success() => Some(String::from_utf8(out.stdout).expect("utf-8")),
        Ok(out) => panic!("node failed: {}", String::from_utf8_lossy(&out.stderr)),
        Err(e) => {
            eprintln!("skipping: node not found ({e})");
            None
        }
    }
}

const COMPARE: &str = r#"
globalThis.__report = (() => {
  const expected = new Map(JSON.parse(globalThis.__expected))
  const known = JSON.parse(globalThis.__known).map(([re, mode]) => [new RegExp(re), mode])
  const types = (v) => {
    if (Array.isArray(v)) return v.map(types)
    if (v && typeof v === "object") return "type" in v ? v.type : Object.keys(v).sort().join(",")
    return typeof v
  }
  const kind = (v) => (Array.isArray(v) ? `array:${v.length}` : v && typeof v === "object" && "error" in v ? "error" : typeof v)
  const rows = []
  let checked = 0
  let documented = 0
  for (const [name, got] of intlCases()) {
    checked++
    const want = expected.get(name)
    const a = JSON.stringify(got)
    const b = JSON.stringify(want)
    if (a === b) continue
    const rule = known.find(([re]) => re.test(name))
    if (rule) {
      const [, mode] = rule
      documented++
      if (mode === "error" && got && got.error) continue
      if (mode === "types" && JSON.stringify(types(got)) === JSON.stringify(types(want))) continue
      if (mode === "loose" && kind(got) === kind(want)) continue
    }
    rows.push(JSON.stringify({ name, want: b, got: a, known: rule !== undefined }))
  }
  return `${checked} ${documented}\n${rows.join("\n")}`
})()
"#;

#[test]
fn intl_matches_node() {
    let Some(expected) = node() else { return };
    let engine = Engine::new(EngineOptions {
        clock: ClockMode::Manual,
        time_zone: Some("UTC".into()),
        module_budget: Duration::from_secs(120),
        ..Default::default()
    })
    .unwrap();
    let known: Vec<String> = KNOWN.iter().map(|(re, mode, _)| format!("[{re:?},{mode:?}]")).collect();
    engine
        .enter(|ctx| {
            ctx.globals().set("__expected", expected)?;
            ctx.globals().set("__known", format!("[{}]", known.join(",")))
        })
        .unwrap();
    engine.eval_script(CASES).unwrap();
    engine.eval_script(COMPARE).unwrap_or_else(|e| panic!("comparison failed: {e}"));
    let report: String = engine.enter(|ctx| ctx.eval("__report")).unwrap();
    let mut lines = report.lines();
    let counts: Vec<usize> = lines.next().unwrap_or("").split(' ').filter_map(|n| n.parse().ok()).collect();
    let (checked, documented) = (counts.first().copied().unwrap_or(0), counts.get(1).copied().unwrap_or(0));
    let rows: Vec<&str> = lines.filter(|r| !r.is_empty()).collect();
    for row in &rows {
        eprintln!("{row}\n");
    }
    eprintln!("{checked} cases, {documented} compared by a documented difference, {} unexpected", rows.len());
    assert!(checked > 1000, "only {checked} cases ran");
    assert!(rows.is_empty(), "{} cases differ from Node", rows.len());
}
