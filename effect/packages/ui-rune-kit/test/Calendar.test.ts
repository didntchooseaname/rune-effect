import { describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay, RuneTest } from "@effect/ui-rune/testing"
import { DateTime, Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Calendar } from "../src/Calendar.ts"
import { RangeCalendar } from "../src/RangeCalendar.ts"

const at = (iso: string) => DateTime.makeUnsafe(`${iso}T00:00:00Z`)
const iso = (date: DateTime.Utc) => DateTime.formatIsoDateUtc(date)
const key = (k: string, mods: { readonly shift?: boolean } = {}) => ({ key: k, shift: false, alt: false, ctrl: false, meta: false, mod: false, ...mods })

const Range = Schema.Struct({ start: Schema.DateTimeUtc, end: Schema.DateTimeUtc })

const Msg = UiSchema.TaggedEnum({
  Picked: { date: Schema.DateTimeUtc },
  Month: { month: Schema.DateTimeUtc },
  PickedRange: { start: Schema.DateTimeUtc, end: Schema.DateTimeUtc },
  RangeMonth: { month: Schema.DateTimeUtc }
})

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({
    months: Schema.Number,
    value: Schema.NullOr(Schema.DateTimeUtc),
    min: Schema.optional(Schema.DateTimeUtc),
    max: Schema.optional(Schema.DateTimeUtc),
    readOnly: Schema.optional(Schema.Boolean),
    keepMonth: Schema.optional(Schema.Boolean)
  }),
  model: Schema.Struct({
    date: Schema.NullOr(Schema.DateTimeUtc),
    month: Schema.DateTimeUtc,
    range: Schema.NullOr(Range),
    rangeMonth: Schema.DateTimeUtc,
    requested: Schema.Array(Schema.String)
  }),
  message: Msg
}).make({
  init: ({ props }) => ({ date: props.value, month: at("2026-11-01"), range: null, rangeMonth: at("2026-11-01"), requested: [] }),
  update: {
    Picked: ($, { date }) => $.evolve({ date: () => date }),
    Month: ($, { month }) =>
      $.evolve({ requested: (r) => [...r, iso(month)], month: (m) => ($.props.keepMonth === true ? m : month) }),
    PickedRange: ($, { end, start }) => $.evolve({ range: () => ({ start, end }) }),
    RangeMonth: ($, { month }) => $.evolve({ rangeMonth: () => month })
  },
  view: (h, model) =>
    h.col.children(
      Calendar(h, {
        props: {
          value: model.date,
          month: model.month,
          months: h.props.months,
          today: at("2026-11-26"),
          locale: "en-US",
          id: "cal",
          ...(h.props.min === undefined ? {} : { min: h.props.min }),
          ...(h.props.max === undefined ? {} : { max: h.props.max }),
          ...(h.props.readOnly === undefined ? {} : { readOnly: h.props.readOnly })
        },
        onEmit: { Picked: ({ date }) => Msg.Picked({ date }), RequestedMonth: ({ month }) => Msg.Month({ month }) },
        view: (calendar) =>
          calendar.root(h.col).children(
            calendar.previous(h.row.style({ id: "cal-prev" })),
            calendar.next(h.row.style({ id: "cal-next", label: "Later" })),
            ...calendar.months.map((month, m) =>
              h.col.children(
                month.heading(h.text).children(month.title),
                month.grid(h.col).children(
                  calendar.row(h.row.style({ id: `cal-head-${m}` })).children(
                    ...calendar.weekdays.map((day, index) => calendar.weekday({ element: h.text.style({ id: `cal-wd-${m}-${index}` }), index }).children(day.short))
                  ),
                  ...month.weeks.map((week) =>
                    calendar.row(h.row).children(
                      ...week.map((date) =>
                        month.cell({ element: h.view.style({ id: `cal-cell-${m}-${iso(date)}` }), date }).children(
                          month.day({ element: h.view, date, unavailable: iso(date) === "2026-11-18" }).children(
                            h.text(String(DateTime.getPartUtc(date, "day")))
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
          )
      }),
      RangeCalendar(h, {
        props: { value: model.range, month: model.rangeMonth, today: at("2026-11-26"), locale: "en-US", id: "rc" },
        onEmit: { Picked: ({ end, start }) => Msg.PickedRange({ start, end }), RequestedMonth: ({ month }) => Msg.RangeMonth({ month }) },
        view: (range) => {
          const [month] = range.months
          return range.root(h.col).children(
            month.grid(h.col).children(
              ...month.weeks.map((week) =>
                range.row(h.row).children(
                  ...week.map((date) => {
                    const state = month.dayState(date)
                    return month.cell({ element: h.view.style({ id: `rc-cell-${iso(date)}` }), date }).children(
                      month.day({
                        element: h.view.style({
                          ...(state.inRange ? { fill: "accent" } : {}),
                          ...(state.rangeStart ? { borderWidth: 1 } : {}),
                          ...(state.rangeEnd ? { radius: 4 } : {})
                        }),
                        date
                      })
                    )
                  })
                )
              )
            )
          )
        }
      }),
      h.text.style({ id: "state" }).children(
        JSON.stringify({
          date: model.date === null ? null : iso(model.date),
          month: iso(model.month),
          range: model.range === null ? null : [iso(model.range.start), iso(model.range.end)],
          requested: model.requested
        })
      )
    )
})

type Harness = RuneTest.Harness<any, any>
const state = (t: Harness) => JSON.parse(t.text("state")!)
const day = (d: string) => `cal-day-${d}`
const focusOn = (t: Harness, d: string) => t.emitTo(t.find(day(d))!, "focus")
const press = (t: Harness, d: string, k: string, mods?: { readonly shift?: boolean }) => t.emitTo(t.find(day(d))!, "keydown", key(k, mods))

describe("Calendar", () => {
  it.effect("draws a labelled grid with weekday names, the selection, today and its Tab stop", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: at("2026-11-15") })
      expect(t.text("cal-heading-0")).toBe("November 2026")
      expect(t.prop("cal-heading-0", "role")).toBe("heading")
      expect(t.prop("cal-grid-0", "role")).toBe("grid")
      expect(t.prop("cal-grid-0", "focusGroup")).toBe(true)
      expect(t.prop("cal-grid-0", "labelledBy")).toBe("cal-heading-0")
      expect(t.prop("cal-head-0", "role")).toBe("row")
      expect(t.text("cal-wd-0-0")).toBe("Sun")
      expect(t.prop("cal-wd-0-0", "label")).toBe("Sunday")
      expect(t.prop(day("2026-11-26"), "label")).toBe("Thursday, November 26, 2026")
      expect(t.prop(day("2026-11-26"), "role")).toBe("button")
      expect(t.prop("cal-cell-0-2026-11-15", "role")).toBe("gridcell")
      expect(t.prop("cal-cell-0-2026-11-15", "selected")).toBe(true)
      expect(t.prop("cal-cell-0-2026-11-16", "selected")).toBe(false)
      expect(t.prop(day("2026-11-15"), "tabStop")).toBe(true)
      expect(t.prop(day("2026-11-26"), "tabStop")).toBe(false)
      expect(t.prop(day("2026-12-05"), "focusable")).toBe(true)
      expect(t.prop("cal-prev", "label")).toBe("Previous month")
      expect(t.prop("cal-next", "label")).toBe("Later")
    }).pipe(Effect.scoped))

  it.effect("puts the Tab stop on today without a value, and picks the pressed day", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: null })
      expect(t.prop(day("2026-11-26"), "tabStop")).toBe(true)
      yield* t.press(day("2026-11-20"))
      expect(state(t).date).toBe("2026-11-20")
      expect(t.prop("cal-cell-0-2026-11-20", "selected")).toBe(true)
      expect(t.prop(day("2026-11-20"), "tabStop")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("clamps to min and max, disables the days outside them and skips unavailable days' picks", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: null, min: at("2026-11-10"), max: at("2026-11-20") })
      expect(t.prop(day("2026-11-05"), "disabled")).toBe(true)
      expect(t.prop(day("2026-11-05"), "focusable")).toBe(false)
      expect(t.prop(day("2026-11-21"), "disabled")).toBe(true)
      expect(t.prop("cal-prev", "disabled")).toBe(true)
      expect(t.prop("cal-next", "disabled")).toBe(true)
      expect(t.prop(day("2026-11-10"), "tabStop")).toBe(true)
      yield* t.press(day("2026-11-05"))
      expect(state(t).date).toBe(null)
      expect(t.prop(day("2026-11-18"), "disabled")).toBe(true)
      expect(t.prop(day("2026-11-18"), "focusable")).toBe(true)
      yield* t.press(day("2026-11-18"))
      expect(state(t).date).toBe(null)
      yield* focusOn(t, "2026-11-19")
      yield* press(t, "2026-11-19", "ArrowRight")
      yield* press(t, "2026-11-20", "ArrowRight")
      expect(t.prop(day("2026-11-20"), "focused")).toBe(true)
      yield* press(t, "2026-11-20", "PageDown")
      expect(t.prop(day("2026-11-20"), "focused")).toBe(true)
      expect(state(t).requested).toEqual([])
      yield* press(t, "2026-11-20", "ArrowUp")
      yield* press(t, "2026-11-13", "ArrowUp")
      expect(t.prop(day("2026-11-10"), "focused")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("steps months with previous and next and announces the new title", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: null })
      yield* t.press("cal-next")
      expect(state(t).month).toBe("2026-12-01")
      expect(t.text("cal-heading-0")).toBe("December 2026")
      expect(t.ops.filter((o) => o[0] === "announce")).toContainEqual(["announce", "December 2026", false])
      yield* t.press("cal-prev")
      yield* t.press("cal-prev")
      expect(state(t).month).toBe("2026-10-01")
    }).pipe(Effect.scoped))

  it.effect("browses but never picks while read-only", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: null, readOnly: true })
      expect(t.prop("cal-grid-0", "readOnly")).toBe(true)
      yield* t.press(day("2026-11-20"))
      expect(state(t).date).toBe(null)
      yield* focusOn(t, "2026-11-20")
      yield* press(t, "2026-11-20", "ArrowRight")
      expect(t.prop(day("2026-11-21"), "focused")).toBe(true)
    }).pipe(Effect.scoped))
})

