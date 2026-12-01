// Intl cases evaluated by both Node and the embedded engine; `intl_node.rs` compares the results.
// Plain script: defines `globalThis.intlCases()` returning `[[name, value], ...]`.
globalThis.intlCases = () => {
  const out = []
  const run = (name, f) => {
    let v
    try {
      v = f()
    } catch (e) {
      v = { error: e instanceof Error ? e.name : String(e) }
    }
    out.push([name, v])
  }
  const locales = ["en-US", "fr-FR", "de-DE", "ja-JP", "ar-EG"]
  const at = (s) => Date.parse(s)

  // DateTimeFormat
  const instants = {
    winter: at("2024-01-05T10:05:07.123Z"),
    summer: at("2024-07-15T23:59:59.999Z"),
    leap: at("2024-02-29T00:00:00.000Z"),
    old: at("1969-12-31T23:59:59.000Z"),
    y2k: at("2000-01-01T00:00:00.000Z")
  }
  const transitions = {
    "America/New_York": ["2024-03-10T06:59:59Z", "2024-03-10T07:00:00Z", "2024-11-03T05:59:59Z", "2024-11-03T06:00:00Z"],
    "Europe/Paris": ["2024-03-31T00:59:59Z", "2024-03-31T01:00:00Z", "2024-10-27T00:59:59Z", "2024-10-27T01:00:00Z"],
    "Asia/Kolkata": ["2024-03-10T06:59:59Z", "1942-09-01T12:00:00Z"],
    "UTC": ["2024-03-10T06:59:59Z"],
    "+05:30": ["2024-03-10T06:59:59Z"],
    "-08:00": ["2024-11-03T05:59:59Z"],
    "Australia/Lord_Howe": ["2024-04-06T14:59:59Z", "2024-04-06T15:00:00Z"]
  }
  const dateOptions = {
    default: {},
    dateFull: { dateStyle: "full" },
    dateLong: { dateStyle: "long" },
    dateMedium: { dateStyle: "medium" },
    dateShort: { dateStyle: "short" },
    timeMedium: { timeStyle: "medium" },
    timeShort: { timeStyle: "short" },
    bothMediumShort: { dateStyle: "medium", timeStyle: "short" },
    weekdayLong: { weekday: "long", year: "numeric", month: "long", day: "numeric" },
    ymdShort: { year: "numeric", month: "short", day: "numeric" },
    monthYear: { month: "long", year: "numeric" },
    monthLong: { month: "long" },
    monthShort: { month: "short" },
    weekdayShort: { weekday: "short" },
    weekdayNarrow: { weekday: "narrow" },
    twoDigit: { year: "2-digit", month: "2-digit", day: "2-digit" },
    eraLong: { era: "long", year: "numeric" },
    hm: { hour: "numeric", minute: "2-digit" },
    hms: { hour: "2-digit", minute: "2-digit", second: "2-digit" },
    hm12: { hour: "numeric", minute: "2-digit", hour12: true },
    hm24: { hour: "numeric", minute: "2-digit", hour12: false },
    hmH23: { hour: "numeric", minute: "2-digit", hourCycle: "h23" },
    fraction: { hour: "numeric", minute: "numeric", second: "numeric", fractionalSecondDigits: 3 },
    datetime: { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }
  }
  for (const locale of locales) {
    for (const [key, options] of Object.entries(dateOptions)) {
      for (const [when, t] of Object.entries(instants)) {
        run(`dtf ${locale} ${key} ${when}`, () => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(t))
      }
      run(`dtf parts ${locale} ${key}`, () =>
        new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).formatToParts(instants.winter))
      run(`dtf resolved ${locale} ${key}`, () =>
        new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).resolvedOptions())
    }
  }
  const zoneNames = ["short", "long", "shortOffset", "longOffset", "shortGeneric", "longGeneric"]
  for (const [zone, list] of Object.entries(transitions)) {
    for (const s of list) {
      const t = at(s)
      for (const locale of locales) {
        run(`zone ${zone} ${s} ${locale} datetime`, () =>
          new Intl.DateTimeFormat(locale, { timeZone: zone, ...dateOptions.datetime, second: "numeric" }).format(t))
        for (const name of zoneNames) {
          run(`zone ${zone} ${s} ${locale} ${name}`, () =>
            new Intl.DateTimeFormat(locale, { timeZone: zone, hour: "numeric", minute: "numeric", timeZoneName: name }).format(t))
        }
      }
      run(`zone ${zone} ${s} timeStyle full`, () =>
        new Intl.DateTimeFormat("en-US", { timeZone: zone, dateStyle: "full", timeStyle: "full" }).format(t))
    }
    run(`zone ${zone} resolved`, () => new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone)
  }
  // The options Effect's DateTime uses to compute zone offsets.
  const effectOptions = {
    day: "numeric",
    month: "numeric",
    year: "numeric",
    era: "short",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    timeZoneName: "longOffset",
    fractionalSecondDigits: 3,
    hourCycle: "h23"
  }
  for (const zone of ["America/New_York", "Europe/Paris", "Asia/Kolkata", "UTC"]) {
    for (const s of [...transitions[zone], "0001-06-01T00:00:00Z", "-000100-01-01T00:00:00Z"]) {
      run(`effect ${zone} ${s}`, () =>
        new Intl.DateTimeFormat("en-US", { ...effectOptions, timeZone: zone }).formatToParts(at(s)))
    }
  }
  run("dtf range same day", () =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "medium" }).formatRange(instants.winter, instants.winter + 3600e3))
  run("dtf range days", () =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }).formatRange(
      instants.winter,
      instants.winter + 2 * 86400e3
    ))
  run("dtf range parts", () =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).formatRangeToParts(
      instants.winter,
      instants.summer
    ))
  run("dtf invalid zone", () => new Intl.DateTimeFormat("en-US", { timeZone: "Mars/Olympus" }))
  run("dtf invalid date", () => new Intl.DateTimeFormat("en-US").format(NaN))
  run("dtf style and component", () => new Intl.DateTimeFormat("en-US", { dateStyle: "short", hour: "numeric" }))
  run("dtf bad option", () => new Intl.DateTimeFormat("en-US", { month: "wide" }))
  run("toLocaleString", () => new Date(instants.winter).toLocaleString("en-US", { timeZone: "America/New_York" }))
  run("toLocaleDateString", () => new Date(instants.winter).toLocaleDateString("de-DE", { timeZone: "Europe/Paris" }))
  run("toLocaleTimeString", () => new Date(instants.winter).toLocaleTimeString("ja-JP", { timeZone: "Asia/Kolkata" }))
  run("toLocaleDateString long", () =>
    new Date(instants.winter).toLocaleDateString("fr-FR", { timeZone: "UTC", month: "long", day: "numeric" }))

  // NumberFormat
  const values = [0, -0, 1, -1, 1234.5678, -1234.5678, 0.000123, 123456789.987, 999999, 1e21, 0.5, 2.5, NaN, -Infinity]
  const numberOptions = {
    default: {},
    maxFd0: { maximumFractionDigits: 0 },
    minFd2: { minimumFractionDigits: 2 },
    maxSd3: { maximumSignificantDigits: 3 },
    minSd5: { minimumSignificantDigits: 5 },
    minInt3: { minimumIntegerDigits: 3 },
    noGrouping: { useGrouping: false },
    min2: { useGrouping: "min2" },
    always: { signDisplay: "always" },
    exceptZero: { signDisplay: "exceptZero" },
    never: { signDisplay: "never" },
    negative: { signDisplay: "negative" },
    percent: { style: "percent" },
    percent2: { style: "percent", maximumFractionDigits: 2, signDisplay: "always" },
    usd: { style: "currency", currency: "USD" },
    eur: { style: "currency", currency: "EUR" },
    jpy: { style: "currency", currency: "JPY" },
    usdCode: { style: "currency", currency: "USD", currencyDisplay: "code" },
    usdNarrow: { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" },
    eurName: { style: "currency", currency: "EUR", currencyDisplay: "name" },
    accounting: { style: "currency", currency: "USD", currencySign: "accounting" },
    compact: { notation: "compact" },
    compactLong: { notation: "compact", compactDisplay: "long" },
    floor: { roundingMode: "floor", maximumFractionDigits: 1 },
    halfEven: { roundingMode: "halfEven", maximumFractionDigits: 0 },
    increment: { roundingIncrement: 5, maximumFractionDigits: 2, minimumFractionDigits: 2 },
    less: { roundingPriority: "lessPrecision", maximumSignificantDigits: 2, maximumFractionDigits: 2 },
    more: { roundingPriority: "morePrecision", maximumSignificantDigits: 2, maximumFractionDigits: 2 },
    strip: { trailingZeroDisplay: "stripIfInteger", minimumFractionDigits: 2 }
  }
  for (const locale of locales) {
    for (const [key, options] of Object.entries(numberOptions)) {
      const nf = () => new Intl.NumberFormat(locale, options)
      run(`nf ${locale} ${key}`, () => values.map((v) => nf().format(v)))
      run(`nf parts ${locale} ${key}`, () => [-1234.5678, 0.5].map((v) => nf().formatToParts(v)))
      run(`nf resolved ${locale} ${key}`, () => nf().resolvedOptions())
    }
    run(`nf ${locale} string`, () => new Intl.NumberFormat(locale).format("1234567890123456789.987654321"))
    run(`nf ${locale} bigint`, () => new Intl.NumberFormat(locale).format(12345678901234567890n))
    run(`toLocaleString ${locale}`, () => (1234.5).toLocaleString(locale, { style: "currency", currency: "EUR" }))
  }
  run("nf unit", () => new Intl.NumberFormat("en-US", { style: "unit", unit: "meter" }).format(1))
  const unitNames = ["meter", "kilometer", "foot", "mile", "kilogram", "pound", "liter", "gallon", "hectare", "hour", "week", "year", "percent"]
  for (const locale of locales) {
    for (const unitDisplay of ["short", "narrow", "long"]) {
      // ICU4X has percent symbols but no percent names.
      const shown = unitDisplay === "long" ? unitNames.filter((unit) => unit !== "percent") : unitNames
      run(`nf unit ${locale} ${unitDisplay}`, () =>
        shown.map((unit) => {
          const nf = new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay })
          return [1, 2, -1234.5].map((v) => nf.format(v))
        }))
    }
    run(`nf unit parts ${locale}`, () => new Intl.NumberFormat(locale, { style: "unit", unit: "kilogram", unitDisplay: "long" }).formatToParts(-1234.5))
    run(`nf unit resolved ${locale}`, () => new Intl.NumberFormat(locale, { style: "unit", unit: "liter" }).resolvedOptions())
  }
  run("nf unit unsupported", () => new Intl.NumberFormat("en-US", { style: "unit", unit: "celsius" }).format(1))
  run("nf unit compound", () => new Intl.NumberFormat("en-US", { style: "unit", unit: "kilometer-per-hour" }).format(1))
  run("nf unit percent long", () => new Intl.NumberFormat("en-US", { style: "unit", unit: "percent", unitDisplay: "long" }).format(1))
  run("nf unit invalid", () => new Intl.NumberFormat("en-US", { style: "unit", unit: "parsec" }))
  run("nf unit missing", () => new Intl.NumberFormat("en-US", { style: "unit" }))
  run("nf missing currency", () => new Intl.NumberFormat("en-US", { style: "currency" }))
  run("nf bad currency", () => new Intl.NumberFormat("en-US", { style: "currency", currency: "US" }))
  run("nf numbering", () => new Intl.NumberFormat("en-US-u-nu-arab").format(123.5))
  run("nf numbering option", () => new Intl.NumberFormat("ar-EG", { numberingSystem: "latn" }).resolvedOptions())

  // PluralRules
  const plurals = [0, 1, 2, 3, 4, 5, 6, 11, 21, 22, 23, 100, 101, 1.5, 0.1]
  for (const locale of [...locales, "ru-RU", "pl-PL", "cy"]) {
    for (const type of ["cardinal", "ordinal"]) {
      const pr = new Intl.PluralRules(locale, { type })
      run(`pr ${locale} ${type}`, () => plurals.map((v) => pr.select(v)))
      run(`pr resolved ${locale} ${type}`, () => pr.resolvedOptions())
    }
    const fixed = new Intl.PluralRules(locale, { minimumFractionDigits: 2 })
    run(`pr ${locale} fixed`, () => plurals.map((v) => fixed.select(v)))
  }

  // Collator
  const words = ["résumé", "Resume", "resume", "file10", "file2", "File1", "Äpfel", "apple", "zebra", "Zürich", "zoo", "ångström", "co-op", "coop", "a", "A", "á"]
  const collatorOptions = {
    default: {},
    base: { sensitivity: "base" },
    accent: { sensitivity: "accent" },
    case: { sensitivity: "case" },
    numeric: { numeric: true },
    upper: { caseFirst: "upper" },
    punct: { ignorePunctuation: true }
  }
  for (const locale of [...locales, "sv-SE"]) {
    for (const [key, options] of Object.entries(collatorOptions)) {
      const c = new Intl.Collator(locale, options)
      run(`col ${locale} ${key}`, () => [...words].sort(c.compare))
      run(`col pairs ${locale} ${key}`, () => [["a", "A"], ["a", "á"], ["a", "b"], ["co-op", "coop"]].map(([x, y]) => c.compare(x, y)))
      run(`col resolved ${locale} ${key}`, () => c.resolvedOptions())
    }
  }
  run("localeCompare", () => ["b", "a", "C"].sort((x, y) => x.localeCompare(y)))
  run("localeCompare numeric", () => "item10".localeCompare("item9", undefined, { numeric: true }))

  // RelativeTimeFormat
  const relative = [-1, 0, 1, 2, -3.5, 1000]
  const units = ["second", "minutes", "hour", "day", "week", "month", "quarter", "year"]
  for (const locale of locales) {
    for (const options of [{}, { numeric: "auto" }, { style: "short" }, { style: "narrow", numeric: "auto" }]) {
      const rtf = new Intl.RelativeTimeFormat(locale, options)
      run(`rtf ${locale} ${JSON.stringify(options)}`, () => units.map((u) => relative.map((v) => rtf.format(v, u))))
    }
    run(`rtf parts ${locale}`, () => new Intl.RelativeTimeFormat(locale).formatToParts(-1234.5, "day"))
    run(`rtf resolved ${locale}`, () => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).resolvedOptions())
  }
  run("rtf bad unit", () => new Intl.RelativeTimeFormat("en").format(1, "fortnight"))

  // ListFormat
  for (const locale of locales) {
    for (const type of ["conjunction", "disjunction", "unit"]) {
      for (const style of ["long", "short", "narrow"]) {
        const lf = new Intl.ListFormat(locale, { type, style })
        run(`lf ${locale} ${type} ${style}`, () => [["A"], ["A", "B"], ["A", "B", "C"]].map((l) => lf.format(l)))
      }
    }
    run(`lf parts ${locale}`, () => new Intl.ListFormat(locale).formatToParts(["x", "y", "z"]))
  }

  // Locale and helpers
  run("getCanonicalLocales", () => Intl.getCanonicalLocales(["EN-us", "zh-hant-tw", "en-US", "iw", "de-u-co-phonebk-ca-gregory"]))
  run("getCanonicalLocales invalid", () => Intl.getCanonicalLocales("en_US"))
  run("locale fields", () => {
    const l = new Intl.Locale("en-Latn-US-u-ca-gregory-hc-h12-nu-latn-kn")
    return [l.toString(), l.baseName, l.language, l.script, l.region, l.calendar, l.hourCycle, l.numberingSystem, l.numeric]
  })
  run("locale options", () => new Intl.Locale("en", { region: "GB", hourCycle: "h23", calendar: "gregory" }).toString())
  run("locale maximize", () => ["en", "zh-TW", "ar", "und-JP"].map((t) => new Intl.Locale(t).maximize().toString()))
  run("locale minimize", () => ["en-Latn-US", "zh-Hant-TW", "de-Latn-DE", "ja-Jpan-JP"].map((t) => new Intl.Locale(t).minimize().toString()))
  run("locale weekInfo", () => ["en-US", "fr-FR", "de-DE", "ar-EG", "en-GB"].map((t) => new Intl.Locale(t).getWeekInfo()))
  run("supportedLocalesOf", () => Intl.DateTimeFormat.supportedLocalesOf(["fr-FR", "xx-XX", "de-u-co-phonebk"]))
  run("resolved locale extension", () => new Intl.NumberFormat("en-US-u-nu-thai-ca-japanese").resolvedOptions().locale)
  run("resolved locale fallback", () => new Intl.NumberFormat(["xx", "de-AT"]).resolvedOptions().locale)
  run("toStringTag", () => [Object.prototype.toString.call(Intl), Object.prototype.toString.call(new Intl.Collator())])

  // What the date kit (Calendar, DateField, TimeField) reads.
  const gregory = (locale, options) => new Intl.DateTimeFormat(locale, { ...options, calendar: "gregory", timeZone: "UTC" })
  const day = at("2026-11-26T00:00:00Z")
  for (const locale of [...locales, "en-GB"]) {
    run(`kit date parts ${locale}`, () => gregory(locale, { year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(day))
    run(`kit hour cycle ${locale}`, () => gregory(locale, { hour: "numeric" }).resolvedOptions().hourCycle)
    run(`kit h12 parts ${locale}`, () =>
      [1, 13].map((h) => gregory(locale, { hour: "numeric", minute: "2-digit", hourCycle: "h12" }).formatToParts(Date.UTC(1970, 0, 1, h))))
    run(`kit year ${locale}`, () => new Intl.NumberFormat(locale, { minimumIntegerDigits: 4, useGrouping: false }).format(7))
  }
  run("kit week start", () =>
    ["en-US-u-fw-mon", "fr-FR-u-fw-sun"].map((t) => new Intl.Locale(Intl.DateTimeFormat.supportedLocalesOf(t)[0]).getWeekInfo().firstDay))

  // What NumberField reads to show, read and type a format: the parts of the numbers it samples
  // for separators and labels, the locale's digits and its decimal separator.
  const kitNumbers = [1111111.1, 11111.1, 0, 1, 2, 3, 5, 6, 7, 11, 21, 100, 0.02, 1.01, 1.5, 1.49, 1e6, -1234.5]
  const kitFormats = {
    plain: {},
    eur: { style: "currency", currency: "EUR" },
    usdAccounting: { style: "currency", currency: "USD", currencySign: "accounting" },
    percent: { style: "percent", maximumFractionDigits: 1 },
    always: { signDisplay: "always", minimumFractionDigits: 2 },
    noGrouping: { useGrouping: false, maximumFractionDigits: 2 },
    kilogram: { style: "unit", unit: "kilogram" },
    literLong: { style: "unit", unit: "liter", unitDisplay: "long" },
    meterNarrow: { style: "unit", unit: "meter", unitDisplay: "narrow" },
    hourLong: { style: "unit", unit: "hour", unitDisplay: "long" },
    percentUnit: { style: "unit", unit: "percent" }
  }
  for (const locale of [...locales, "fa-IR", "de-CH", "hi-IN"]) {
    for (const [key, options] of Object.entries(kitFormats)) {
      const nf = new Intl.NumberFormat(locale, options)
      run(`kit nf parts ${locale} ${key}`, () => kitNumbers.map((v) => nf.formatToParts(v)))
      run(`kit nf resolved ${locale} ${key}`, () => nf.resolvedOptions())
    }
    run(`kit nf digits ${locale}`, () => new Intl.NumberFormat(locale, { useGrouping: false }).format(9876543210))
    run(`kit nf decimal ${locale}`, () => new Intl.NumberFormat(locale, { useGrouping: false }).formatToParts(0.1))
  }
  run("kit nf rounded", () =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR", useGrouping: false, signDisplay: "auto" }).format(12.345))

  // What the pickers' filters compare: search collation at base strength without punctuation.
  const searchPairs = [
    ["Crème", "creme"], ["É", "e"], ["ö", "o"], ["å", "a"], ["ä", "a"], ["ß", "ss"], ["ñ", "n"], ["ø", "o"],
    ["æ", "ae"], ["ł", "l"], ["ı", "i"], ["İ", "i"], ["ch", "c"], ["-", ""], [".", ""], [" ", ""], ["co-op", "coop"],
    ["é", "é"], ["か", "カ"], ["ｶ", "カ"], ["Ａ", "a"], ["ü", "u"], ["ü", "y"], ["œ", "oe"], ["Ö", "ö"]
  ]
  const searchOptions = {
    base: { usage: "search", sensitivity: "base", ignorePunctuation: true },
    accent: { usage: "search", sensitivity: "accent", ignorePunctuation: true }
  }
  for (const locale of [...locales, "sv-SE", "da-DK", "es-ES", "tr-TR", "fi-FI"]) {
    for (const [key, options] of Object.entries(searchOptions)) {
      const c = new Intl.Collator(locale, options)
      run(`kit col ${locale} ${key}`, () => searchPairs.map(([x, y]) => c.compare(x, y) === 0))
      run(`kit col resolved ${locale} ${key}`, () => c.resolvedOptions())
    }
  }
  return out
}
