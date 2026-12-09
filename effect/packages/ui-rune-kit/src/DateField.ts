import { Rune } from "@effect/ui-rune"
import * as DateTime from "effect/DateTime"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { cached, CalendarDate, dateKey, formatControls, formatterOf, type Locale, normalizeOptional } from "./internal/calendar.ts"
import { constraintStyle, formField } from "./internal/parts.ts"
import * as TextField from "./internal/textField.ts"
import * as Validity from "./Validity.ts"

export const DateFieldProps = Schema.Struct({
  value: Schema.NullOr(CalendarDate),
  ...TextField.PropsFields
})
export type DateFieldProps = typeof DateFieldProps.Type

export const DateFieldEvents = UiSchema.TaggedEnum({
  Committed: { date: Schema.NullOr(Schema.DateTimeUtc) }
})
export type DateFieldEvents = typeof DateFieldEvents.Type

const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/
const numericDate = /^(\d{1,4})\s*([/.-])\s*(\d{1,4})\s*\2\s*(\d{1,4})(\.)?$/
const sampleDate = new Date(Date.UTC(2026, 10, 26))
const patternOf: Record<string, string> = { year: "yyyy", month: "mm", day: "dd" }

interface DateLocale {
  readonly formatter: Intl.DateTimeFormat
  readonly year: Intl.NumberFormat
  readonly order: ReadonlyArray<"year" | "month" | "day">
  readonly pattern: string
  readonly suffix: string
  readonly slashes: boolean
}

const locales = new Map<string, DateLocale>()

const localeOf = (locale: Locale): DateLocale =>
  cached(locales, locale, () => {
    const formatter = formatterOf(locale, { year: "numeric", month: "2-digit", day: "2-digit" })
    const order: Array<"year" | "month" | "day"> = []
    let pattern = ""
    let suffix = ""
    for (const { type, value } of formatter.formatToParts(sampleDate)) {
      if (type === "year" || type === "month" || type === "day") {
        order.push(type)
        pattern += patternOf[type]
        suffix = ""
      } else if (type === "literal") {
        const literal = value.replace(formatControls, "")
        pattern += literal
        suffix += literal
      }
    }
    // `year: "numeric"` prints year 7 as "7".
    const year = new Intl.NumberFormat(locale as string, {
      numberingSystem: formatter.resolvedOptions().numberingSystem,
      minimumIntegerDigits: 4,
      useGrouping: false
    })
    // A `yyyy-dd-mm` date would read as ISO, so it shows with "/".
    const slashes = order.join() !== "year,month,day" && isoDate.test(formatter.format(sampleDate).replace(formatControls, ""))
    return { formatter, year, order, pattern: slashes ? pattern.replaceAll("-", "/") : pattern, suffix: suffix.trim(), slashes }
  })

/** `value` as a `DateField` for `locale` shows it, with a 4-digit year. */
export const formatDate = (value: DateTime.Utc | null, locale?: Locale): string => {
  if (value === null) return ""
  const { formatter, slashes, year } = localeOf(locale)
  return formatter.formatToParts(DateTime.toDateUtc(value)).map((part) =>
    part.type === "year"
      ? year.format(DateTime.getPartUtc(value, "year"))
      : slashes && part.type === "literal"
      ? part.value.replaceAll("-", "/")
      : part.value
  ).join("")
}

// `DateTime.make` rolls an out-of-range day or month over, so a date whose parts change doesn't exist.
const makeDate = (year: number, month: number, day: number): DateTime.Utc | null => {
  const date = DateTime.make({ year, month, day })
  if (Option.isNone(date)) return null
  const parts = DateTime.toPartsUtc(date.value)
  return parts.year === year && parts.month === month && parts.day === day ? DateTime.toUtc(date.value) : null
}

const parseLocaleDate = (text: string, locale: Locale): DateTime.Utc | null => {
  const { order, suffix } = localeOf(locale)
  const match = numericDate.exec(suffix !== "" && text.endsWith(suffix) ? text.slice(0, -suffix.length).trimEnd() : text)
  if (match === null || (match[5] !== undefined && match[2] !== ".")) return null
  const tokens = [match[1]!, match[3]!, match[4]!]
  const by: Partial<Record<"year" | "month" | "day", string>> = {}
  order.forEach((part, i) => (by[part] = tokens[i]))
  const { day, month, year } = by
  return year === undefined || month === undefined || day === undefined || year.length !== 4 || month.length > 2 || day.length > 2
    ? null
    : makeDate(Number(year), Number(month), Number(day))
}

/** Text with ASCII digits as a date: ISO `YYYY-MM-DD` or the locale's numeric order; `null` otherwise. */
export const parseDate = (text: string, locale?: Locale): DateTime.Utc | null => {
  const iso = isoDate.exec(text)
  const date = iso === null ? null : makeDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  return date ?? parseLocaleDate(text, locale)
}

/**
 * A text input for a calendar date, whose value lives in the consumer's Model. The field shows
 * the date in the locale's numeric order (`pattern` spells it, for a placeholder) and keeps what
 * the user types as a draft. Leaving the input or Enter commits it: `Committed` carries the
 * parsed day, or `null` for empty text. ISO `YYYY-MM-DD` is read too; text that isn't a date
 * stays on Enter and reverts on leaving. A required field with no date fails its constraints,
 * and so does text that isn't a date: a `Form` with `validate` refuses to submit and focuses the input.
 */
export const DateField = Rune.component({
  name: "DateField",
  props: DateFieldProps,
  model: TextField.Model,
  message: TextField.Message,
  events: DateFieldEvents
}).make({
  init: () => TextField.idle,
  update: ($, message) => {
    const next = TextField.step($.props, $.model, message, (text) => parseDate(text, $.props.locale), normalizeOptional($.props.value))
    return next._tag === "Kept"
      ? $.model
      : next._tag === "Drafted"
      ? $.set(next.model)
      : $.set(TextField.idle).emit(DateFieldEvents.Committed({ date: next.value }))
  },
  subscriptions: TextField.subscriptions,
  parts: (p, model) => {
    const { locale } = p.props
    const value = normalizeOptional(p.props.value)
    const disabled = p.props.disabled === true
    const readOnly = p.props.readOnly === true
    const inputValue = model.draft !== null && !disabled ? model.draft : formatDate(value, locale)
    const required = p.props.required === true
    const shown = TextField.shownValue(p.props, model, (text) => parseDate(text, locale), value)
    const validity = Validity.parsed(shown.value !== null, { required, customValidity: p.props.customValidity }, shown.badInput)
    return {
      value,
      inputValue,
      pattern: localeOf(locale).pattern,
      disabled,
      readOnly,
      required,
      validity,
      input: p.part(["input"], (b) => {
        // With a `name`, a `Form` gets the date as `YYYY-MM-DD`, or "" while empty.
        const field = formField(p.props.name, p.props.form, value === null ? "" : dateKey(value))
        const el = b.style({ disabled, readOnly, ...field, ...constraintStyle(validity, required, !disabled && !readOnly) })
          .value(inputValue)
        return disabled ? el : el
          .on("input", (e) => TextField.Message.UpdatedInput({ value: e.value }))
          .on("blur", TextField.Message.BlurredInput())
          .on("submit", TextField.Message.PressedEnter())
      })
    }
  }
})
