import { describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Autocomplete, makeAutocompleteFilter } from "../src/Autocomplete.ts"
import { Combobox, makeComboboxFilter } from "../src/Combobox.ts"

const desserts = ["Crème brûlée", "Éclair", "Gâteau", "Île flottante", "Mille-feuille", "Tarte Tatin"]
const cities = ["Göteborg", "Gotland", "Malmö", "Örebro", "Östersund", "Oslo"]

describe("filters", () => {
  it("ignore case, accents and punctuation", () => {
    const fr = makeComboboxFilter("fr-FR")
    expect(fr.contains("Crème brûlée", "CREME")).toBe(true)
    expect(fr.startsWith("Éclair", "ecl")).toBe(true)
    expect(fr.endsWith("Gâteau", "TEAU")).toBe(true)
    expect(fr.contains("Mille-feuille", "millefeuille")).toBe(true)
    expect(fr.contains("Tarte Tatin", "tatin!")).toBe(true)
    expect(fr.contains("Gâteau", "gateaux")).toBe(false)
    expect(fr.contains("anything", "")).toBe(true)
    expect(makeAutocompleteFilter("fr-FR").contains("Crème brûlée", "brulee")).toBe(true)
  })

  it("compare letters as the locale does", () => {
    // Swedish has ö as a letter of its own, English an o with an accent.
    expect(makeComboboxFilter("sv-SE").startsWith("Örebro", "o")).toBe(false)
    expect(makeComboboxFilter("en-US").startsWith("Örebro", "o")).toBe(true)
    expect(makeComboboxFilter("sv-SE").contains("Malmö", "MALMÖ")).toBe(true)
  })

  it("match either Unicode form", () => {
    expect(makeComboboxFilter("fr-FR").contains("Crème", "crème")).toBe(true)
    expect(makeComboboxFilter("fr-FR").contains("Crème", "crèm")).toBe(true)
  })
})

const Msg = UiSchema.TaggedEnum({
  ComboOpen: { open: Schema.Boolean },
  ComboInput: { text: Schema.String },
  ComboValue: { value: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])) },
  AutoOpen: { open: Schema.Boolean },
  AutoValue: { value: Schema.String }
})

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({ locale: Schema.String }),
  model: Schema.Struct({
    comboOpen: Schema.Boolean,
    comboInput: Schema.String,
    comboValue: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
    autoOpen: Schema.Boolean,
    autoValue: Schema.String
  }),
  message: Msg
}).make({
  init: () => ({ comboOpen: false, comboInput: "", comboValue: null, autoOpen: false, autoValue: "" }),
  update: {
    ComboOpen: ($, m) => $.evolve({ comboOpen: () => m.open }),
    ComboInput: ($, m) => $.evolve({ comboInput: () => m.text }),
    ComboValue: ($, m) => $.evolve({ comboValue: () => m.value }),
    AutoOpen: ($, m) => $.evolve({ autoOpen: () => m.open }),
    AutoValue: ($, m) => $.evolve({ autoValue: () => m.value })
  },
  view: (h, model) =>
    h.col.children(
      Combobox(h, {
        props: {
          open: model.comboOpen,
          inputValue: model.comboInput,
          items: cities.map((city) => ({ value: city, label: city })),
          value: model.comboValue,
          id: "city",
          filter: "startsWith",
          locale: h.props.locale
        },
        onEmit: {
          RequestedOpen: () => Msg.ComboOpen({ open: true }),
          RequestedClose: () => Msg.ComboOpen({ open: false }),
          RequestedInputValue: ({ inputValue }) => Msg.ComboInput({ text: inputValue }),
          Picked: ({ value }) => Msg.ComboValue({ value }),
          Highlighted: () => undefined
        },
        view: (combo) =>
          h.col.children(
            combo.input(h.input),
            combo.open &&
              combo.positioner(h.col).children(
                combo.list(h.col.style({ id: "cities" })).children(
                  ...combo.items.map((item) => combo.item({ element: h.row, value: item.value }).children(h.text(item.label)))
                )
              )
          )
      }),
      Autocomplete(h, {
        props: { open: model.autoOpen, value: model.autoValue, items: desserts.map((value) => ({ value })), id: "dessert", locale: h.props.locale },
        onEmit: {
          RequestedOpen: () => Msg.AutoOpen({ open: true }),
          RequestedClose: () => Msg.AutoOpen({ open: false }),
          Updated: ({ value }) => Msg.AutoValue({ value }),
          Highlighted: () => undefined
        },
        view: (auto) =>
          h.col.children(
            auto.input(h.input),
            auto.open &&
              auto.positioner(h.col).children(
                auto.list(h.col.style({ id: "desserts" })).children(
                  ...auto.items.map((item) => auto.item({ element: h.row, value: item.value }).children(h.text(item.label)))
                )
              )
          )
      })
    )
})

const option = (name: string) => RuneLocator.role("option", { name })

layer(TestHost.layer(), { buildPerTest: true })("pickers in a locale", (it) => {
  it.effect("a Combobox matches accents and case as its locale compares letters", () =>
    Effect.gen(function*() {
      const swedish = yield* RunePlay.make(Page, { locale: "sv-SE" })
      yield* swedish.type(RuneLocator.id("city"), "o")
      yield* swedish.expect(option("Oslo")).toExist()
      yield* swedish.expect(option("Örebro")).toBeAbsent()
      yield* swedish.type(RuneLocator.id("city"), "ÖS")
      yield* swedish.expect(option("Östersund")).toExist()
      yield* swedish.expect(option("Örebro")).toBeAbsent()
      const english = yield* RunePlay.make(Page, { locale: "en-US" })
      yield* english.type(RuneLocator.id("city"), "o")
      yield* english.expect(option("Oslo")).toExist()
      yield* english.expect(option("Örebro")).toExist()
      yield* english.expect(option("Gotland")).toBeAbsent()
    }))

  it.effect("a Combobox keeps every item listed while its input shows the picked one", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { locale: "en-US" })
      yield* play.type(RuneLocator.id("city"), "malmo")
      yield* play.click(option("Malmö"))
      yield* play.expect(RuneLocator.id("city")).toHaveValue("Malmö")
      yield* play.type(RuneLocator.id("city"), "MALMÖ")
      yield* play.expect(option("Oslo")).toExist()
    }))

  it.effect("an Autocomplete suggests what the text matches without accents or case", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { locale: "fr-FR" })
      yield* play.type(RuneLocator.id("dessert"), "ECLAIR")
      yield* play.expect(option("Éclair")).toExist()
      yield* play.expect(option("Gâteau")).toBeAbsent()
      yield* play.type(RuneLocator.id("dessert"), "millefeuille")
      yield* play.expect(option("Mille-feuille")).toExist()
      yield* play.type(RuneLocator.id("dessert"), "ile")
      yield* play.click(option("Île flottante"))
      yield* play.expect(RuneLocator.id("dessert")).toHaveValue("Île flottante")
    }))
})
