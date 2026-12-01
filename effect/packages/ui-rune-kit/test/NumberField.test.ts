import { describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { formatNumber, parseNumber, rounded, typingOf } from "../src/internal/number.ts"
import { NumberField, NumberFieldFormat } from "../src/NumberField.ts"

const Msg = UiSchema.TaggedEnum({
  Updated: { value: Schema.NullOr(Schema.Number), reason: Schema.String },
  Committed: { reason: Schema.String }
})

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({
    value: Schema.NullOr(Schema.Number),
    locale: Schema.String,
    format: Schema.optional(NumberFieldFormat),
    min: Schema.optional(Schema.Number),
    step: Schema.optional(Schema.Number)
  }),
  model: Schema.Struct({ value: Schema.NullOr(Schema.Number), log: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: ({ props }) => ({ value: props.value, log: [] }),
  update: {
    Updated: ($, { reason, value }) => $.evolve({ value: () => value, log: (log) => [...log, reason] }),
    Committed: ($, { reason }) => $.evolve({ log: (log) => [...log, `commit ${reason}`] })
  },
  view: (h, model) =>
    h.col.children(
      NumberField(h, {
        props: {
          value: model.value,
          locale: h.props.locale,
          ...(h.props.format === undefined ? {} : { format: h.props.format }),
          ...(h.props.min === undefined ? {} : { min: h.props.min }),
          ...(h.props.step === undefined ? {} : { step: h.props.step })
        },
        onEmit: {
          Updated: ({ reason, value }) => Msg.Updated({ value, reason }),
          Committed: ({ reason }) => Msg.Committed({ reason })
        },
        view: (n) =>
          n.root(h.row).children(
            n.decrement({ element: h.row.style({ id: "dec" }) }),
            n.input(h.input.style({ id: "n" })),
            n.increment({ element: h.row.style({ id: "inc" }) })
          )
      }),
      h.text.style({ id: "value" }).children(String(model.value)),
      h.text.style({ id: "log" }).children(model.log.join(","))
    )
})

const input = RuneLocator.id("n")
const value = RuneLocator.id("value")
const log = RuneLocator.id("log")
const nbsp = " "
const narrow = " "

describe("number formats", () => {
  it("format and read the locale's separators, digits and symbols", () => {
    expect(formatNumber(1234.5, "en-US", { style: "currency", currency: "USD" })).toBe("$1,234.50")
    expect(formatNumber(1234.5, "de-DE", { style: "currency", currency: "EUR" })).toBe(`1.234,50${nbsp}€`)
    expect(formatNumber(1234567.25, "fr-FR", {})).toBe(`1${narrow}234${narrow}567,25`)
    expect(formatNumber(1234.5, "ar-EG", {})).toBe("١٬٢٣٤٫٥")
    expect(parseNumber("1.234,5", "de-DE")).toBe(1234.5)
    expect(parseNumber("1 234,5", "fr-FR")).toBe(1234.5)
    expect(parseNumber("1,234.5", "en-US")).toBe(1234.5)
    expect(parseNumber("١٬٢٣٤٫٥", "ar-EG")).toBe(1234.5)
    expect(parseNumber("۱۲۳٫۵", "fa-IR")).toBe(123.5)
    expect(parseNumber("٤٥٫٢", undefined)).toBe(45.2)
    expect(parseNumber(`-1.234,50${nbsp}€`, "de-DE", { style: "currency", currency: "EUR" })).toBe(-1234.5)
    expect(parseNumber("($5.00)", "en-US", { style: "currency", currency: "USD", currencySign: "accounting" })).toBe(-5)
    expect(parseNumber("12,5 %", "fr-FR", { style: "percent" })).toBe(0.125)
    expect(parseNumber("40", "fr-FR", { style: "percent" })).toBe(0.4)
    expect(parseNumber("3,5 Liter", "de-DE", { style: "unit", unit: "liter", unitDisplay: "long" })).toBe(3.5)
    expect(parseNumber("4kg", "en-US", { style: "unit", unit: "kilogram" })).toBe(4)
    expect(parseNumber("abc", "en-US")).toBe(null)
    expect(rounded(1.239, { maximumFractionDigits: 2 })).toBe(1.24)
  })

  it("allow typing only what the format can show", () => {
    const euros = typingOf("de-DE", { style: "currency", currency: "EUR" }, false)
    expect(euros.allowed).toContain("€")
    expect(euros.allowed).not.toContain("-")
    expect(euros.single).toEqual([",", "€"])
    const kilos = typingOf("en-US", { style: "unit", unit: "kilogram" }, true)
    expect(kilos.allowed).toContain("k")
    expect(kilos.allowed).toContain("-")
  })
})

layer(TestHost.layer(), { buildPerTest: true })("NumberField", (it) => {
  it.effect("shows US dollars, reads what is typed and steps in the format", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { value: 1234.5, locale: "en-US", format: { style: "currency", currency: "USD" } })
      yield* play.expect(input).toHaveValue("$1,234.50")
      yield* play.type(input, "$2,000.75")
      yield* play.expect(value).toHaveText("2000.75")
      yield* play.expect(input).toHaveValue("$2,000.75")
      yield* play.blur()
      yield* play.expect(input).toHaveValue("$2,000.75")
      yield* play.keydown(input, "ArrowUp")
      yield* play.expect(value).toHaveText("2001.75")
      yield* play.expect(input).toHaveValue("$2,001.75")
      yield* play.expect(log).toHaveText("input-change,commit input-blur,keyboard,commit keyboard")
    }))

  it.effect("reads German euros with the locale's group and decimal separators", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { value: 1234.5, locale: "de-DE", format: { style: "currency", currency: "EUR" }, min: 0, step: 0.5 })
      yield* play.expect(input).toHaveValue(`1.234,50${nbsp}€`)
      yield* play.type(input, "12,5")
      yield* play.expect(value).toHaveText("12.5")
      yield* play.expect(input).toHaveValue("12,5")
      yield* play.blur()
      yield* play.expect(input).toHaveValue(`12,50${nbsp}€`)
      yield* play.type(input, "1.000")
      yield* play.expect(value).toHaveText("1000")
      yield* play.click(RuneLocator.id("inc"))
      yield* play.expect(value).toHaveText("1000.5")
      yield* play.expect(input).toHaveValue(`1.000,50${nbsp}€`)
    }))

  it.effect("refuses what the format can't show, and keeps what it can of a paste", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { value: 5, locale: "de-DE", format: { style: "currency", currency: "EUR" }, min: 0 })
      yield* play.type(input, "5,2x")
      yield* play.expect(value).toHaveText("5")
      yield* play.expect(input).toHaveValue(`5,00${nbsp}€`)
      yield* play.type(input, "5,2,1")
      yield* play.expect(value).toHaveText("5")
      yield* play.type(input, "-5")
      yield* play.expect(value).toHaveText("5")
      yield* play.type(input, "5,25 €€")
      yield* play.expect(value).toHaveText("5")
      yield* play.type(input, "7,25 €")
      yield* play.expect(value).toHaveText("7.25")
      yield* play.type(input, "")
      yield* play.type(input, "$ 12,5")
      yield* play.expect(value).toHaveText("12.5")
      yield* play.expect(input).toHaveValue(" 12,5")
      yield* play.expect(log).toHaveText("input-change,input-clear,input-paste")
    }))

  it.effect("reads French percents and steps them by the step", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, {
        value: 0.25,
        locale: "fr-FR",
        format: { style: "percent", maximumFractionDigits: 1 },
        step: 0.01
      })
      yield* play.expect(input).toHaveValue(`25${nbsp}%`)
      yield* play.type(input, "12,5 %")
      yield* play.expect(value).toHaveText("0.125")
      yield* play.type(input, "40")
      yield* play.expect(value).toHaveText("0.4")
      yield* play.blur()
      yield* play.expect(input).toHaveValue(`40${nbsp}%`)
      yield* play.keydown(input, "ArrowUp")
      yield* play.expect(value).toHaveText("0.41")
      yield* play.expect(input).toHaveValue(`41${nbsp}%`)
    }))

  it.effect("writes and reads Arabic-Indic digits, and Latin ones typed in their place", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { value: 1234.5, locale: "ar-EG" })
      yield* play.expect(input).toHaveValue("١٬٢٣٤٫٥")
      yield* play.type(input, "٤٥٫٢")
      yield* play.expect(value).toHaveText("45.2")
      yield* play.blur()
      yield* play.expect(input).toHaveValue("٤٥٫٢")
      yield* play.keydown(input, "ArrowDown")
      yield* play.expect(input).toHaveValue("٤٤٫٢")
      yield* play.type(input, "7.5")
      yield* play.expect(value).toHaveText("7.5")
    }))

  it.effect("shows a unit and reads it back, with or without the space", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { value: 2.5, locale: "en-US", format: { style: "unit", unit: "kilogram" } })
      yield* play.expect(input).toHaveValue("2.5 kg")
      yield* play.type(input, "3 kg")
      yield* play.expect(value).toHaveText("3")
      yield* play.type(input, "4kg")
      yield* play.expect(value).toHaveText("4")
      yield* play.blur()
      yield* play.expect(input).toHaveValue("4 kg")
    }))

  it.effect("rounds a typed value to the format's digits, and its text when the input loses focus", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { value: 12.5, locale: "de-DE", format: { maximumFractionDigits: 2 } })
      yield* play.expect(input).toHaveValue("12,5")
      yield* play.type(input, "1,239")
      yield* play.expect(value).toHaveText("1.24")
      yield* play.expect(input).toHaveValue("1,239")
      yield* play.blur()
      yield* play.expect(input).toHaveValue("1,24")
      yield* play.expect(log).toHaveText("input-change,commit input-blur")
    }))
})
