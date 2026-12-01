// ECMA-402 `Intl` over the ICU4X natives in `__rq.intl`: option reading and validation
// follow the spec, formatting happens natively on cached formatter handles.
(function (n) {
  "use strict"
  const g = globalThis
  const slots = new WeakMap()
  const hide = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: false })

  const slot = (o, kind, what) => {
    const r = typeof o === "object" && o !== null ? slots.get(o) : undefined
    if (r === undefined || r.kind !== kind) {
      throw new TypeError(`Method ${what} called on incompatible receiver ${String(o)}`)
    }
    return r
  }

  const toObject = (o) => {
    if (o == null) throw new TypeError("Cannot convert undefined or null to object")
    return Object(o)
  }
  const coerceOptions = (o) => (o === undefined ? Object.create(null) : toObject(o))
  const getOption = (options, prop, type, values, fallback) => {
    let v = options[prop]
    if (v === undefined) return fallback
    if (type === "boolean") v = Boolean(v)
    else v = `${v}`
    if (values !== undefined && !values.includes(v)) {
      throw new RangeError(`Value ${v} out of range for Intl options property ${prop}`)
    }
    return v
  }
  const defaultNumberOption = (value, min, max, fallback, prop) => {
    if (value === undefined) return fallback
    const v = Number(value)
    if (Number.isNaN(v) || v < min || v > max) throw new RangeError(`${prop} value is out of range.`)
    return Math.floor(v)
  }
  const getNumberOption = (options, prop, min, max, fallback) =>
    defaultNumberOption(options[prop], min, max, fallback, prop)
  const isWellFormedType = (s) => /^[A-Za-z0-9]{3,8}(-[A-Za-z0-9]{3,8})*$/.test(s)

  const canonicalizeLocaleList = (locales) => {
    if (locales === undefined) return []
    const tagOf = (v) => {
      if (typeof v !== "string" && (typeof v !== "object" || v === null)) {
        throw new TypeError("Language ID should be string or object.")
      }
      const r = slots.get(v)
      return r !== undefined && r.kind === "Locale" ? r.tag : String(v)
    }
    if (typeof locales === "string" || slots.get(locales)?.kind === "Locale") return n.canonicalize([tagOf(locales)])
    const o = toObject(locales)
    const len = Math.min(Math.max(Math.floor(Number(o.length)) || 0, 0), 2 ** 32)
    const list = []
    for (let k = 0; k < len; k++) if (k in o) list.push(tagOf(o[k]))
    return n.canonicalize(list)
  }

  const numberingSystems = new Set(n.supportedValues("numberingSystem"))
  const keyValid = {
    ca: (v) => v === "gregory" || v === "iso8601",
    co: (v) => /^[a-z0-9]{3,8}$/.test(v) && v !== "standard" && v !== "search",
    hc: (v) => v === "h11" || v === "h12" || v === "h23" || v === "h24",
    kf: (v) => v === "upper" || v === "lower" || v === "false",
    kn: (v) => v === "true" || v === "false",
    nu: (v) => numberingSystems.has(v)
  }

  // ICU keeps plural rules per language, and collation per language plus a few regional tailorings.
  const languageOnly = (base) => base.split("-")[0]
  const COLLATION_REGIONS = new Set(["en-US", "de-AT", "fr-CA", "zh-TW", "zh-HK", "zh-MO", "zh-SG", "sr-Latn-RS"])
  const collationBase = (base) => {
    if (COLLATION_REGIONS.has(base)) return base
    const [lang, second] = base.split("-")
    return second !== undefined && second.length === 4 ? `${lang}-${second}` : lang
  }

  // ResolveLocale: `wanted` maps keys to option values (`null` drops the keyword).
  const resolveLocale = (requested, keys, wanted, trim) => {
    const r = n.resolve(requested, keys)
    if (trim !== undefined) r.locale = trim(r.locale)
    const values = {}
    const kept = []
    for (const key of keys) {
      let value = r.ext[key]
      let keep = value !== undefined && keyValid[key](value)
      if (!keep) value = undefined
      const o = wanted[key]
      if (o === null) {
        keep = false
        value = null
      } else if (o !== undefined && keyValid[key](o) && o !== value) {
        keep = false
        value = o
      }
      if (keep) kept.push(key)
      values[key] = value
    }
    const ext = kept.sort().map((k) => (values[k] === "true" ? k : `${k}-${values[k]}`)).join("-")
    return { locale: ext ? `${r.locale}-u-${ext}` : r.locale, base: r.locale, values }
  }

  const supportedLocales = (locales, options) => {
    const requested = canonicalizeLocaleList(locales)
    if (options !== undefined) getOption(toObject(options), "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    return requested.filter((tag) => n.isSupported(tag))
  }

  const define = (name, ctor, proto) => {
    Object.defineProperty(ctor, "prototype", { writable: false, enumerable: false, configurable: false })
    for (const k of Object.getOwnPropertyNames(proto)) {
      const d = Object.getOwnPropertyDescriptor(proto, k)
      if (d.get) Object.defineProperty(ctor.prototype, k, { get: d.get, enumerable: false, configurable: true })
      else hide(ctor.prototype, k, d.value)
    }
    hide(ctor, "supportedLocalesOf", function supportedLocalesOf(locales) {
      return supportedLocales(locales, arguments[1])
    })
    Object.defineProperty(ctor.prototype, Symbol.toStringTag, { value: `Intl.${name}`, configurable: true })
    hide(Intl, name, ctor)
  }

  const Intl = {}
  Object.defineProperty(Intl, Symbol.toStringTag, { value: "Intl", configurable: true })
  hide(Intl, "getCanonicalLocales", function getCanonicalLocales(locales) {
    return canonicalizeLocaleList(locales)
  })
  hide(Intl, "supportedValuesOf", function supportedValuesOf(key) {
    return n.supportedValues(`${key}`)
  })

  // SetNumberFormatDigitOptions
  const ROUNDING_INCREMENTS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000]
  const ROUNDING_MODES = ["ceil", "floor", "expand", "trunc", "halfCeil", "halfFloor", "halfExpand", "halfTrunc", "halfEven"]
  const digitOptions = (options, mnfdDefault, mxfdDefault, notation) => {
    const mnid = getNumberOption(options, "minimumIntegerDigits", 1, 21, 1)
    let mnfd = options.minimumFractionDigits
    let mxfd = options.maximumFractionDigits
    let mnsd = options.minimumSignificantDigits
    let mxsd = options.maximumSignificantDigits
    const d = { minimumIntegerDigits: mnid }
    const increment = getNumberOption(options, "roundingIncrement", 1, 5000, 1)
    if (!ROUNDING_INCREMENTS.includes(increment)) throw new RangeError("roundingIncrement value is out of range.")
    const roundingMode = getOption(options, "roundingMode", "string", ROUNDING_MODES, "halfExpand")
    const priority = getOption(options, "roundingPriority", "string", ["auto", "morePrecision", "lessPrecision"], "auto")
    const trailingZeroDisplay = getOption(options, "trailingZeroDisplay", "string", ["auto", "stripIfInteger"], "auto")
    if (increment !== 1) mxfdDefault = mnfdDefault
    d.roundingIncrement = increment
    d.roundingMode = roundingMode
    d.trailingZeroDisplay = trailingZeroDisplay
    const hasSd = mnsd !== undefined || mxsd !== undefined
    const hasFd = mnfd !== undefined || mxfd !== undefined
    let needSd = true
    let needFd = true
    if (priority === "auto") {
      needSd = hasSd
      if (needSd || (!hasFd && notation === "compact")) needFd = false
    }
    if (needSd) {
      if (hasSd) {
        mnsd = defaultNumberOption(mnsd, 1, 21, 1, "minimumSignificantDigits")
        mxsd = defaultNumberOption(mxsd, mnsd, 21, 21, "maximumSignificantDigits")
        d.minimumSignificantDigits = mnsd
        d.maximumSignificantDigits = mxsd
      } else {
        d.minimumSignificantDigits = 1
        d.maximumSignificantDigits = 21
      }
    }
    if (needFd) {
      if (hasFd) {
        mnfd = defaultNumberOption(mnfd, 0, 100, undefined, "minimumFractionDigits")
        mxfd = defaultNumberOption(mxfd, 0, 100, undefined, "maximumFractionDigits")
        if (mnfd === undefined) mnfd = Math.min(mnfdDefault, mxfd)
        else if (mxfd === undefined) mxfd = Math.max(mxfdDefault, mnfd)
        else if (mnfd > mxfd) throw new RangeError("maximumFractionDigits value is out of range.")
        d.minimumFractionDigits = mnfd
        d.maximumFractionDigits = mxfd
      } else {
        d.minimumFractionDigits = mnfdDefault
        d.maximumFractionDigits = mxfdDefault
      }
    }
    if (!needSd && !needFd) {
      d.minimumFractionDigits = 0
      d.maximumFractionDigits = 0
      d.minimumSignificantDigits = 1
      d.maximumSignificantDigits = 2
      d.roundingType = "morePrecision"
      d.roundingPriority = "morePrecision"
    } else if (priority === "auto") {
      d.roundingType = hasSd ? "significantDigits" : "fractionDigits"
      d.roundingPriority = "auto"
    } else {
      d.roundingType = priority
      d.roundingPriority = priority
    }
    if (increment !== 1) {
      if (d.roundingType !== "fractionDigits") throw new TypeError("roundingIncrement requires fraction digit rounding")
      if (d.maximumFractionDigits !== d.minimumFractionDigits) {
        throw new RangeError("maximumFractionDigits must equal minimumFractionDigits with roundingIncrement")
      }
    }
    return d
  }
  const digitResolved = (o, d) => {
    o.minimumIntegerDigits = d.minimumIntegerDigits
    if (d.minimumFractionDigits !== undefined && d.roundingType !== "significantDigits") {
      o.minimumFractionDigits = d.minimumFractionDigits
      o.maximumFractionDigits = d.maximumFractionDigits
    }
    if (d.minimumSignificantDigits !== undefined && d.roundingType !== "fractionDigits") {
      o.minimumSignificantDigits = d.minimumSignificantDigits
      o.maximumSignificantDigits = d.maximumSignificantDigits
    }
  }
  const digitTail = (o, d) => {
    o.roundingIncrement = d.roundingIncrement
    o.roundingMode = d.roundingMode
    o.roundingPriority = d.roundingPriority
    o.trailingZeroDisplay = d.trailingZeroDisplay
  }

  // ToIntlMathematicalValue: numbers stay numbers, exact decimals cross as strings.
  const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i
  const mathValue = (v) => {
    if (typeof v === "object" && v !== null) {
      v = v[Symbol.toPrimitive] ? v[Symbol.toPrimitive]("number") : v.valueOf()
      if (typeof v === "object" && v !== null) v = `${v}`
    }
    if (typeof v === "bigint") return `${v}`
    if (typeof v === "string") {
      const s = v.trim()
      if (DECIMAL.test(s)) {
        let t = s.replace(/^\+/, "")
        t = t.replace(/^(-?)\./, "$10.").replace(/\.(?=e|$)/i, "")
        return t
      }
      return Number(s)
    }
    return Number(v)
  }

  const keyOf = (locale, options) => JSON.stringify([locale, options])

  // IsWellFormedUnitIdentifier: a sanctioned simple unit, or two joined by "-per-".
  const SIMPLE_UNITS = new Set([
    "acre", "bit", "byte", "celsius", "centimeter", "day", "degree", "fahrenheit", "fluid-ounce", "foot", "gallon",
    "gigabit", "gigabyte", "gram", "hectare", "hour", "inch", "kilobit", "kilobyte", "kilogram", "kilometer", "liter",
    "megabit", "megabyte", "meter", "microsecond", "mile", "mile-scandinavian", "milliliter", "millimeter",
    "millisecond", "minute", "month", "nanosecond", "ounce", "percent", "petabyte", "pound", "second", "stone",
    "terabit", "terabyte", "week", "yard", "year"
  ])
  const isWellFormedUnit = (unit) => {
    if (SIMPLE_UNITS.has(unit)) return true
    const parts = unit.split("-per-")
    return parts.length === 2 && SIMPLE_UNITS.has(parts[0]) && SIMPLE_UNITS.has(parts[1])
  }

  // NumberFormat
  function NumberFormat() {
    if (!new.target) return new NumberFormat(...arguments)
    const [locales, opts] = arguments
    const requested = canonicalizeLocaleList(locales)
    const options = coerceOptions(opts)
    getOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    const nu = getOption(options, "numberingSystem", "string", undefined, undefined)
    if (nu !== undefined && !isWellFormedType(nu)) throw new RangeError(`Invalid numberingSystem : ${nu}`)
    const r = resolveLocale(requested, ["nu"], { nu })
    const style = getOption(options, "style", "string", ["decimal", "percent", "currency", "unit"], "decimal")
    let currency = getOption(options, "currency", "string", undefined, undefined)
    if (currency === undefined) {
      if (style === "currency") throw new TypeError("Currency code is required with currency style.")
    } else if (!/^[A-Za-z]{3}$/.test(currency)) throw new RangeError(`Invalid currency code : ${currency}`)
    const currencyDisplay = getOption(options, "currencyDisplay", "string", ["code", "symbol", "narrowSymbol", "name"], "symbol")
    const currencySign = getOption(options, "currencySign", "string", ["standard", "accounting"], "standard")
    const unit = getOption(options, "unit", "string", undefined, undefined)
    if (unit === undefined) {
      if (style === "unit") throw new TypeError("Unit is required with unit style.")
    } else if (!isWellFormedUnit(unit)) throw new RangeError(`Invalid unit argument for Intl.NumberFormat() '${unit}'`)
    const unitDisplay = getOption(options, "unitDisplay", "string", ["short", "narrow", "long"], "short")
    if (currency !== undefined) currency = currency.toUpperCase()
    const cDigits = style === "currency" ? n.currencyDigits(currency) : 0
    const notation = getOption(options, "notation", "string", ["standard", "scientific", "engineering", "compact"], "standard")
    const digits = digitOptions(options, cDigits, style === "currency" ? cDigits : style === "percent" ? 0 : 3, notation)
    const compactDisplay = getOption(options, "compactDisplay", "string", ["short", "long"], "short")
    let useGrouping = options.useGrouping
    const groupingDefault = notation === "compact" ? "min2" : "auto"
    if (useGrouping === undefined) useGrouping = groupingDefault
    else if (useGrouping === true) useGrouping = "always"
    else if (!useGrouping) useGrouping = false
    else {
      useGrouping = `${useGrouping}`
      if (!["min2", "auto", "always", "true", "false"].includes(useGrouping)) {
        throw new RangeError(`Value ${useGrouping} out of range for Intl options property useGrouping`)
      }
      if (useGrouping === "true" || useGrouping === "false") useGrouping = groupingDefault
    }
    const signDisplay = getOption(options, "signDisplay", "string", ["auto", "never", "always", "exceptZero", "negative"], "auto")
    if (notation === "scientific" || notation === "engineering") {
      throw new RangeError(`Intl.NumberFormat notation "${notation}" is not supported`)
    }
    const native = {
      style,
      currency: style === "currency" ? currency : undefined,
      currencyDisplay,
      currencySign,
      unit: style === "unit" ? unit : undefined,
      unitDisplay,
      notation,
      compactDisplay,
      useGrouping: useGrouping === false ? "false" : useGrouping,
      signDisplay,
      numberingSystem: r.values.nu,
      ...digits
    }
    const id = n.nfNew(keyOf(r.locale, native), r.locale, native)
    const resolved = { locale: r.locale, numberingSystem: n.nfNumbering(id), style }
    if (style === "currency") Object.assign(resolved, { currency, currencyDisplay, currencySign })
    if (style === "unit") Object.assign(resolved, { unit, unitDisplay })
    digitResolved(resolved, digits)
    resolved.useGrouping = useGrouping
    resolved.notation = notation
    if (notation === "compact") resolved.compactDisplay = compactDisplay
    resolved.signDisplay = signDisplay
    digitTail(resolved, digits)
    slots.set(this, { kind: "NumberFormat", id, resolved, bound: undefined })
  }
  define("NumberFormat", NumberFormat, {
    get format() {
      const r = slot(this, "NumberFormat", "get Intl.NumberFormat.prototype.format")
      if (r.bound === undefined) {
        const id = r.id
        r.bound = (value) => n.nfFormat(id, mathValue(value))
      }
      return r.bound
    },
    formatToParts(value) {
      return n.nfParts(slot(this, "NumberFormat", "Intl.NumberFormat.prototype.formatToParts").id, mathValue(value))
    },
    resolvedOptions() {
      return { ...slot(this, "NumberFormat", "Intl.NumberFormat.prototype.resolvedOptions").resolved }
    }
  })

  // DateTimeFormat
  const DATE_FIELDS = [
    ["weekday", ["narrow", "short", "long"]],
    ["era", ["narrow", "short", "long"]],
    ["year", ["2-digit", "numeric"]],
    ["month", ["2-digit", "numeric", "narrow", "short", "long"]],
    ["day", ["2-digit", "numeric"]],
    ["dayPeriod", ["narrow", "short", "long"]],
    ["hour", ["2-digit", "numeric"]],
    ["minute", ["2-digit", "numeric"]],
    ["second", ["2-digit", "numeric"]],
    ["fractionalSecondDigits", undefined],
    ["timeZoneName", ["short", "long", "shortOffset", "longOffset", "shortGeneric", "longGeneric"]]
  ]
  const STYLES = ["full", "long", "medium", "short"]

  const initDateTimeFormat = (dtf, locales, opts, required, defaults) => {
    const requested = canonicalizeLocaleList(locales)
    const options = coerceOptions(opts)
    getOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    const calendar = getOption(options, "calendar", "string", undefined, undefined)
    if (calendar !== undefined && !isWellFormedType(calendar)) throw new RangeError(`Invalid calendar : ${calendar}`)
    const nu = getOption(options, "numberingSystem", "string", undefined, undefined)
    if (nu !== undefined && !isWellFormedType(nu)) throw new RangeError(`Invalid numberingSystem : ${nu}`)
    const hour12 = getOption(options, "hour12", "boolean", undefined, undefined)
    let hourCycle = getOption(options, "hourCycle", "string", ["h11", "h12", "h23", "h24"], undefined)
    if (hour12 !== undefined) hourCycle = null
    const r = resolveLocale(requested, ["ca", "hc", "nu"], { ca: calendar, hc: hourCycle, nu })
    if (calendar !== undefined && !keyValid.ca(calendar)) {
      throw new RangeError(`Intl.DateTimeFormat calendar "${calendar}" is not supported`)
    }
    let timeZone = options.timeZone
    timeZone = timeZone === undefined ? undefined : `${timeZone}`
    const fields = {}
    for (const [prop, values] of DATE_FIELDS) {
      const v = prop === "fractionalSecondDigits"
        ? getNumberOption(options, prop, 1, 3, undefined)
        : getOption(options, prop, "string", values, undefined)
      if (v !== undefined) fields[prop] = v
    }
    getOption(options, "formatMatcher", "string", ["basic", "best fit"], "best fit")
    const dateStyle = getOption(options, "dateStyle", "string", STYLES, undefined)
    const timeStyle = getOption(options, "timeStyle", "string", STYLES, undefined)
    if (dateStyle !== undefined || timeStyle !== undefined) {
      const explicit = Object.keys(fields)[0]
      if (explicit !== undefined) throw new TypeError(`Can't set option ${explicit} when dateStyle or timeStyle is used`)
      if (required === "date" && timeStyle !== undefined) throw new TypeError("Invalid option : timeStyle")
      if (required === "time" && dateStyle !== undefined) throw new TypeError("Invalid option : dateStyle")
    } else {
      let needDefaults = true
      if (required !== "time" && ["weekday", "year", "month", "day"].some((p) => p in fields)) needDefaults = false
      if (required !== "date" && ["dayPeriod", "hour", "minute", "second", "fractionalSecondDigits"].some((p) => p in fields)) {
        needDefaults = false
      }
      if (needDefaults && defaults !== "time") fields.year = fields.month = fields.day = "numeric"
      if (needDefaults && defaults !== "date") fields.hour = fields.minute = fields.second = "numeric"
    }
    const native = { ...fields, dateStyle, timeStyle, timeZone, hourCycle: r.values.hc ?? undefined, hour12, numberingSystem: r.values.nu }
    const id = n.dtfNew(keyOf(r.locale, native), r.locale, native)
    const info = n.dtfResolved(id)
    const resolved = { locale: r.locale, calendar: info.calendar, numberingSystem: info.numberingSystem, timeZone: info.timeZone }
    if (info.hourCycle !== undefined) {
      resolved.hourCycle = info.hourCycle
      resolved.hour12 = info.hour12
    }
    for (const [prop] of DATE_FIELDS) if (info[prop] !== undefined) resolved[prop] = info[prop]
    if (dateStyle !== undefined) resolved.dateStyle = dateStyle
    if (timeStyle !== undefined) resolved.timeStyle = timeStyle
    slots.set(dtf, { kind: "DateTimeFormat", id, resolved, bound: undefined })
    return dtf
  }
  const timeOf = (date) => (date === undefined ? Date.now() : Number(date))

  function DateTimeFormat() {
    if (!new.target) return new DateTimeFormat(...arguments)
    initDateTimeFormat(this, arguments[0], arguments[1], "any", "date")
  }
  const rangeArgs = (a, b) => {
    if (a === undefined || b === undefined) throw new TypeError("startDate and endDate are required")
    return [Number(a), Number(b)]
  }
  define("DateTimeFormat", DateTimeFormat, {
    get format() {
      const r = slot(this, "DateTimeFormat", "get Intl.DateTimeFormat.prototype.format")
      if (r.bound === undefined) {
        const id = r.id
        r.bound = (date) => n.dtfFormat(id, timeOf(date))
      }
      return r.bound
    },
    formatToParts(date) {
      return n.dtfParts(slot(this, "DateTimeFormat", "Intl.DateTimeFormat.prototype.formatToParts").id, timeOf(date))
    },
    formatRange(start, end) {
      const r = slot(this, "DateTimeFormat", "Intl.DateTimeFormat.prototype.formatRange")
      return n.dtfRange(r.id, ...rangeArgs(start, end))
    },
    formatRangeToParts(start, end) {
      const r = slot(this, "DateTimeFormat", "Intl.DateTimeFormat.prototype.formatRangeToParts")
      return n.dtfRangeParts(r.id, ...rangeArgs(start, end))
    },
    resolvedOptions() {
      return { ...slot(this, "DateTimeFormat", "Intl.DateTimeFormat.prototype.resolvedOptions").resolved }
    }
  })

  // PluralRules
  function PluralRules() {
    if (!new.target) throw new TypeError("Constructor Intl.PluralRules requires 'new'")
    const requested = canonicalizeLocaleList(arguments[0])
    const options = coerceOptions(arguments[1])
    getOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    const type = getOption(options, "type", "string", ["cardinal", "ordinal"], "cardinal")
    const notation = getOption(options, "notation", "string", ["standard", "scientific", "engineering", "compact"], "standard")
    if (notation !== "standard") throw new RangeError(`Intl.PluralRules notation "${notation}" is not supported`)
    const digits = digitOptions(options, 0, 3, notation)
    const r = resolveLocale(requested, [], {}, languageOnly)
    const id = n.prNew(keyOf(r.locale, [type, digits]), r.locale, type, digits)
    const resolved = { locale: r.locale, type, notation }
    digitResolved(resolved, digits)
    resolved.pluralCategories = n.prCategories(id)
    digitTail(resolved, digits)
    slots.set(this, { kind: "PluralRules", id, resolved })
  }
  define("PluralRules", PluralRules, {
    select(value) {
      return n.prSelect(slot(this, "PluralRules", "Intl.PluralRules.prototype.select").id, Number(value))
    },
    resolvedOptions() {
      const o = { ...slot(this, "PluralRules", "Intl.PluralRules.prototype.resolvedOptions").resolved }
      o.pluralCategories = [...o.pluralCategories]
      return o
    }
  })

  // Collator
  function Collator() {
    if (!new.target) return new Collator(...arguments)
    const requested = canonicalizeLocaleList(arguments[0])
    const options = coerceOptions(arguments[1])
    const usage = getOption(options, "usage", "string", ["sort", "search"], "sort")
    getOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    const collation = getOption(options, "collation", "string", undefined, undefined)
    if (collation !== undefined && !isWellFormedType(collation)) throw new RangeError(`Invalid collation : ${collation}`)
    const numeric = getOption(options, "numeric", "boolean", undefined, undefined)
    const caseFirst = getOption(options, "caseFirst", "string", ["upper", "lower", "false"], undefined)
    const r = resolveLocale(requested, ["co", "kf", "kn"], {
      co: collation,
      kf: caseFirst,
      kn: numeric === undefined ? undefined : `${numeric}`
    }, collationBase)
    const sensitivity = getOption(options, "sensitivity", "string", ["base", "accent", "case", "variant"], "variant")
    const ignorePunctuation = getOption(options, "ignorePunctuation", "boolean", undefined, r.base.split("-")[0] === "th")
    const native = {
      usage,
      sensitivity,
      ignorePunctuation,
      numeric: r.values.kn === "true",
      caseFirst: r.values.kf ?? "false",
      collation: r.values.co ?? "default"
    }
    const id = n.colNew(keyOf(r.locale, native), r.locale, native)
    const resolved = {
      locale: r.locale,
      usage,
      sensitivity,
      ignorePunctuation,
      collation: native.collation,
      numeric: native.numeric,
      caseFirst: native.caseFirst
    }
    slots.set(this, { kind: "Collator", id, resolved, bound: undefined })
  }
  define("Collator", Collator, {
    get compare() {
      const r = slot(this, "Collator", "get Intl.Collator.prototype.compare")
      if (r.bound === undefined) {
        const id = r.id
        r.bound = (x, y) => n.colCompare(id, `${x}`, `${y}`)
      }
      return r.bound
    },
    resolvedOptions() {
      return { ...slot(this, "Collator", "Intl.Collator.prototype.resolvedOptions").resolved }
    }
  })

  // ListFormat
  const stringList = (iterable) => {
    if (iterable === undefined) return []
    const out = []
    for (const v of iterable) {
      if (typeof v !== "string") throw new TypeError("Iterable yielded a non-string value")
      out.push(v)
    }
    return out
  }
  function ListFormat() {
    if (!new.target) throw new TypeError("Constructor Intl.ListFormat requires 'new'")
    const requested = canonicalizeLocaleList(arguments[0])
    const options = coerceOptions(arguments[1])
    getOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    const r = resolveLocale(requested, [], {})
    const type = getOption(options, "type", "string", ["conjunction", "disjunction", "unit"], "conjunction")
    const style = getOption(options, "style", "string", ["long", "short", "narrow"], "long")
    const id = n.lfNew(keyOf(r.locale, [type, style]), r.locale, type, style)
    slots.set(this, { kind: "ListFormat", id, resolved: { locale: r.locale, type, style } })
  }
  define("ListFormat", ListFormat, {
    format(list) {
      return n.lfFormat(slot(this, "ListFormat", "Intl.ListFormat.prototype.format").id, stringList(list))
    },
    formatToParts(list) {
      return n.lfParts(slot(this, "ListFormat", "Intl.ListFormat.prototype.formatToParts").id, stringList(list))
    },
    resolvedOptions() {
      return { ...slot(this, "ListFormat", "Intl.ListFormat.prototype.resolvedOptions").resolved }
    }
  })

  // RelativeTimeFormat
  const UNITS = ["second", "minute", "hour", "day", "week", "month", "quarter", "year"]
  const singular = (unit) => {
    const u = `${unit}`
    const s = UNITS.includes(u) ? u : UNITS.find((x) => `${x}s` === u)
    if (s === undefined) throw new RangeError(`Invalid unit argument for format() '${u}'`)
    return s
  }
  function RelativeTimeFormat() {
    if (!new.target) throw new TypeError("Constructor Intl.RelativeTimeFormat requires 'new'")
    const requested = canonicalizeLocaleList(arguments[0])
    const options = coerceOptions(arguments[1])
    getOption(options, "localeMatcher", "string", ["lookup", "best fit"], "best fit")
    const nu = getOption(options, "numberingSystem", "string", undefined, undefined)
    if (nu !== undefined && !isWellFormedType(nu)) throw new RangeError(`Invalid numberingSystem : ${nu}`)
    const r = resolveLocale(requested, ["nu"], { nu })
    const style = getOption(options, "style", "string", ["long", "short", "narrow"], "long")
    const numeric = getOption(options, "numeric", "string", ["always", "auto"], "always")
    const native = { style, numeric, numberingSystem: r.values.nu }
    const id = n.rtfNew(keyOf(r.locale, native), r.locale, native)
    const numberingSystem = r.values.nu ?? new NumberFormat(r.base).resolvedOptions().numberingSystem
    slots.set(this, { kind: "RelativeTimeFormat", id, resolved: { locale: r.locale, style, numeric, numberingSystem } })
  }
  const relativeValue = (v) => {
    const x = Number(v)
    if (!Number.isFinite(x)) throw new RangeError("Invalid value: must be a finite number")
    return x
  }
  define("RelativeTimeFormat", RelativeTimeFormat, {
    format(value, unit) {
      const r = slot(this, "RelativeTimeFormat", "Intl.RelativeTimeFormat.prototype.format")
      return n.rtfFormat(r.id, relativeValue(value), singular(unit))
    },
    formatToParts(value, unit) {
      const r = slot(this, "RelativeTimeFormat", "Intl.RelativeTimeFormat.prototype.formatToParts")
      return n.rtfParts(r.id, relativeValue(value), singular(unit))
    },
    resolvedOptions() {
      return { ...slot(this, "RelativeTimeFormat", "Intl.RelativeTimeFormat.prototype.resolvedOptions").resolved }
    }
  })

  // Locale
  function Locale(tag) {
    if (!new.target) throw new TypeError("Constructor Intl.Locale requires 'new'")
    if (typeof tag !== "string" && (typeof tag !== "object" || tag === null)) {
      throw new TypeError("First argument to Intl.Locale constructor can't be empty or missing")
    }
    const inner = slots.get(tag)
    tag = inner !== undefined && inner.kind === "Locale" ? inner.tag : `${tag}`
    const options = coerceOptions(arguments[1])
    const o = {}
    for (const k of ["language", "script", "region"]) {
      const v = getOption(options, k, "string", undefined, undefined)
      if (v !== undefined) o[k] = v
    }
    const types = (k) => {
      const v = getOption(options, k, "string", undefined, undefined)
      if (v !== undefined && !isWellFormedType(v)) throw new RangeError(`Incorrect locale information provided: ${k}`)
      if (v !== undefined) o[k] = v
    }
    types("calendar")
    types("collation")
    const hc = getOption(options, "hourCycle", "string", ["h11", "h12", "h23", "h24"], undefined)
    if (hc !== undefined) o.hourCycle = hc
    const kf = getOption(options, "caseFirst", "string", ["upper", "lower", "false"], undefined)
    if (kf !== undefined) o.caseFirst = kf
    const kn = getOption(options, "numeric", "boolean", undefined, undefined)
    if (kn !== undefined) o.numeric = kn
    types("numberingSystem")
    const info = n.localeNew(tag, o)
    slots.set(this, { kind: "Locale", tag: info.tag, info })
  }
  const localeGetter = (name) => function () {
    return slot(this, "Locale", `get Intl.Locale.prototype.${name}`).info[name]
  }
  const localeProto = {
    maximize() {
      return new Locale(n.maximize(slot(this, "Locale", "Intl.Locale.prototype.maximize").tag))
    },
    minimize() {
      return new Locale(n.minimize(slot(this, "Locale", "Intl.Locale.prototype.minimize").tag))
    },
    toString() {
      return slot(this, "Locale", "Intl.Locale.prototype.toString").tag
    },
    getWeekInfo() {
      return n.weekInfo(slot(this, "Locale", "Intl.Locale.prototype.getWeekInfo").tag)
    }
  }
  define("Locale", Locale, localeProto)
  for (const name of ["baseName", "calendar", "caseFirst", "collation", "hourCycle", "numeric", "numberingSystem", "language", "script", "region", "variants"]) {
    Object.defineProperty(Locale.prototype, name, { get: localeGetter(name), enumerable: false, configurable: true })
  }
  delete Locale.supportedLocalesOf

  hide(g, "Intl", Intl)

  // Locale-sensitive built-ins route through Intl.
  let defaultCollator
  let defaultNumber
  const defaultDates = {}
  const method = (proto, name, fn) => hide(proto, name, fn)
  method(String.prototype, "localeCompare", function localeCompare(that) {
    if (this == null) throw new TypeError("String.prototype.localeCompare called on null or undefined")
    const [, locales, options] = arguments
    const c = locales === undefined && options === undefined ? (defaultCollator ??= new Collator()) : new Collator(locales, options)
    return c.compare(`${this}`, `${that}`)
  })
  const thisNumber = (v) => {
    if (typeof v === "number") return v
    if (v instanceof Number) return v.valueOf()
    throw new TypeError("Number.prototype.toLocaleString requires that 'this' be a Number")
  }
  method(Number.prototype, "toLocaleString", function toLocaleString() {
    const [locales, options] = arguments
    const x = thisNumber(this)
    const f = locales === undefined && options === undefined ? (defaultNumber ??= new NumberFormat()) : new NumberFormat(locales, options)
    return f.format(x)
  })
  if (typeof BigInt === "function") {
    method(BigInt.prototype, "toLocaleString", function toLocaleString() {
      const [locales, options] = arguments
      const x = BigInt.prototype.valueOf.call(this)
      return new NumberFormat(locales, options).format(x)
    })
  }
  const dateMethod = (name, required, defaults) =>
    method(Date.prototype, name, {
      [name]() {
        const [locales, options] = arguments
        const x = Date.prototype.getTime.call(this)
        if (Number.isNaN(x)) return "Invalid Date"
        let f
        if (locales === undefined && options === undefined) {
          f = defaultDates[name] ??= initDateTimeFormat(Object.create(DateTimeFormat.prototype), undefined, undefined, required, defaults)
        } else {
          f = initDateTimeFormat(Object.create(DateTimeFormat.prototype), locales, options, required, defaults)
        }
        return n.dtfFormat(slots.get(f).id, x)
      }
    }[name])
  dateMethod("toLocaleString", "any", "all")
  dateMethod("toLocaleDateString", "date", "date")
  dateMethod("toLocaleTimeString", "time", "time")
})(globalThis.__rq.intl)
