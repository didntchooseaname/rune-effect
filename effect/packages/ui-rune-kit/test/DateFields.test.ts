import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { DateTime, Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { DateField, formatDate, parseDate } from "../src/DateField.ts"
import { DatePicker } from "../src/DatePicker.ts"
import { formatTimeOfDay, parseTimeOfDay, TimeField, TimeOfDay } from "../src/TimeField.ts"

const at = (iso: string) => DateTime.makeUnsafe(`${iso}T00:00:00Z`)
const iso = (date: DateTime.Utc | null) => (date === null ? null : DateTime.formatIsoDateUtc(date))

const Msg = UiSchema.TaggedEnum({
  Date: { date: Schema.NullOr(Schema.DateTimeUtc) },
  Time: { time: Schema.NullOr(TimeOfDay) },
  Picked: { date: Schema.NullOr(Schema.DateTimeUtc) },
  Open: { open: Schema.Boolean, reason: Schema.String },
  Month: { month: Schema.DateTimeUtc }
})

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({
    locale: Schema.String,
    hourCycle: Schema.optional(Schema.Literals(["h12", "h23"])),
    seconds: Schema.optional(Schema.Boolean),
    readOnly: Schema.optional(Schema.Boolean),
    disabled: Schema.optional(Schema.Boolean)
  }),
  model: Schema.Struct({
    date: Schema.NullOr(Schema.DateTimeUtc),
    time: Schema.NullOr(TimeOfDay),
    picked: Schema.NullOr(Schema.DateTimeUtc),
    open: Schema.Boolean,
    month: Schema.DateTimeUtc,
    log: Schema.Array(Schema.String)
  }),
  message: Msg
}).make({
  init: () => ({
    date: at("2026-11-26"),
    time: TimeOfDay.make("14:30"),
    picked: at("2026-11-15"),
    open: false,
    month: at("2026-11-01"),
    log: []
  }),
  update: {
    Date: ($, { date }) => $.evolve({ date: () => date, log: (l) => [...l, `date ${iso(date)}`] }),
    Time: ($, { time }) => $.evolve({ time: () => time, log: (l) => [...l, `time ${time}`] }),
    Picked: ($, { date }) => $.evolve({ picked: () => date, log: (l) => [...l, `picked ${iso(date)}`] }),
    Open: ($, { open, reason }) => $.evolve({ open: () => open, log: (l) => [...l, `${open ? "open" : "close"} ${reason}`] }),
    Month: ($, { month }) => $.evolve({ month: () => month, log: (l) => [...l, `month ${iso(month)}`] })
  },
  view: (h, model) => {
    const { disabled, hourCycle, locale, readOnly, seconds } = h.props
    const shared = { locale, ...(readOnly === undefined ? {} : { readOnly }), ...(disabled === undefined ? {} : { disabled }) }
    return h.col.children(
      DateField(h, {
        props: { value: model.date, ...shared },
        onEmit: { Committed: ({ date }) => Msg.Date({ date }) },
        view: (field) => field.input(h.input.style({ id: "date", placeholder: field.pattern }))
      }),
      TimeField(h, {
        props: {
          value: model.time,
          ...shared,
          ...(hourCycle === undefined ? {} : { hourCycle }),
          ...(seconds === undefined ? {} : { seconds })
        },
        onEmit: { Committed: ({ time }) => Msg.Time({ time }) },
        view: (field) => field.input(h.input.style({ id: "time", placeholder: field.pattern }))
      }),
      DatePicker(h, {
        props: {
          value: model.picked,
          open: model.open,
          month: model.month,
          today: at("2026-11-26"),
          min: at("2026-01-01"),
          max: at("2027-12-31"),
          id: "dp",
          ...shared
        },
        onEmit: {
          Picked: ({ date }) => Msg.Picked({ date }),
          RequestedOpen: ({ reason }) => Msg.Open({ open: true, reason }),
          RequestedClose: ({ reason }) => Msg.Open({ open: false, reason }),
          RequestedMonth: ({ month }) => Msg.Month({ month })
        },
        view: (picker) =>
          h.col.children(
            h.row.children(
              picker.input(h.input.style({ id: "dp-field" })),
              picker.trigger(h.row.style({ id: "dp-trigger" })).children(h.text("Pick"))
            ),
            picker.open &&
              picker.positioner(h.col.style({ id: "dp-positioner" })).children(
                picker.popup(h.col.style({ label: "Due date" })).children(
                  picker.root(h.col).children(
                    picker.previous(h.row.style({ id: "dp-prev" })),
                    picker.next(h.row.style({ id: "dp-next" })),
                    ...picker.months.map((month) =>
                      month.grid(h.col).children(
                        ...month.weeks.map((week) =>
                          picker.row(h.row).children(
                            ...week.map((date) =>
                              month.cell({ element: h.view, date }).children(month.day({ element: h.view, date }).children(h.text(String(DateTime.getPartUtc(date, "day")))))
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
      h.text.style({ id: "state" }).children(JSON.stringify(model.log))
    )
  }
})

type Harness = RuneTest.Harness<any, any>
const log = (t: Harness): Array<string> => JSON.parse(t.text("state")!)
const blur = (t: Harness, id: string) => t.emitTo(t.find(id)!, "blur")

describe("DateField", () => {
  it.effect("shows the date in the locale's order and commits an edited part on blur", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US" })
      expect(t.prop("date", "value")).toBe("11/26/2026")
      expect(t.prop("date", "placeholder")).toBe("mm/dd/yyyy")
      yield* t.input("date", "11/27/2026")
      expect(t.prop("date", "value")).toBe("11/27/2026")
      expect(log(t)).toEqual([])
      yield* blur(t, "date")
      expect(log(t)).toEqual(["date 2026-11-27"])
      yield* t.input("date", "12/27/2026")
      yield* t.submit("date", "12/27/2026")
      yield* t.input("date", "12/27/2027")
      yield* blur(t, "date")
      expect(log(t)).toEqual(["date 2026-11-27", "date 2026-12-27", "date 2027-12-27"])
      expect(t.prop("date", "value")).toBe("12/27/2027")
    }).pipe(Effect.scoped))

  it.effect("reads ISO, keeps text that isn't a date on Enter, reverts it on blur and clears to null", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-GB" })
      expect(t.prop("date", "value")).toBe("26/11/2026")
      expect(t.prop("date", "placeholder")).toBe("dd/mm/yyyy")
      yield* t.input("date", "2026-12-25")
      yield* t.submit("date", "2026-12-25")
      expect(t.prop("date", "value")).toBe("25/12/2026")
      yield* t.input("date", "31/02/2026")
      yield* t.submit("date", "31/02/2026")
      expect(t.prop("date", "value")).toBe("31/02/2026")
      yield* blur(t, "date")
      expect(t.prop("date", "value")).toBe("25/12/2026")
      yield* t.input("date", " ")
      yield* blur(t, "date")
      expect(log(t)).toEqual(["date 2026-12-25", "date null"])
      expect(t.prop("date", "value")).toBe("")
    }).pipe(Effect.scoped))

  it.effect("commits nothing while read-only or disabled", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US", readOnly: true })
      expect(t.prop("date", "readOnly")).toBe(true)
      yield* t.input("date", "01/01/2027")
      yield* blur(t, "date")
      expect(log(t)).toEqual([])
      const d = yield* RuneTest.mount(Page, { locale: "en-US", disabled: true })
      expect(d.prop("date", "disabled")).toBe(true)
      yield* d.input("date", "01/01/2027")
      yield* blur(d, "date")
      expect(log(d)).toEqual([])
    }).pipe(Effect.scoped))

  it("formats and parses dates for a locale", () => {
    expect(formatDate(at("2026-03-04"), "de-DE")).toBe("04.03.2026")
    expect(iso(parseDate("4.3.2026", "de-DE"))).toBe("2026-03-04")
    expect(iso(parseDate("03/04/2026", "en-US"))).toBe("2026-03-04")
    expect(parseDate("02/30/2026", "en-US")).toBe(null)
    expect(parseDate("2/3/26", "en-US")).toBe(null)
    expect(formatDate(DateTime.makeUnsafe("0007-01-02T00:00:00Z"), "en-US")).toBe("01/02/0007")
  })
})

describe("TimeField", () => {
  it.effect("shows the locale's 12-hour time and commits a typed time with its period", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US" })
      expect(t.prop("time", "value")).toMatch(/^2:30\sPM$/)
      expect(t.prop("time", "placeholder")).toMatch(/^hh:mm\sam$/)
      yield* t.input("time", "9:05 am")
      yield* blur(t, "time")
      yield* t.input("time", "21:15")
      yield* t.submit("time", "21:15")
      expect(log(t)).toEqual(["time 09:05", "time 21:15"])
      expect(t.prop("time", "value")).toMatch(/^9:15\sPM$/)
      yield* t.input("time", "13:00 PM")
      yield* blur(t, "time")
      yield* t.input("time", "25:00")
      yield* blur(t, "time")
      yield* t.input("time", "10:00:15")
      yield* blur(t, "time")
      expect(log(t)).toEqual(["time 09:05", "time 21:15"])
      yield* t.input("time", "")
      yield* blur(t, "time")
      expect(log(t).at(-1)).toBe("time null")
    }).pipe(Effect.scoped))

  it.effect("uses 24-hour text with h23 and takes seconds when asked", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US", hourCycle: "h23", seconds: true })
      expect(t.prop("time", "value")).toBe("14:30:00")
      expect(t.prop("time", "placeholder")).toBe("hh:mm:ss")
      yield* t.input("time", "07:08:09")
      yield* blur(t, "time")
      expect(log(t)).toEqual(["time 07:08:09"])
    }).pipe(Effect.scoped))

  it("formats and parses times", () => {
    expect(formatTimeOfDay(TimeOfDay.make("09:30"), { locale: "en-GB" })).toBe("9:30")
    expect(parseTimeOfDay("12:00 am", { locale: "en-US" })).toBe("00:00")
    expect(parseTimeOfDay("12:00 PM", { locale: "en-US" })).toBe("12:00")
    expect(parseTimeOfDay("9.30", { locale: "en-US" })).toBe(null)
    expect(Schema.is(TimeOfDay)("09:30:00")).toBe(false)
  })
})

describe("DatePicker", () => {
  const dpDay = (d: string) => `dp-calendar-day-${d}`
  it.effect("opens on the trigger, focuses the selected day and closes on a pick, giving focus back", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US" })
      expect(t.prop("dp-field", "value")).toBe("11/15/2026")
      expect(t.prop("dp-trigger", "hasPopup")).toBe("dialog")
      expect(t.prop("dp-trigger", "expanded")).toBe(false)
      expect(t.prop("dp-trigger", "label")).toBe("Choose date")
      yield* t.press("dp-trigger")
      expect(log(t)).toEqual(["open trigger-press"])
      expect(t.prop("dp-trigger", "expanded")).toBe(true)
      expect(t.prop("dp-positioner", "anchor")).toBe("dp-field")
      expect(t.prop("dp-positioner", "layer")).toBe(true)
      expect(t.prop("dp-popup", "role")).toBe("dialog")
      expect(t.prop("dp-trigger", "controls")).toBe("dp-popup")
      expect(t.prop(dpDay("2026-11-15"), "focused")).toBe(true)
      yield* t.emitTo(t.find(dpDay("2026-11-15"))!, "focus")
      yield* t.emitTo(t.find(dpDay("2026-11-15"))!, "keydown", { key: "ArrowRight", shift: false, alt: false, ctrl: false, meta: false, mod: false })
      expect(t.prop(dpDay("2026-11-16"), "focused")).toBe(true)
      yield* t.press(dpDay("2026-11-16"))
      expect(log(t).slice(1)).toEqual(["picked 2026-11-16", "close day-press"])
      expect(t.find("dp-positioner")).toBeUndefined()
      expect(t.prop("dp-field", "value")).toBe("11/16/2026")
      expect(t.ops.filter((o) => o[0] === "focus").at(-1)).toEqual(["focus", t.find("dp-trigger")])
    }).pipe(Effect.scoped))

  it.effect("closes on Escape and on a press outside, which doesn't reopen it through the trigger", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US" })
      yield* t.press("dp-trigger")
      yield* t.emitTo(t.find("dp-positioner")!, "dismiss", { reason: "escape" })
      expect(log(t)).toEqual(["open trigger-press", "close escape-key"])
      yield* t.press("dp-trigger")
      yield* t.emitTo(t.find("dp-positioner")!, "dismiss", { reason: "outside" })
      yield* t.press("dp-trigger")
      expect(log(t).slice(2)).toEqual(["open trigger-press", "close outside-press"])
      yield* t.emitTo(t.find("dp-trigger")!, "hover", { inside: true })
      yield* t.press("dp-trigger")
      expect(log(t).at(-1)).toBe("open trigger-press")
      yield* t.press("dp-trigger")
      expect(log(t).at(-1)).toBe("close trigger-press")
    }).pipe(Effect.scoped))

  it.effect("picks a typed date, asks for its month, and ignores one outside min and max", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US" })
      yield* t.input("dp-field", "02/03/2027")
      yield* blur(t, "dp-field")
      expect(log(t)).toEqual(["picked 2027-02-03", "month 2027-02-01"])
      yield* t.input("dp-field", "02/03/2030")
      yield* blur(t, "dp-field")
      expect(log(t)).toHaveLength(2)
      expect(t.prop("dp-field", "value")).toBe("02/03/2027")
      yield* t.press("dp-trigger")
      expect(t.prop(dpDay("2027-02-03"), "focused")).toBe(true)
      yield* t.press("dp-next")
      expect(log(t).at(-1)).toBe("month 2027-03-01")
    }).pipe(Effect.scoped))

  it.effect("requests nothing while disabled", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { locale: "en-US", disabled: true })
      expect(t.prop("dp-trigger", "disabled")).toBe(true)
      yield* t.press("dp-trigger")
      expect(log(t)).toEqual([])
    }).pipe(Effect.scoped))
})
