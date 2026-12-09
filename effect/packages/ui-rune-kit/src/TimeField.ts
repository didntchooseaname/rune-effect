import { Rune } from "@effect/ui-rune"
import { escape } from "effect/RegExp"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { cached, formatControls, formatterOf, type Locale } from "./internal/calendar.ts"
import { constraintStyle, formField } from "./internal/parts.ts"
import * as TextField from "./internal/textField.ts"
import * as Validity from "./Validity.ts"

/**
 * A time of day with no day or time zone: `"HH:mm"`, or `"HH:mm:ss"` when the seconds aren't
 * zero. Each time has one spelling, so comparing two strings compares the times.
 */
export const TimeOfDay = Schema.String.check(Schema.isPattern(/^([01]\d|2[0-3]):[0-5]\d(:(0[1-9]|[1-5]\d))?$/)).pipe(
  Schema.brand("TimeOfDay")
)
export type TimeOfDay = typeof TimeOfDay.Type

/** The hour (0 to 23), minute and second of a time, with zero for left-off seconds. */
export const timeOfDayParts = (time: TimeOfDay) => ({
  hour: Number(time.slice(0, 2)),
  minute: Number(time.slice(3, 5)),
  second: Number(time.slice(6))
})

export const TimeFieldHourCycle = Schema.Literals(["h12", "h23"])
export type TimeFieldHourCycle = typeof TimeFieldHourCycle.Type

export const TimeFieldProps = Schema.Struct({
  value: Schema.NullOr(TimeOfDay),
  hourCycle: Schema.optional(TimeFieldHourCycle),
  seconds: Schema.optional(Schema.Boolean),
  ...TextField.PropsFields
})
export type TimeFieldProps = typeof TimeFieldProps.Type

export const TimeFieldEvents = UiSchema.TaggedEnum({
  Committed: { time: Schema.NullOr(TimeOfDay) }
})
export type TimeFieldEvents = typeof TimeFieldEvents.Type

interface ClockOptions {
  readonly locale?: Locale
  readonly hourCycle?: TimeFieldHourCycle | undefined
  readonly seconds?: boolean | undefined
}

interface Clock {
  readonly formatter: Intl.DateTimeFormat
  readonly pattern: string
  readonly reader: RegExp
  readonly am: string
  readonly seconds: boolean
}

const patternOf: Record<string, string> = { hour: "hh", minute: "mm", second: "ss", dayPeriod: "am" }
const readerOf: Record<string, string> = { hour: "(?<h>\\d{1,2})", minute: "(?<m>\\d{2})", second: "(?<s>\\d{2})" }
const am = new Date(Date.UTC(1970, 0, 1, 1))
const pm = new Date(Date.UTC(1970, 0, 1, 13))
const periodOf = (parts: ReadonlyArray<Intl.DateTimeFormatPart>) =>
  parts.find((part) => part.type === "dayPeriod")?.value.replace(formatControls, "").trim() ?? ""

const clocks = new Map<string, Clock>()

const clockOf = ({ hourCycle, locale, seconds = false }: ClockOptions): Clock =>
  cached(clocks, { locale, hourCycle, seconds }, () => {
    const cycle = hourCycle ?? formatterOf(locale, { hour: "numeric" }).resolvedOptions().hourCycle
    const formatter = formatterOf(locale, {
      hour: "numeric",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
      hourCycle: cycle === "h11" || cycle === "h12" ? "h12" : "h23"
    })
    const parts = formatter.formatToParts(am)
    const amName = periodOf(parts)
    let pattern = ""
    let reader = ""
    for (const { type, value } of parts) {
      const literal = value.replace(formatControls, "")
      pattern += patternOf[type] ?? literal
      reader += readerOf[type] ??
        (type === "dayPeriod"
          ? `(?<p>${escape(amName)}|${escape(periodOf(formatter.formatToParts(pm)))})`
          : `\\s*${escape(literal.trim())}\\s*`)
    }
    return { formatter, pattern, reader: new RegExp(`^${reader}$`, "iu"), am: amName.toLowerCase(), seconds }
  })