describe("RangeCalendar", () => {
  const rcDay = (d: string) => `rc-day-${d}`
  it.effect("anchors on the first press, previews on hover and picks the range in order", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: null })
      yield* t.press(rcDay("2026-11-20"))
      expect(t.prop(rcDay("2026-11-20"), "fill")).toBe("accent")
      yield* t.emitTo(t.find(rcDay("2026-11-12"))!, "hover", { inside: true })
      expect(t.prop(rcDay("2026-11-15"), "fill")).toBe("accent")
      expect(t.prop(rcDay("2026-11-12"), "borderWidth")).toBe(1)
      expect(t.prop(rcDay("2026-11-20"), "radius")).toBe(4)
      expect(t.prop(rcDay("2026-11-21"), "fill")).toBeUndefined()
      expect(t.prop("rc-cell-2026-11-15", "selected")).toBe(false)
      yield* t.press(rcDay("2026-11-12"))
      expect(state(t).range).toEqual(["2026-11-12", "2026-11-20"])
      expect(t.prop("rc-cell-2026-11-12", "selected")).toBe(true)
      expect(t.prop("rc-cell-2026-11-15", "selected")).toBe(true)
      expect(t.prop("rc-cell-2026-11-20", "selected")).toBe(true)
      expect(t.prop("rc-cell-2026-11-21", "selected")).toBe(false)
      expect(t.prop(rcDay("2026-11-15"), "fill")).toBe("accent")
    }).pipe(Effect.scoped))

  it.effect("picks one day when the anchor is pressed again, and Escape drops the anchor", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { months: 1, value: null })
      yield* t.press(rcDay("2026-11-03"))
      yield* t.emitTo(t.find(rcDay("2026-11-05"))!, "focus")
      expect(t.prop(rcDay("2026-11-04"), "fill")).toBe("accent")
      yield* t.emitTo(t.find(rcDay("2026-11-05"))!, "keydown", key("Escape"))
      expect(t.prop(rcDay("2026-11-04"), "fill")).toBeUndefined()
      expect(state(t).range).toBe(null)
      yield* t.press(rcDay("2026-11-07"))
      yield* t.press(rcDay("2026-11-07"))
      expect(state(t).range).toEqual(["2026-11-07", "2026-11-07"])
    }).pipe(Effect.scoped))
})

