import * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"

export const CalendarDate = Schema.Union([Schema.DateTimeUtc, Schema.DateTimeZoned])
export const CalendarLocale = Schema.Union([Schema.String, Schema.Array(Schema.String)])
export type Locale = string | ReadonlyArray<string> | undefined

const CalendarWeekdayNumber = Schema.Literals([0, 1, 2, 3, 4, 5, 6])
export type CalendarWeekdayNumber = typeof CalendarWeekdayNumber.Type

export interface CalendarWeekdayName {
  readonly short: string
  readonly long: string
}

export const CalendarGridKey = Schema.Literals([
  "previousDay",
  "nextDay",
  "previousWeek",
  "nextWeek",
  "startOfWeek",
  "endOfWeek",
  "previousMonth",
  "nextMonth",
  "previousYear",
  "nextYear"
])
export type CalendarGridKey = typeof CalendarGridKey.Type

export const CalendarGridPropsFields = {
  month: CalendarDate,
  today: CalendarDate,
  min: Schema.optional(CalendarDate),
  max: Schema.optional(CalendarDate),
  months: Schema.optional(Schema.Number),
  firstDayOfWeek: Schema.optional(CalendarWeekdayNumber),
  locale: Schema.optional(CalendarLocale),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
}

export const cached = <A>(store: Map<string, A>, key: unknown, make: () => A): A => {
  const id = JSON.stringify(key)
  let value = store.get(id)
  if (value === undefined) {
    value = make()
    store.set(id, value)
  }
  return value
}

export const formatControls = /\p{Cf}/gu

const hanNumerals = "零〇一二三四五六七八九"
const anyDigit = new RegExp("[\\p{Nd}" + hanNumerals + "]", "gu")
const nonAsciiDigit = /[٠-٩۰-۹０-９]/
const digitSets = new Map<string, ReadonlyArray<string>>()

/** `text` with the locale's digits, and other decimal digits, as ASCII. */
export const toAsciiDigits = (text: string, locale: Locale): string => {
  const digits = cached(digitSets, locale, () => Array.from(new Intl.NumberFormat(locale as string, { useGrouping: false }).format(9876543210)).reverse())
  return text.replace(anyDigit, (c) => {
    const own = digits.indexOf(c)
    if (own !== -1) return String(own)
    const han = hanNumerals.indexOf(c)
    // Both zeros come first, so the digit is one less than the index.
    if (han !== -1) return String(Math.max(han - 1, 0))
    // The bases of these digit ranges are multiples of 16.
    return nonAsciiDigit.test(c) ? String(c.charCodeAt(0) % 16) : c
  })
}

const dayMillis = 86_400_000

export const toDay = (date: DateTime.DateTime): DateTime.Utc =>
  DateTime.isUtc(date) && date.epochMilliseconds % dayMillis === 0 ? date : DateTime.removeTime(date)

export const normalizeOptional = (date: DateTime.DateTime | null | undefined): DateTime.Utc | null =>
  date == null ? null : toDay(date)

export const startOfMonth = (date: DateTime.DateTime): DateTime.Utc => DateTime.startOf(toDay(date), "month")
export const addMonths = (date: DateTime.Utc, months: number): DateTime.Utc => DateTime.add(date, { months })
export const monthCount = (months: number | undefined): number => Math.max(1, Math.floor(months ?? 1)) || 1
const endOfMonth = (date: DateTime.Utc) => DateTime.removeTime(DateTime.endOf(date, "month"))
export const dateKey = (date: DateTime.Utc): string => DateTime.formatIsoDateUtc(date)
export const sameDay = (a: DateTime.Utc, b: DateTime.Utc): boolean => DateTime.Equivalence(a, b)

const monthsBetween = (from: DateTime.Utc, to: DateTime.Utc) =>
  (DateTime.getPartUtc(to, "year") - DateTime.getPartUtc(from, "year")) * 12 + DateTime.getPartUtc(to, "month") -
  DateTime.getPartUtc(from, "month")

export const sameMonth = (a: DateTime.Utc, b: DateTime.Utc): boolean => monthsBetween(a, b) === 0

export const isOutOfRange = (date: DateTime.Utc, min: DateTime.Utc | null, max: DateTime.Utc | null): boolean =>
  (min !== null && DateTime.isLessThan(date, min)) || (max !== null && DateTime.isGreaterThan(date, max))

export const inRange = (date: DateTime.Utc, range: { readonly start: DateTime.Utc; readonly end: DateTime.Utc } | null): boolean =>
  range !== null && DateTime.between(date, { minimum: range.start, maximum: range.end })

export interface CalendarWindow {
  readonly monthStart: DateTime.Utc
  readonly months: number
}

export const inWindow = (window: CalendarWindow, date: DateTime.Utc): boolean => {
  const offset = monthsBetween(window.monthStart, date)
  return offset >= 0 && offset < window.months
}

