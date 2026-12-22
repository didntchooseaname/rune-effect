import { Rune, RuneCommand } from "@effect/ui-rune"
import * as DateTime from "effect/DateTime"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Command from "effect/ui/Command"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import { Calendar } from "./Calendar.ts"
import { DateField } from "./DateField.ts"
import {
  CalendarDate,
  CalendarGridPropsFields,
  inWindow,
  isOutOfRange,
  monthCount,
  normalizeOptional,
  sameDay,
  startOfMonth,
  toDay
} from "./internal/calendar.ts"
import { PopupAlign, PopupSide } from "./internal/listbox.ts"
import { idOf, layout, type LayoutTag, ownId, reading } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const DatePickerProps = Schema.Struct({
  value: Schema.NullOr(CalendarDate),
  open: Schema.Boolean,
  ...CalendarGridPropsFields,
  required: Schema.optional(Schema.Boolean),
  customValidity: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String),
  side: Schema.optional(PopupSide),
  align: Schema.optional(PopupAlign),
  sideOffset: Schema.optional(Schema.Number)
})
export type DatePickerProps = typeof DatePickerProps.Type

export const DatePickerChangeReason = Schema.Literals(["trigger-press", "escape-key", "outside-press", "focus-out", "day-press"])
export type DatePickerChangeReason = typeof DatePickerChangeReason.Type

export const DatePickerEvents = UiSchema.TaggedEnum({
  Picked: { date: Schema.NullOr(Schema.DateTimeUtc) },
  RequestedOpen: { reason: DatePickerChangeReason },
  RequestedClose: { reason: DatePickerChangeReason },
  RequestedMonth: { month: Schema.DateTimeUtc }
})
export type DatePickerEvents = typeof DatePickerEvents.Type

const DatePickerModel = Schema.Struct({
  // Set as the popup opens, until its Tab-stop day takes focus.
  focusOnOpen: Schema.Boolean,
  // Focus is on a day or a month button of the popup.
  popupFocused: Schema.Boolean,
  // An outside press closed the popup: the same press may land on the trigger next.
  dismissed: Schema.Boolean
})

const DatePickerMessage = UiSchema.TaggedEnum({
  CommittedDateField: { date: Schema.NullOr(Schema.DateTimeUtc) },
  PickedCalendar: { date: Schema.DateTimeUtc },
  RequestedCalendarMonth: { month: Schema.DateTimeUtc },
  ClickedTrigger: {},
  EnteredTrigger: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  Opened: {},
  FocusedPopup: {},
  BlurredPopup: {}
})

const triggerRef = Rune.ref("date-picker-trigger")
const returnFocus = Command.asNoop(RuneCommand.Focus.make({ ref: triggerRef }))
const opened = Subscription.make("opened", Stream.make(DatePickerMessage.Opened()))

const ownLabel = (b: object): string | undefined => {
  const label = (b as { readonly elementProps?: Readonly<Record<string, unknown>> }).elementProps?.label
  return typeof label === "string" ? label : undefined
}

type Keyable<Tag extends string> = View.PartTarget<Tag> & { readonly key: (key: string) => Keyable<Tag> }

/**
 * A `DateField` with a `Calendar` in a popup anchored to the input. The consumer owns `value`,
 * `open` and `month`. The trigger asks to open and close the popup; opening focuses the
 * calendar's Tab-stop day. A day press asks for the date and then to close, Escape and a press
 * outside the popup ask to close, and focus that was in the popup goes back to the trigger.
 * A typed date outside `min` and `max` asks for nothing, and the input reverts. The input is
 * the form control, checked as a `DateField` is.
 */