// Focus follows the days' `focused` props here, and keys go to the focused day.
layer(TestHost.layer(), { buildPerTest: true })("Calendar keyboard", (it) => {
  const on = (d: string) => RuneLocator.id(`cal-day-${d}`)
  const heading = RuneLocator.id("cal-heading-0")
  const requested = RuneLocator.id("state")

  it.effect("moves focus with the arrows, Home, End, PageUp and PageDown, and Space picks", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { months: 1, value: null })
      yield* play.focus(on("2026-11-18"))
      yield* play.pressKey("ArrowRight")
      yield* play.expect(on("2026-11-19")).toBeFocused()
      yield* play.pressKey("ArrowDown")
      yield* play.expect(on("2026-11-26")).toBeFocused()
      yield* play.pressKey("ArrowLeft")
      yield* play.pressKey("ArrowUp")
      yield* play.expect(on("2026-11-18")).toBeFocused()
      yield* play.pressKey("Home")
      yield* play.expect(on("2026-11-15")).toBeFocused()
      yield* play.pressKey("End")
      yield* play.expect(on("2026-11-21")).toBeFocused()
      yield* play.pressKey("PageDown")
      yield* play.expect(heading).toHaveText("December 2026")
      yield* play.expect(on("2026-12-21")).toBeFocused()
      yield* play.pressKey("PageUp")
      yield* play.expect(on("2026-11-21")).toBeFocused()
      yield* play.pressKey("PageDown", { shift: true })
      yield* play.expect(heading).toHaveText("November 2027")
      yield* play.expect(on("2027-11-21")).toBeFocused()
      yield* play.expect(RuneLocator.id("cal-cell-0-2027-11-21")).toBeSelected(false)
      yield* play.pressKey(" ")
      yield* play.expect(RuneLocator.id("cal-cell-0-2027-11-21")).toBeSelected()
      yield* play.expect(on("2027-11-21")).toBeFocused()
      expect(play.calls.filter((c) => c[0] === "announce")).toEqual([])
    }))

  it.effect("keeps focus where it was when the consumer keeps the month", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { months: 1, value: null, keepMonth: true })
      yield* play.click(on("2026-11-30"))
      yield* play.expect(on("2026-11-30")).toBeFocused()
      yield* play.pressKey("ArrowRight")
      yield* play.expect(requested).toHaveText(/"requested":\["2026-12-01"\]/)
      yield* play.expect(heading).toHaveText("November 2026")
      yield* play.expect(on("2026-11-30")).toBeFocused()
    }))

  it.effect("moves between several months without a request, and past them with one", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { months: 2, value: null })
      yield* play.expect(RuneLocator.id("cal-heading-1")).toHaveText("December 2026")
      yield* play.expect(RuneLocator.id("cal-copy-2026-12-01")).toBeDisabled()
      yield* play.focus(on("2026-11-30"))
      yield* play.pressKey("ArrowRight")
      yield* play.expect(on("2026-12-01")).toBeFocused()
      yield* play.expect(requested).toHaveText(/"requested":\[\]/)
      yield* play.pressKey("PageDown")
      yield* play.expect(requested).toHaveText(/"requested":\["2026-12-01"\]/)
      yield* play.expect(on("2027-01-01")).toBeFocused()
    }))

  it.effect("moves a RangeCalendar's focus the same way and Escape drops its anchor", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { months: 1, value: null })
      const range = (d: string) => RuneLocator.id(`rc-day-${d}`)
      yield* play.click(range("2026-11-10"))
      yield* play.pressKey("ArrowDown")
      yield* play.expect(range("2026-11-17")).toBeFocused()
      yield* play.expect(range("2026-11-14")).toHaveProp("fill", "accent")
      yield* play.pressKey("Escape")
      yield* play.expect(range("2026-11-14")).toHaveProp("fill", undefined)
      yield* play.expect(range("2026-11-17")).toBeFocused()
    }))
})
