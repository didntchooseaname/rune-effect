import { DateTime, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Calendar, type CalendarDayState, DateField, DatePicker, RangeCalendar, type RangeCalendarDayState, TimeField, TimeOfDay } from "@effect/ui-rune-kit"
import { button, card, icon } from "./ui.ts"

// A fixed day keeps the page, and its tests, the same on every run.
const today = DateTime.makeUnsafe("2026-12-01T00:00:00Z")
const firstMonth = DateTime.makeUnsafe("2026-12-01T00:00:00Z")
const holiday = "2026-12-25"
const locale = "en-US"

const Stay = Schema.Struct({ start: Schema.DateTimeUtc, end: Schema.DateTimeUtc })

const DatesMessage = UiSchema.TaggedEnum({
  PickedCalendar: { date: Schema.DateTimeUtc },
  RequestedMonthCalendar: { month: Schema.DateTimeUtc },
  PickedStayRangeCalendar: { start: Schema.DateTimeUtc, end: Schema.DateTimeUtc },
  RequestedMonthStayRangeCalendar: { month: Schema.DateTimeUtc },
  CommittedDueDateField: { date: Schema.NullOr(Schema.DateTimeUtc) },
  CommittedStartTimeField: { time: Schema.NullOr(TimeOfDay) },
  PickedTripDatePicker: { date: Schema.NullOr(Schema.DateTimeUtc) },
  RequestedOpenTripDatePicker: {},
  RequestedCloseTripDatePicker: {},
  RequestedMonthTripDatePicker: { month: Schema.DateTimeUtc }
})

const iso = (date: DateTime.Utc | null) => (date === null ? "none" : DateTime.formatIsoDateUtc(date))
const dayNumber = (date: DateTime.Utc) => String(DateTime.getPartUtc(date, "day"))

const dayLook = (state: CalendarDayState) => ({
  w: 30,
  h: 30,
  radius: 15,
  center: true,
  hover: "hover",
  ...(state.selected ? { fill: "accent" } : {}),
  ...(state.today && !state.selected ? { border: "accent" } : {}),
  ...(state.disabled ? { opacity: 0.35 } : {})
}) as const

const rangeLook = (state: RangeCalendarDayState) => ({
  ...dayLook({ ...state, selected: false }),
  ...(state.inRange ? { fill: "press" } : {}),
  ...(state.rangeStart || state.rangeEnd ? { fill: "accent" } : {})
}) as const

const dayText = <Msg>(h: Rune.H<Msg>, on: boolean, outside: boolean) =>
  h.text.style({ size: 12, ...(on ? { color: "white" } : outside ? { color: "text-secondary" } : {}) })

const field = { px: 8, py: 6, radius: 8, border: "separator", fill: "bg", w: 150 } as const
const state = <Msg>(h: Rune.H<Msg>, id: string, text: string) => h.text.style({ id, size: 11, color: "text-secondary" }).children(text)

