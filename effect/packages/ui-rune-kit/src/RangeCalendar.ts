import { Rune } from "@effect/ui-rune"
import * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import { Calendar, type CalendarDayState } from "./Calendar.ts"
import { CalendarDate, CalendarGridPropsFields, inRange, isCopy, isOutOfRange, normalizeOptional, sameDay, toDay } from "./internal/calendar.ts"
import { layout, type LayoutTag } from "./internal/parts.ts"

export const RangeCalendarProps = Schema.Struct({
  value: Schema.NullOr(Schema.Struct({ start: CalendarDate, end: CalendarDate })),
  ...CalendarGridPropsFields
})
export type RangeCalendarProps = typeof RangeCalendarProps.Type

export const RangeCalendarEvents = UiSchema.TaggedEnum({
  Picked: { start: Schema.DateTimeUtc, end: Schema.DateTimeUtc },
  RequestedMonth: { month: Schema.DateTimeUtc }
})
export type RangeCalendarEvents = typeof RangeCalendarEvents.Type

/**
 * What a day of a range looks like. `selected` is the committed `value`; `rangeStart`,
 * `rangeEnd` and `inRange` follow the preview while an anchor is set, and `value` otherwise.
 */
export interface RangeCalendarDayState extends CalendarDayState {
  readonly rangeStart: boolean
  readonly rangeEnd: boolean
  readonly inRange: boolean
}

const RangeCalendarModel = Schema.Struct({
  // The range in progress: its first day, and the day last hovered or focused.
  draft: Schema.NullOr(Schema.Struct({ anchor: Schema.DateTimeUtc, target: Schema.DateTimeUtc }))
})

const RangeCalendarMessage = UiSchema.TaggedEnum({
  PickedDay: { date: Schema.DateTimeUtc },
  RequestedMonth: { month: Schema.DateTimeUtc },
  PreviewedDay: { date: Schema.DateTimeUtc },
  PressedEscape: {}
})

const rangeOf = (a: DateTime.DateTime, b: DateTime.DateTime) => {
  const x = toDay(a)
  const y = toDay(b)
  return { start: DateTime.min(x, y), end: DateTime.max(x, y) }
}

type Keyable<Tag extends string> = View.PartTarget<Tag> & { readonly key: (key: string) => Keyable<Tag> }

/**
 * A `Calendar` that picks a range. The first press sets the anchor; until the second, the days
 * from it to the one last hovered or focused are the preview. The second press emits `Picked`
 * with both days in order, and pressing the anchor again picks that one day. Escape on a day
 * drops the anchor. An unavailable day can't be an end, but a range may span some.
 */
export const RangeCalendar = Rune.component({
  name: "RangeCalendar",
  props: RangeCalendarProps,
  model: RangeCalendarModel,
  message: RangeCalendarMessage,
  events: RangeCalendarEvents
}).make({
  init: () => ({ draft: null }),
  update: {
    PickedDay: ($, { date }) =>
      $.model.draft === null
        ? $.set({ draft: { anchor: date, target: date } })
        : $.set({ draft: null }).emit(RangeCalendarEvents.Picked(rangeOf($.model.draft.anchor, date))),
    RequestedMonth: ($, { month }) => $.emit(RangeCalendarEvents.RequestedMonth({ month })),
    PreviewedDay: ($, { date }) =>
      $.model.draft === null || sameDay($.model.draft.target, date)
        ? $.model
        : $.set({ draft: { anchor: $.model.draft.anchor, target: date } }),
    PressedEscape: ($) => ($.model.draft === null ? $.model : $.set({ draft: null }))
  },
  parts: (p, model) => {
    const { value, ...props } = p.props
    const selected = value === null ? null : rangeOf(value.start, value.end)
    const draft = props.disabled === true || props.readOnly === true ? null : model.draft
    const anchor = draft?.anchor ?? null
    const shown = draft === null ? selected : rangeOf(draft.anchor, draft.target)
    const preview = (date: DateTime.Utc) => (draft === null ? undefined : RangeCalendarMessage.PreviewedDay({ date }))
    const min = normalizeOptional(props.min)
    const max = normalizeOptional(props.max)
    const cellPart = p.part(layout, (b, date: DateTime.Utc) => b.style({ selected: inRange(date, selected) }))
    // Days that take no press leave the preview as it is.
    const dayPart = p.part(layout, (b, date: DateTime.Utc, inert: boolean) =>
      inert ? b : b
        .on("hover", (h) => (h.inside ? preview(date) : undefined))
        .on("focus", () => preview(date))
        .on("keydown", (k) => (k.key === "Escape" && draft !== null ? RangeCalendarMessage.PressedEscape() : undefined), { preventDefault: true }))
    return p.child(Calendar, {
      // Only places the Tab stop: the parts below draw the selection.
      props: { ...props, value: anchor ?? selected?.start ?? null },
      onEmit: {
        Picked: ({ date }) => RangeCalendarMessage.PickedDay({ date }),
        RequestedMonth: ({ month }) => RangeCalendarMessage.RequestedMonth({ month })
      },
      parts: (calendar) => {
        const visible = { monthStart: calendar.months[0].month, months: calendar.months.length }
        const wrap = (month: typeof calendar.months[number]) => ({
          ...month,
          dayState: (date: DateTime.DateTime): RangeCalendarDayState => {
            const day = toDay(date)
            return {
              ...month.dayState(day),
              selected: inRange(day, selected),
              rangeStart: shown !== null && sameDay(day, shown.start),
              rangeEnd: shown !== null && sameDay(day, shown.end),
              inRange: inRange(day, shown)
            }
          },
          cell: View.wrapPart(cellPart, <B extends Keyable<LayoutTag>>(
            { date, element }: { readonly element: B; readonly date: DateTime.DateTime }
          ): ReturnType<B["attr"]> => {
            const day = toDay(date)
            return cellPart(month.cell({ element, date: day }), day)
          }),
          day: View.wrapPart(dayPart, <B extends Keyable<LayoutTag>>(
            { date, element, unavailable }: { readonly element: B; readonly date: DateTime.DateTime; readonly unavailable?: boolean | undefined }
          ): ReturnType<B["attr"]> => {
            const day = toDay(date)
            const inert = props.disabled === true || isCopy(visible, month.month, day) || isOutOfRange(day, min, max)
            return dayPart(month.day({ element, date: day, unavailable }), day, inert)
          })
        })
        const [first, ...rest] = calendar.months
        return { ...calendar, anchor, months: [wrap(first), ...rest.map(wrap)] as const }
      }
    })
  }
})