/** A day of another shown month, which this grid draws as a disabled copy. */
export const isCopy = (window: CalendarWindow, gridMonth: DateTime.Utc, date: DateTime.Utc): boolean =>
  !sameMonth(date, gridMonth) && inWindow(window, date)

const clampDate = (date: DateTime.Utc, min: DateTime.Utc | null, max: DateTime.Utc | null) => {
  const lower = min === null ? date : DateTime.max(date, min)
  return max === null ? lower : DateTime.min(lower, max)
}

export interface FocusContext extends CalendarWindow {
  readonly lastMonth: DateTime.Utc
  readonly weekStartsOn: CalendarWeekdayNumber
  readonly preferred: DateTime.Utc | null
  readonly today: DateTime.Utc
  readonly min: DateTime.Utc | null
  readonly max: DateTime.Utc | null
}

export const canStepMonth = ({ lastMonth, max, min, monthStart }: FocusContext, months: -1 | 1): boolean =>
  months < 0
    ? min === null || DateTime.isGreaterThan(monthStart, min)
    : max === null || DateTime.isLessThan(endOfMonth(lastMonth), max)

const formatters = new Map<string, Intl.DateTimeFormat>()

/** A Gregorian formatter in UTC, so a normalized day prints as itself. */
export const formatterOf = (locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat =>
  cached(formatters, { locale, options }, () =>
    new Intl.DateTimeFormat(locale as string, { ...options, calendar: "gregory", timeZone: "UTC" }))

const weekStarts = new Map<string, CalendarWeekdayNumber>()

/** The locale's first day of the week (`-u-fw-` included), Monday when `Intl` can't tell. */
export const firstDayOfWeek = (locale: Locale): CalendarWeekdayNumber =>
  cached(weekStarts, { locale }, () => {
    try {
      // `supportedLocalesOf` keeps a `-u-fw-` override that a resolved locale drops.
      const tag = Intl.DateTimeFormat.supportedLocalesOf(locale as string)[0] ?? formatterOf(locale, {}).resolvedOptions().locale
      const loc = new Intl.Locale(tag) as Intl.Locale & {
        readonly getWeekInfo?: () => { readonly firstDay?: number }
        readonly weekInfo?: { readonly firstDay?: number }
      }
      const firstDay = (typeof loc.getWeekInfo === "function" ? loc.getWeekInfo() : loc.weekInfo)?.firstDay
      if (typeof firstDay === "number" && firstDay >= 1 && firstDay <= 7) return (firstDay % 7) as CalendarWeekdayNumber
    } catch {
      // Monday below.
    }
    return 1
  })

const startOfWeek = (date: DateTime.Utc, weekStartsOn: CalendarWeekdayNumber) => DateTime.startOf(date, "week", { weekStartsOn })
const endOfWeek = (date: DateTime.Utc, weekStartsOn: CalendarWeekdayNumber) =>
  DateTime.removeTime(DateTime.endOf(date, "week", { weekStartsOn }))

export const weeksOfMonth = (monthStart: DateTime.Utc, weekStartsOn: CalendarWeekdayNumber): ReadonlyArray<ReadonlyArray<DateTime.Utc>> => {
  const last = endOfWeek(endOfMonth(monthStart), weekStartsOn)
  const weeks: Array<Array<DateTime.Utc>> = []
  let day = startOfWeek(monthStart, weekStartsOn)
  while (DateTime.isLessThanOrEqualTo(day, last)) {
    const week: Array<DateTime.Utc> = []
    for (let i = 0; i < 7; i++) {
      week.push(day)
      day = DateTime.add(day, { days: 1 })
    }
    weeks.push(week)
  }
  return weeks
}

// A Sunday in UTC.
const referenceSunday = DateTime.makeUnsafe("2023-01-01T00:00:00Z")
const weekdays = new Map<string, ReadonlyArray<CalendarWeekdayName>>()

export const weekdayNames = (locale: Locale, weekStartsOn: CalendarWeekdayNumber): ReadonlyArray<CalendarWeekdayName> =>
  cached(weekdays, { locale, weekStartsOn }, () => {
    const short = formatterOf(locale, { weekday: "short" })
    const long = formatterOf(locale, { weekday: "long" })
    return Array.from({ length: 7 }, (_, i) => {
      const day = DateTime.add(referenceSunday, { days: (weekStartsOn + i) % 7 })
      return { short: DateTime.formatIntl(day, short), long: DateTime.formatIntl(day, long) }
    })
  })

export const formatMonthTitle = (monthStart: DateTime.Utc, locale: Locale): string =>
  DateTime.formatIntl(monthStart, formatterOf(locale, { month: "long", year: "numeric" }))

export const fullDateFormatter = (locale: Locale): Intl.DateTimeFormat =>
  formatterOf(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" })

export const gridKeyOf = (key: string, shift: boolean): CalendarGridKey | undefined => {
  if (key === "PageUp") return shift ? "previousYear" : "previousMonth"
  if (key === "PageDown") return shift ? "nextYear" : "nextMonth"
  if (shift) return undefined
  if (key === "ArrowLeft") return "previousDay"
  if (key === "ArrowRight") return "nextDay"
  if (key === "ArrowUp") return "previousWeek"
  if (key === "ArrowDown") return "nextWeek"
  if (key === "Home") return "startOfWeek"
  if (key === "End") return "endOfWeek"
  return undefined
}

const steps: Record<Exclude<CalendarGridKey, "startOfWeek" | "endOfWeek">, Partial<DateTime.DateTime.PartsForMath>> = {
  previousDay: { days: -1 },
  nextDay: { days: 1 },
  previousWeek: { weeks: -1 },
  nextWeek: { weeks: 1 },
  previousMonth: { months: -1 },
  nextMonth: { months: 1 },
  previousYear: { years: -1 },
  nextYear: { years: 1 }
}

export const moveDate = (
  date: DateTime.Utc,
  move: CalendarGridKey,
  weekStartsOn: CalendarWeekdayNumber,
  min: DateTime.Utc | null,
  max: DateTime.Utc | null
): DateTime.Utc => {
  const raw = move === "startOfWeek"
    ? startOfWeek(date, weekStartsOn)
    : move === "endOfWeek"
    ? endOfWeek(date, weekStartsOn)
    : DateTime.add(date, steps[move])
  const clamped = clampDate(raw, min, max)
  // An empty range (`min` after `max`) has no day to move to.
  return isOutOfRange(clamped, min, max) ? date : clamped
}

const withDayInMonth = (monthStart: DateTime.Utc, dayNumber: number) => {
  const maxDay = DateTime.getPartUtc(endOfMonth(monthStart), "day")
  return DateTime.setPartsUtc(monthStart, { day: Math.min(dayNumber, maxDay) })
}

const shown = (context: FocusContext, date: DateTime.Utc | null) =>
  date !== null && inWindow(context, date) && !isOutOfRange(date, context.min, context.max) ? date : null

const clampedShown = (context: FocusContext, date: DateTime.Utc) => shown(context, clampDate(date, context.min, context.max))

const focusInWindow = (context: FocusContext, previous: DateTime.Utc | null) =>
  shown(context, context.preferred) ??
    (previous === null
      ? null
      : clampedShown(
        context,
        withDayInMonth(clampDate(startOfMonth(previous), context.monthStart, context.lastMonth), DateTime.getPartUtc(previous, "day"))
      )) ??
    shown(context, context.today) ??
    clampedShown(context, context.monthStart)

/** `date` when the grids draw it and it is in range. */
export const rendered = (context: FocusContext, date: DateTime.Utc | null): DateTime.Utc | null =>
  date !== null &&
    !isOutOfRange(date, startOfWeek(context.monthStart, context.weekStartsOn), endOfWeek(endOfMonth(context.lastMonth), context.weekStartsOn)) &&
    !isOutOfRange(date, context.min, context.max)
    ? date
    : null

// Falls back to a drawn outside day when no shown month has a day in range.
const focusInGrid = (context: FocusContext, previous: DateTime.Utc | null) =>
  focusInWindow(context, previous) ?? rendered(context, clampDate(context.monthStart, context.min, context.max))

export interface CalendarFocus {
  readonly focusedDay: DateTime.Utc | null
  readonly focused: boolean
  readonly pendingFocus: DateTime.Utc | null
  readonly shownMonth: DateTime.Utc
  readonly shownMonths: number
}

/**
 * The focus state once the grids show `context`'s months: a day a key moved to lands there, a
 * focused day still shown stays, and otherwise focus goes to the value, the same day of the
 * month, today or the first day.
 */
export const syncFocus = <M extends CalendarFocus>(model: M, context: FocusContext): M => {
  const sameStart = sameMonth(model.shownMonth, context.monthStart)
  if (sameStart && model.shownMonths === context.months) return model
  const window = { shownMonth: context.monthStart, shownMonths: context.months, pendingFocus: null }
  if (model.pendingFocus !== null && inWindow(context, model.pendingFocus)) {
    const target = clampedShown(context, model.pendingFocus) ?? focusInGrid(context, model.focusedDay)
    return { ...model, ...window, focusedDay: target, focused: model.focused && target !== null }
  }
  const day = model.focusedDay
  // Only `months` changed and both windows draw the day in the same grid.
  const kept = day !== null && sameStart && rendered(context, day) !== null &&
    monthsBetween(context.monthStart, day) < Math.min(model.shownMonths, context.months)
  const focusedDay = day === null || kept ? day : (sameStart ? shown(context, day) : null) ?? focusInGrid(context, day)
  return { ...model, ...window, focusedDay, focused: model.focused && focusedDay !== null }
}

export const tabStopOf = (focusedDay: DateTime.Utc | null, picked: DateTime.Utc | null, context: FocusContext): DateTime.Utc | null =>
  rendered(context, picked !== null && context.preferred !== null && sameDay(picked, context.preferred) ? picked : focusedDay) ??
    focusInGrid(context, focusedDay)
