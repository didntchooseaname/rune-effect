import { Rune, RuneCommand } from "@effect/ui-rune"
import * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import {
  addMonths,
  CalendarDate,
  CalendarGridKey,
  CalendarGridPropsFields,
  canStepMonth,
  dateKey,
  firstDayOfWeek,
  type FocusContext,
  formatMonthTitle,
  fullDateFormatter,
  gridKeyOf,
  inWindow,
  isCopy,
  isOutOfRange,
  monthCount,
  moveDate,
  normalizeOptional,
  sameDay,
  sameMonth,
  startOfMonth,
  syncFocus,
  tabStopOf,
  toDay,
  weekdayNames,
  weeksOfMonth
} from "./internal/calendar.ts"
import type { CalendarWeekdayName } from "./internal/calendar.ts"
import { directionRead, logicalKey, rightToLeft } from "./internal/direction.ts"
import { heading, type HeadingTag, idOf, layout, type LayoutTag, reading } from "./internal/parts.ts"

/** Short and long localized names for a day of the week in `Calendar`. */
export type CalendarWeekday = CalendarWeekdayName

export const CalendarProps = Schema.Struct({
  value: Schema.NullOr(CalendarDate),
  ...CalendarGridPropsFields
})
export type CalendarProps = typeof CalendarProps.Type

export const CalendarEvents = UiSchema.TaggedEnum({
  Picked: { date: Schema.DateTimeUtc },
  RequestedMonth: { month: Schema.DateTimeUtc }
})
export type CalendarEvents = typeof CalendarEvents.Type

/** What a day looks like: the Rune counterpart of the DOM kit's `data-*` attributes. */
export interface CalendarDayState {
  readonly selected: boolean
  readonly today: boolean
  readonly outsideMonth: boolean
  readonly disabled: boolean
  readonly focused: boolean
}

const CalendarModel = Schema.Struct({
  focusedDay: Schema.NullOr(Schema.DateTimeUtc),
  focused: Schema.Boolean,
  shownMonth: Schema.DateTimeUtc,
  shownMonths: Schema.Number,
  pendingFocus: Schema.NullOr(Schema.DateTimeUtc),
  pickedDay: Schema.NullOr(Schema.DateTimeUtc),
  // `previous` or `next` asked for other months: their titles are read once they show.
  stepped: Schema.Boolean
})
type CalendarModel = typeof CalendarModel.Type

const CalendarMessage = UiSchema.TaggedEnum({
  ClickedDay: { date: Schema.DateTimeUtc, unavailable: Schema.Boolean },
  ClickedStep: { months: Schema.Literals([-1, 1]) },
  FocusedDay: { date: Schema.DateTimeUtc },
  BlurredDay: {},
  PressedKey: { move: CalendarGridKey },
  SyncedMonth: {}
})

const contextOf = (props: CalendarProps): FocusContext => {
  const monthStart = startOfMonth(props.month)
  const months = monthCount(props.months)
  return {
    monthStart,
    lastMonth: addMonths(monthStart, months - 1),
    months,
    weekStartsOn: props.firstDayOfWeek ?? firstDayOfWeek(props.locale),
    preferred: normalizeOptional(props.value),
    today: toDay(props.today),
    min: normalizeOptional(props.min),
    max: normalizeOptional(props.max)
  }
}

const titles = (context: FocusContext, props: CalendarProps) =>
  Array.from({ length: context.months }, (_, i) => formatMonthTitle(addMonths(context.monthStart, i), props.locale)).join(", ")

const ownLabel = (b: object): string | undefined => {
  const label = (b as { readonly elementProps?: Readonly<Record<string, unknown>> }).elementProps?.label
  return typeof label === "string" ? label : undefined
}

type Keyable<Tag extends string> = View.PartTarget<Tag> & { readonly key: (key: string) => Keyable<Tag> }

const navigate = (model: CalendarModel, props: CalendarProps, move: CalendarGridKey) => {
  const context = contextOf(props)
  const synced = syncFocus(model, context)
  const date = synced.focusedDay
  if (props.disabled === true || date === null) return { model: synced, month: null }
  const target = moveDate(date, move, context.weekStartsOn, context.min, context.max)
  if (sameDay(target, date)) return { model: { ...synced, focused: true, pendingFocus: null }, month: null }
  // The shown months, shifted only as far as the target needs.
  const month = inWindow(context, target)
    ? context.monthStart
    : DateTime.isLessThan(target, context.monthStart)
    ? startOfMonth(target)
    : addMonths(startOfMonth(target), 1 - context.months)
  return sameMonth(month, context.monthStart)
    ? { model: { ...synced, focusedDay: target, focused: true, pendingFocus: null, pickedDay: null }, month: null }
    : { model: { ...synced, focused: true, pendingFocus: target, pickedDay: null }, month }
}