export const Dates = Rune.component({
  name: "Dates",
  model: Schema.Struct({
    date: Schema.NullOr(Schema.DateTimeUtc),
    month: Schema.DateTimeUtc,
    stay: Schema.NullOr(Stay),
    stayMonth: Schema.DateTimeUtc,
    due: Schema.NullOr(Schema.DateTimeUtc),
    start: Schema.NullOr(TimeOfDay),
    trip: Schema.NullOr(Schema.DateTimeUtc),
    tripOpen: Schema.Boolean,
    tripMonth: Schema.DateTimeUtc
  }),
  message: DatesMessage
}).make({
  init: () => ({
    date: null,
    month: firstMonth,
    stay: null,
    stayMonth: firstMonth,
    due: DateTime.makeUnsafe("2026-12-18T00:00:00Z"),
    start: TimeOfDay.make("09:30"),
    trip: null,
    tripOpen: false,
    tripMonth: firstMonth
  }),
  update: {
    PickedCalendar: ($, { date }) => $.evolve({ date: () => date }),
    RequestedMonthCalendar: ($, { month }) => $.evolve({ month: () => month }),
    PickedStayRangeCalendar: ($, { end, start }) => $.evolve({ stay: () => ({ start, end }) }),
    RequestedMonthStayRangeCalendar: ($, { month }) => $.evolve({ stayMonth: () => month }),
    CommittedDueDateField: ($, { date }) => $.evolve({ due: () => date }),
    CommittedStartTimeField: ($, { time }) => $.evolve({ start: () => time }),
    PickedTripDatePicker: ($, { date }) => $.evolve({ trip: () => date }),
    RequestedOpenTripDatePicker: ($) => $.evolve({ tripOpen: () => true }),
    RequestedCloseTripDatePicker: ($) => $.evolve({ tripOpen: () => false }),
    RequestedMonthTripDatePicker: ($, { month }) => $.evolve({ tripMonth: () => month })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "CALENDAR").children(
        Calendar(h, {
          props: { value: model.date, month: model.month, today, locale, id: "cal" },
          onEmit: {
            Picked: ({ date }) => DatesMessage.PickedCalendar({ date }),
            RequestedMonth: ({ month }) => DatesMessage.RequestedMonthCalendar({ month })
          },
          view: (calendar) => {
            const [month] = calendar.months
            return calendar.root(h.col.style({ gap: 6, w: 222 })).children(
              h.row.style({ align: "center", gap: 6 }).children(
                calendar.previous(button(h, "cal-prev").style({ px: 8 })).children(icon(h, "left")),
                month.heading(h.text.style({ grow: 1, weight: "semibold", textAlign: "center" })).children(month.title),
                calendar.next(button(h, "cal-next").style({ px: 8 })).children(icon(h, "right"))
              ),
              month.grid(h.col.style({ gap: 2 })).children(
                calendar.row(h.row.style({ gap: 2 })).children(
                  ...calendar.weekdays.map((day, index) =>
                    calendar.weekday({ element: h.text.style({ w: 30, size: 11, color: "text-secondary", textAlign: "center" }), index }).children(day.short.slice(0, 2))
                  )
                ),
                ...month.weeks.map((week) =>
                  calendar.row(h.row.style({ gap: 2 })).children(
                    ...week.map((date) => {
                      const look = month.dayState(date)
                      return month.cell({ element: h.view.style({ radius: 15 }), date }).children(
                        month.day({
                          element: h.view.style({ ...dayLook(look), ...(iso(date) === holiday ? { opacity: 0.35 } : {}) }),
                          date,
                          unavailable: iso(date) === holiday
                        }).children(
                          dayText(h, look.selected, look.outsideMonth).children(dayNumber(date))
                        )
                      )
                    })
                  )
                )
              )
            )
          }
        }),
        state(h, "cal-state", `Picked: ${iso(model.date)}`)
      ),
      card(h, "RANGE").children(
        RangeCalendar(h, {
          props: { value: model.stay, month: model.stayMonth, today, locale, id: "stay" },
          onEmit: {
            Picked: ({ end, start }) => DatesMessage.PickedStayRangeCalendar({ start, end }),
            RequestedMonth: ({ month }) => DatesMessage.RequestedMonthStayRangeCalendar({ month })
          },
          view: (range) => {
            const [month] = range.months
            return range.root(h.col.style({ gap: 6, w: 222 })).children(
              h.row.style({ align: "center", gap: 6 }).children(
                range.previous(button(h, "stay-prev").style({ px: 8 })).children(icon(h, "left")),
                month.heading(h.text.style({ grow: 1, weight: "semibold", textAlign: "center" })).children(month.title),
                range.next(button(h, "stay-next").style({ px: 8 })).children(icon(h, "right"))
              ),
              month.grid(h.col.style({ gap: 2 })).children(
                ...month.weeks.map((week) =>
                  range.row(h.row.style({ gap: 2 })).children(
                    ...week.map((date) => {
                      const look = month.dayState(date)
                      return month.cell({ element: h.view.style({ radius: 15 }), date }).children(
                        month.day({ element: h.view.style(rangeLook(look)), date }).children(
                          dayText(h, look.rangeStart || look.rangeEnd, look.outsideMonth).children(dayNumber(date))
                        )
                      )
                    })
                  )
                )
              )
            )
          }
        }),
        state(h, "stay-state", model.stay === null ? "Stay: none" : `Stay: ${iso(model.stay.start)} to ${iso(model.stay.end)}`)
      ),
      card(h, "FIELDS").children(
        h.row.style({ gap: 10, align: "center" }).children(
          DateField(h, {
            props: { value: model.due, locale },
            onEmit: { Committed: ({ date }) => DatesMessage.CommittedDueDateField({ date }) },
            view: (dateField) =>
              h.col.style({ gap: 4 }).children(
                h.text("Due"),
                dateField.input(h.input.style({ ...field, id: "due", label: "Due", placeholder: dateField.pattern }))
              )
          }),
          TimeField(h, {
            props: { value: model.start, locale },
            onEmit: { Committed: ({ time }) => DatesMessage.CommittedStartTimeField({ time }) },
            view: (timeField) =>
              h.col.style({ gap: 4 }).children(
                h.text("Starts at"),
                timeField.input(h.input.style({ ...field, id: "start", label: "Starts at", placeholder: timeField.pattern }))
              )
          })
        ),
        state(h, "fields-state", `Due ${iso(model.due)} at ${model.start ?? "no time"}`)
      ),
      card(h, "DATE PICKER").children(
        DatePicker(h, {
          props: { value: model.trip, open: model.tripOpen, month: model.tripMonth, today, locale, id: "trip" },
          onEmit: {
            Picked: ({ date }) => DatesMessage.PickedTripDatePicker({ date }),
            RequestedOpen: () => DatesMessage.RequestedOpenTripDatePicker(),
            RequestedClose: () => DatesMessage.RequestedCloseTripDatePicker(),
            RequestedMonth: ({ month }) => DatesMessage.RequestedMonthTripDatePicker({ month })
          },
          view: (picker) => {
            const [month] = picker.months
            return h.col.style({ gap: 4 }).children(
              h.text("Departure"),
              h.row.style({ gap: 4, align: "center" }).children(
                picker.input(h.input.style({ ...field, id: "trip-date", label: "Departure", placeholder: picker.pattern })),
                picker.trigger(button(h, "trip-trigger")).children(h.text("Choose"))
              ),
              picker.open &&
                picker.positioner(h.col.style({ id: "trip-positioner" })).children(
                  picker.popup(h.col.style({ label: "Departure", pad: 10, gap: 6, radius: 10, fill: "card", border: "card-border" })).children(
                    picker.root(h.col.style({ gap: 6, w: 222 })).children(
                      h.row.style({ align: "center", gap: 6 }).children(
                        picker.previous(button(h, "trip-prev").style({ px: 8 })).children(icon(h, "left")),
                        month.heading(h.text.style({ grow: 1, weight: "semibold", textAlign: "center" })).children(month.title),
                        picker.next(button(h, "trip-next").style({ px: 8 })).children(icon(h, "right"))
                      ),
                      month.grid(h.col.style({ gap: 2 })).children(
                        ...month.weeks.map((week) =>
                          picker.row(h.row.style({ gap: 2 })).children(
                            ...week.map((date) => {
                              const look = month.dayState(date)
                              return month.cell({ element: h.view.style({ radius: 15 }), date }).children(
                                month.day({ element: h.view.style(dayLook(look)), date }).children(
                                  dayText(h, look.selected, look.outsideMonth).children(dayNumber(date))
                                )
                              )
                            })
                          )
                        )
                      )
                    )
                  )
                )
            )
          }
        }),
        state(h, "trip-state", `Departure: ${iso(model.trip)}`)
      )
    )
})