const format = ({ formatter }: Clock, time: TimeOfDay) => formatter.format(new Date(`1970-01-01T${time}Z`))

/** A time as a `TimeField` with the same options shows it, for labelling time slots alike. */
export const formatTimeOfDay = (time: TimeOfDay, options?: ClockOptions): string => format(clockOf(options ?? {}), time)

const fullTime = /^(?<h>\d{1,2}):(?<m>\d{2})(?::(?<s>\d{2}))?$/
const pad = (n: number) => String(n).padStart(2, "0")

/** Text with ASCII digits as a time: 24-hour `H:mm` or the locale's own spelling; `null` otherwise. */
export const parseTimeOfDay = (text: string, options?: ClockOptions): TimeOfDay | null => {
  const clock = clockOf(options ?? {})
  const groups = (fullTime.exec(text) ?? clock.reader.exec(text))?.groups
  if (groups === undefined || groups.h === undefined || groups.m === undefined || (!clock.seconds && groups.s !== undefined)) return null
  let hour = Number(groups.h)
  const minute = Number(groups.m)
  const second = Number(groups.s ?? 0)
  if (groups.p !== undefined) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (groups.p.toLowerCase() === clock.am ? 0 : 12)
  }
  return hour > 23 || minute > 59 || second > 59
    ? null
    : (`${pad(hour)}:${pad(minute)}${second === 0 ? "" : `:${pad(second)}`}` as TimeOfDay)
}

/**
 * A text input for a time of day, whose value lives in the consumer's Model. The locale picks
 * 12-hour or 24-hour text unless `hourCycle` is set, and `pattern` spells it (`"hh:mm am"`),
 * for a placeholder. Leaving the input or Enter commits the draft: `Committed` carries the
 * parsed `TimeOfDay`, or `null` for empty text. 24-hour `H:mm` is read too; seconds only with
 * `seconds`. Text that isn't a time stays on Enter and reverts on leaving. A required field with
 * no time fails its constraints, and so does text that isn't a time: a `Form` with `validate` refuses to submit
 * and focuses the input.
 */
export const TimeField = Rune.component({
  name: "TimeField",
  props: TimeFieldProps,
  model: TextField.Model,
  message: TextField.Message,
  events: TimeFieldEvents
}).make({
  init: () => TextField.idle,
  update: ($, message) => {
    const next = TextField.step($.props, $.model, message, (text) => parseTimeOfDay(text, $.props), $.props.value)
    return next._tag === "Kept"
      ? $.model
      : next._tag === "Drafted"
      ? $.set(next.model)
      : $.set(TextField.idle).emit(TimeFieldEvents.Committed({ time: next.value }))
  },
  subscriptions: TextField.subscriptions,
  parts: (p, model) => {
    const { value } = p.props
    const clock = clockOf(p.props)
    const disabled = p.props.disabled === true
    const readOnly = p.props.readOnly === true
    const inputValue = model.draft !== null && !disabled ? model.draft : value === null ? "" : format(clock, value)
    const required = p.props.required === true
    const shown = TextField.shownValue(p.props, model, (text) => parseTimeOfDay(text, p.props), value)
    const validity = Validity.parsed(shown.value !== null, { required, customValidity: p.props.customValidity }, shown.badInput)
    return {
      value,
      inputValue,
      pattern: clock.pattern,
      disabled,
      readOnly,
      required,
      validity,
      input: p.part(["input"], (b) => {
        // With a `name`, a `Form` gets the time as `HH:mm` or `HH:mm:ss`, or "" while empty.
        const el = b.style({
          disabled,
          readOnly,
          ...formField(p.props.name, p.props.form, value ?? ""),
          ...constraintStyle(validity, required, !disabled && !readOnly)
        }).value(inputValue)
        return disabled ? el : el
          .on("input", (e) => TextField.Message.UpdatedInput({ value: e.value }))
          .on("blur", TextField.Message.BlurredInput())
          .on("submit", TextField.Message.PressedEnter())
      })
    }
  }
})