/**
 * A calendar for picking a date, over one month or several. The consumer owns `value` and the
 * first shown `month`: `Picked` asks for the day pressed, `RequestedMonth` for the month that
 * `previous`, `next` or a key moving past the shown months needs. Each grid is a Rune focus
 * group: arrows move by a day or a week, Home and End to the ends of the week, PageUp and
 * PageDown by a month (with Shift, a year), and Tab lands on the selected day, else today.
 */
export const Calendar = Rune.component({
  name: "Calendar",
  props: CalendarProps,
  model: CalendarModel,
  message: CalendarMessage,
  events: CalendarEvents,
  reads: directionRead
}).make({
  init: ({ props }) => ({
    focusedDay: null,
    focused: false,
    shownMonth: startOfMonth(props.month),
    shownMonths: monthCount(props.months),
    pendingFocus: null,
    pickedDay: null,
    stepped: false
  }),
  update: {
    ClickedDay: ($, { date, unavailable }) => {
      const context = contextOf($.props)
      if ($.props.disabled === true || isOutOfRange(date, context.min, context.max)) return $.model
      const model = { ...syncFocus($.model, context), pendingFocus: null }
      if (unavailable || $.props.readOnly === true) return $.set(model)
      return $.set({ ...model, pickedDay: date }).emit(CalendarEvents.Picked({ date }))
    },
    ClickedStep: ($, { months }) => {
      const context = contextOf($.props)
      if ($.props.disabled === true || !canStepMonth(context, months)) return $.model
      return $.set({ ...syncFocus($.model, context), pendingFocus: null, stepped: true })
        .emit(CalendarEvents.RequestedMonth({ month: addMonths(context.monthStart, months) }))
    },
    // A day of the shown months took focus, so the focus state follows them from here.
    FocusedDay: ($, { date }) => {
      const context = contextOf($.props)
      if ($.props.disabled === true || isOutOfRange(date, context.min, context.max)) return $.model
      return $.set({ ...syncFocus($.model, context), focusedDay: date, focused: true, pendingFocus: null, pickedDay: null })
    },
    BlurredDay: ($) =>
      $.model.focused || $.model.pendingFocus !== null
        ? $.set({ ...syncFocus($.model, contextOf($.props)), focused: false, pendingFocus: null })
        : $.model,
    PressedKey: ($, { move }) => {
      const { model, month } = navigate($.model, $.props, move)
      return month === null ? $.set(model) : $.set(model).emit(CalendarEvents.RequestedMonth({ month }))
    },
    SyncedMonth: ($) => {
      const context = contextOf($.props)
      const synced = syncFocus($.model, context)
      if (synced === $.model) return $.model
      const next = $.set({ ...synced, pickedDay: null, stepped: false })
      return $.model.stepped ? next.run(RuneCommand.announce(titles(context, $.props))) : next
    }
  },
  subscriptions: ({ model, props }) => {
    const monthStart = startOfMonth(props.month)
    const months = monthCount(props.months)
    return [
      (!sameMonth(monthStart, model.shownMonth) || months !== model.shownMonths) &&
      Subscription.make("syncedMonth", [dateKey(monthStart), months], () => Stream.make(CalendarMessage.SyncedMonth())),
      model.focused && props.disabled === true && Subscription.make("disabledWhileFocused", Stream.make(CalendarMessage.BlurredDay()))
    ]
  },
  parts: (p, model) => {
    const props = p.props
    const disabled = props.disabled === true
    const readOnly = props.readOnly === true
    const id = idOf(p)
    const context = contextOf(props)
    const { max, min, monthStart, preferred: value, today, weekStartsOn } = context
    const weekdays = weekdayNames(props.locale, weekStartsOn)
    const phase = syncFocus(model, context)
    const tabStop = tabStopOf(phase.focusedDay, phase.focused ? null : model.pickedDay, context)
    const fullDate = fullDateFormatter(props.locale)
    const isSelected = (date: DateTime.Utc) => value !== null && sameDay(date, value)
    const stateOf = (date: DateTime.Utc, gridMonth: DateTime.Utc): CalendarDayState => {
      const off = disabled || isCopy(context, gridMonth, date) || isOutOfRange(date, min, max)
      return {
        selected: isSelected(date),
        today: sameDay(date, today),
        outsideMonth: !sameMonth(date, gridMonth),
        disabled: off,
        focused: !off && phase.focused && phase.focusedDay !== null && sameDay(date, phase.focusedDay)
      }
    }
    const step = (months: -1 | 1, fallback: string) =>
      reading(
        p.part(layout, (b, label: string) => {
          const off = disabled || !canStepMonth(context, months)
          const el = b.style({ role: "button", label, disabled: off, focusable: !off })
          return off ? el : el.on("press", CalendarMessage.ClickedStep({ months }))
        }),
        (b) => ownLabel(b) ?? fallback
      )
    const weekdayPart = p.part(heading, (b, index: number) => {
      const weekday = Number.isInteger(index) ? weekdays[index] : undefined
      if (weekday === undefined) throw new Error(`Calendar: weekday index must be an integer between 0 and 6, got ${String(index)}`)
      return b.style({ label: weekday.long })
    })
    const cellPart = p.part(layout, (b, date: DateTime.Utc) => b.style({ role: "gridcell", selected: isSelected(date) }))
    const dayPart = p.part(layout, (b, date: DateTime.Utc, unavailable: boolean, gridMonth: DateTime.Utc) => {
      const state = stateOf(date, gridMonth)
      const key = dateKey(date)
      const el = b.style({
        // A copy of a day another grid shows gets an id of its own.
        id: isCopy(context, gridMonth, date) ? id("copy", key) : id("day", key),
        role: "button",
        label: DateTime.formatIntl(date, fullDate),
        // An unavailable day stays focusable and reads as disabled.
        disabled: state.disabled || unavailable,
        focusable: !state.disabled,
        tabStop: !state.disabled && tabStop !== null && sameDay(date, tabStop)
      }).focused(state.focused)
      return state.disabled ? el : el
        .on("press", CalendarMessage.ClickedDay({ date, unavailable }))
        .on("focus", CalendarMessage.FocusedDay({ date }))
        .on("blur", CalendarMessage.BlurredDay())
        .on("keydown", (k) => {
          if (k.alt || k.ctrl || k.meta) return undefined
          const move = gridKeyOf(logicalKey(k.key, rightToLeft(p.reads.provider)), k.shift)
          return move === undefined ? undefined : CalendarMessage.PressedKey({ move })
        }, { preventDefault: true })
    })
    const cell = View.wrapPart(cellPart, <B extends Keyable<LayoutTag>>(
      { date, element }: { readonly element: B; readonly date: DateTime.DateTime }
    ): ReturnType<B["attr"]> => {
      const day = toDay(date)
      return cellPart(element.key(dateKey(day)) as B, day)
    })
    const monthParts = (index: number) => {
      const month = addMonths(monthStart, index)
      const headingId = id("heading", String(index))
      return {
        month,
        title: formatMonthTitle(month, props.locale),
        weeks: weeksOfMonth(month, weekStartsOn),
        /** The look of `date` in this month's grid. */
        dayState: (date: DateTime.DateTime): CalendarDayState => stateOf(toDay(date), month),
        heading: p.part(heading, (b) => b.style({ id: headingId, role: "heading" })),
        grid: p.part(layout, (b) =>
          b.style({ id: id("grid", String(index)), role: "grid", labelledBy: headingId, focusGroup: true, disabled, readOnly })),
        cell,
        day: View.wrapPart(dayPart, <B extends Keyable<LayoutTag>>(
          { date, element, unavailable }: { readonly element: B; readonly date: DateTime.DateTime; readonly unavailable?: boolean | undefined }
        ): ReturnType<B["attr"]> => {
          const day = toDay(date)
          return dayPart(element.key(dateKey(day)) as B, day, unavailable === true, month)
        })
      }
    }
    const months: readonly [ReturnType<typeof monthParts>, ...Array<ReturnType<typeof monthParts>>] = [
      monthParts(0),
      ...Array.from({ length: context.months - 1 }, (_, i) => monthParts(i + 1))
    ]
    return {
      months,
      weekdays,
      /** The day Tab lands on, or `null` when no shown day can take focus. */
      tabStop,
      root: p.part(layout, (b) => b),
      previous: step(-1, "Previous month"),
      next: step(1, "Next month"),
      /** A row of a grid: the weekday names or a week, as `<tr>` is in the DOM. */
      row: p.part(layout, (b) => b.style({ role: "row" })),
      weekday: View.wrapPart(weekdayPart, <B extends View.PartTarget<HeadingTag>>(
        { element, index }: { readonly element: B; readonly index: number }
      ): ReturnType<B["attr"]> => weekdayPart(element, index))
    }
  }
})