export const DatePicker = Rune.component({
  name: "DatePicker",
  props: DatePickerProps,
  model: DatePickerModel,
  message: DatePickerMessage,
  events: DatePickerEvents
}).make({
  init: () => ({ focusOnOpen: false, popupFocused: false, dismissed: false }),
  update: ($, message) => {
    const props = $.props
    const pick = (date: DateTime.Utc | null) => {
      const picked = $.emit(DatePickerEvents.Picked({ date }))
      return date === null || inWindow({ monthStart: startOfMonth(props.month), months: monthCount(props.months) }, date)
        ? picked
        : picked.emit(DatePickerEvents.RequestedMonth({ month: startOfMonth(date) }))
    }
    const close = (reason: DatePickerChangeReason) => {
      const closing = { ...$.model, focusOnOpen: false, popupFocused: false }
      const asked = $.set(closing).emit(DatePickerEvents.RequestedClose({ reason }))
      return $.model.popupFocused ? asked.run(returnFocus) : asked
    }
    return DatePickerMessage.match(message, {
      CommittedDateField: ({ date }) =>
        date !== null && isOutOfRange(date, normalizeOptional(props.min), normalizeOptional(props.max)) ? $.model : pick(date),
      PickedCalendar: ({ date }) => {
        const closing = { ...$.model, focusOnOpen: false, popupFocused: false }
        const asked = pick(date).set(closing).emit(DatePickerEvents.RequestedClose({ reason: "day-press" }))
        return $.model.popupFocused ? asked.run(returnFocus) : asked
      },
      RequestedCalendarMonth: ({ month }) => $.emit(DatePickerEvents.RequestedMonth({ month })),
      ClickedTrigger: () => {
        if ($.model.dismissed) return $.set({ ...$.model, dismissed: false })
        if (props.disabled === true) return $.model
        return props.open
          ? close("trigger-press")
          : $.emit(DatePickerEvents.RequestedOpen({ reason: "trigger-press" }))
      },
      EnteredTrigger: () => ($.model.dismissed ? $.set({ ...$.model, dismissed: false }) : $.model),
      Dismissed: ({ reason }) => {
        if (!props.open || props.disabled === true) return $.model
        return reason === "escape"
          ? close("escape-key")
          : $.set({ ...$.model, focusOnOpen: false, popupFocused: false, dismissed: true })
            .emit(DatePickerEvents.RequestedClose({ reason: "outside-press" }))
      },
      Opened: () => ($.model.focusOnOpen ? $.model : $.set({ ...$.model, focusOnOpen: true })),
      FocusedPopup: () => $.set({ ...$.model, focusOnOpen: false, popupFocused: true }),
      BlurredPopup: () => ($.model.popupFocused ? $.set({ ...$.model, popupFocused: false }) : $.model)
    })
  },
  subscriptions: ({ props }) => [props.open && opened],
  parts: (p, model) => {
    const props = p.props
    const open = props.open
    const disabled = props.disabled === true
    const id = idOf(p)
    const popupId = id("popup")
    let inputId = id("input")
    const side = props.side ?? "bottom"
    const align = props.align ?? "start"
    const trigger = reading(
      p.part(layout, (b, label: string) => {
        const el = b.style({
          role: "button",
          label,
          hasPopup: "dialog",
          expanded: open,
          disabled,
          focusable: !disabled,
          ...(open ? { controls: popupId } : {})
        }).ref(triggerRef)
        return disabled ? el : el
          .on("press", DatePickerMessage.ClickedTrigger())
          .on("hover", (h) => (h.inside ? DatePickerMessage.EnteredTrigger() : undefined))
      }),
      (b) => ownLabel(b) ?? "Choose date"
    )
    const positioner = p.part(layout, (b) =>
      b.style({
        layer: true,
        anchor: inputId,
        side,
        anchorAlign: align,
        anchorGap: props.sideOffset ?? 4,
        anchorFit: true
      }).on("dismiss", (d) => DatePickerMessage.Dismissed({ reason: d.reason })))
    const popup = p.part(layout, (b) => b.style({ id: popupId, role: "dialog", ...Motion.drops }))
    const inputPart = reading(p.part(["input"], (b, own: string) => b.style({ id: own })), (b) => (inputId = ownId(b) ?? inputId))
    // Focus and blur in the popup, and the focus it takes as it opens.
    const tracked = p.part(layout, (b, focus: boolean) => {
      const el = b.on("focus", DatePickerMessage.FocusedPopup()).on("blur", DatePickerMessage.BlurredPopup())
      return focus ? el.focused(true) : el
    })
    return p.child(DateField, {
      props: {
        value: props.value,
        locale: props.locale,
        disabled: props.disabled,
        readOnly: props.readOnly,
        required: props.required,
        customValidity: props.customValidity,
        name: props.name,
        form: props.form
      },
      onEmit: { Committed: ({ date }) => DatePickerMessage.CommittedDateField({ date }) },
      parts: (dateField) =>
        p.child(Calendar, {
          props: {
            value: props.value,
            month: props.month,
            months: props.months,
            today: props.today,
            min: props.min,
            max: props.max,
            firstDayOfWeek: props.firstDayOfWeek,
            locale: props.locale,
            disabled: props.disabled,
            readOnly: props.readOnly,
            id: id("calendar")
          },
          onEmit: {
            Picked: ({ date }) => DatePickerMessage.PickedCalendar({ date }),
            RequestedMonth: ({ month }) => DatePickerMessage.RequestedCalendarMonth({ month })
          },
          parts: (calendar) => {
            const wrap = (month: typeof calendar.months[number]) => ({
              ...month,
              day: View.wrapPart(tracked, <B extends Keyable<LayoutTag>>(
                { date, element, unavailable }: { readonly element: B; readonly date: DateTime.DateTime; readonly unavailable?: boolean | undefined }
              ): ReturnType<B["attr"]> => {
                const day = toDay(date)
                const focus = open && model.focusOnOpen && calendar.tabStop !== null && sameDay(day, calendar.tabStop)
                return tracked(month.day({ element, date: day, unavailable }), focus)
              })
            })
            const step = (part: typeof calendar.previous) =>
              View.wrapPart(tracked, <B extends View.PartTarget<LayoutTag>>(element: B): ReturnType<B["attr"]> => tracked(part(element), false))
            const [first, ...rest] = calendar.months
            return {
              ...dateField,
              ...calendar,
              months: [wrap(first), ...rest.map(wrap)] as const,
              previous: step(calendar.previous),
              next: step(calendar.next),
              open,
              side,
              align,
              input: View.wrapPart(inputPart, <B extends View.PartTarget<"input">>(element: B): ReturnType<B["attr"]> =>
                dateField.input(inputPart(element))),
              trigger,
              positioner,
              popup
            }
          }
        })
    })
  }
})
