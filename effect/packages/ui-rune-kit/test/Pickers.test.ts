import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Autocomplete } from "../src/Autocomplete.ts"
import { Combobox } from "../src/Combobox.ts"
import { Select } from "../src/Select.ts"
import { listens } from "./listens.ts"

const fruits = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "cherry", label: "Cherry", disabled: true },
  { value: "date", label: "Date" }
]

const key = (k: string) => ({ key: k, shift: false, alt: false, ctrl: false, meta: false, mod: false })

const moved = { x: 4, y: 4, width: 80, height: 20, windowX: 4, windowY: 4, pressing: false }

const Msg = UiSchema.TaggedEnum({
  SelectOpen: { open: Schema.Boolean },
  SelectValue: { value: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])) },
  ComboOpen: { open: Schema.Boolean },
  ComboInput: { text: Schema.String },
  ComboValue: { value: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])) },
  Highlighted: { value: Schema.NullOr(Schema.String) },
  AutoOpen: { open: Schema.Boolean },
  AutoValue: { value: Schema.String }
})

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({ multiple: Schema.Boolean }),
  model: Schema.Struct({
    selectOpen: Schema.Boolean,
    selectValue: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
    comboOpen: Schema.Boolean,
    comboInput: Schema.String,
    comboValue: Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
    highlighted: Schema.NullOr(Schema.String),
    autoOpen: Schema.Boolean,
    autoValue: Schema.String
  }),
  message: Msg
}).make({
  init: () => ({ selectOpen: false, selectValue: null, comboOpen: false, comboInput: "", comboValue: null, highlighted: null, autoOpen: false, autoValue: "" }),
  update: {
    SelectOpen: ($, m) => $.evolve({ selectOpen: () => m.open }),
    SelectValue: ($, m) => $.evolve({ selectValue: () => m.value }),
    ComboOpen: ($, m) => $.evolve({ comboOpen: () => m.open }),
    ComboInput: ($, m) => $.evolve({ comboInput: () => m.text }),
    ComboValue: ($, m) => $.evolve({ comboValue: () => m.value }),
    Highlighted: ($, m) => $.evolve({ highlighted: () => m.value }),
    AutoOpen: ($, m) => $.evolve({ autoOpen: () => m.open }),
    AutoValue: ($, m) => $.evolve({ autoValue: () => m.value })
  },
  view: (h, model) =>
    h.col.children(
      Select(h, {
        props: { open: model.selectOpen, items: fruits, value: model.selectValue, placeholder: "Pick", id: "fruit", multiple: h.props.multiple },
        onEmit: {
          RequestedOpen: () => Msg.SelectOpen({ open: true }),
          RequestedClose: () => Msg.SelectOpen({ open: false }),
          Picked: ({ value }) => Msg.SelectValue({ value })
        },
        view: (select) =>
          h.col.children(
            select.label(h.text).children("Fruit"),
            select.trigger(h.row).children(select.value(h.text.style({ id: "fruit-value" })).children(select.valueText)),
            select.open &&
              select.positioner(h.col.style({ id: "fruit-positioner" })).children(
                select.list(h.col).children(...fruits.map((f) => select.item({ element: h.row, value: f.value }).children(h.text(f.label))))
              )
          )
      }),
      Combobox(h, {
        props: { open: model.comboOpen, inputValue: model.comboInput, items: fruits, value: model.comboValue, id: "combo", autoHighlight: true, multiple: h.props.multiple },
        onEmit: {
          RequestedOpen: () => Msg.ComboOpen({ open: true }),
          RequestedClose: () => Msg.ComboOpen({ open: false }),
          RequestedInputValue: ({ inputValue }) => Msg.ComboInput({ text: inputValue }),
          Picked: ({ value }) => Msg.ComboValue({ value }),
          Highlighted: ({ value }) => Msg.Highlighted({ value })
        },
        view: (combo) =>
          h.col.children(
            model.comboValue !== null && typeof model.comboValue !== "string" &&
              combo.chips(h.row).children(
                ...model.comboValue.map((value) =>
                  combo.chip({ element: h.row, value }).children(
                    combo.chipRemove({ element: h.row.style({ id: `combo-remove-${value}` }), value })
                  )
                )
              ),
            combo.inputGroup(h.row).children(combo.input(h.input), combo.trigger(h.row.style({ id: "combo-trigger" }))),
            combo.open &&
              combo.positioner(h.col.style({ id: "combo-positioner" })).children(
                combo.listEmpty
                  ? combo.empty(h.text.style({ id: "combo-empty" })).children("No fruit")
                  : combo.list(h.col).children(...combo.items.map((f) => combo.item({ element: h.row, value: f.value }).children(h.text(f.label))))
              )
          )
      }),
      Autocomplete(h, {
        props: { open: model.autoOpen, value: model.autoValue, items: fruits.map((f) => ({ value: f.label })), id: "auto" },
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
                auto.list(h.col).children(...auto.items.map((f) => auto.item({ element: h.row, value: f.value }).children(h.text(f.label))))
              )
          )
      }),
      h.text.style({ id: "state" }).children(
        JSON.stringify([model.selectValue, model.comboValue, model.comboInput, model.highlighted, model.autoValue, model.comboOpen])
      )
    )
})

const state = (t: { text: (id: string) => string | undefined }) => JSON.parse(t.text("state")!) as Array<unknown>

describe("Select", () => {
  it.effect("opens from the trigger, focuses the first item and picks one", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      expect(t.text("fruit-value")).toBe("Pick")
      expect(t.prop("fruit", "role")).toBe("combobox")
      expect(t.prop("fruit", "expanded")).toBe(false)
      yield* t.press("fruit")
      expect(t.prop("fruit-positioner", "anchor")).toBe("fruit")
      expect(t.prop("fruit-positioner", "modal")).toBe(true)
      expect(t.prop("fruit-list", "role")).toBe("listbox")
      expect(t.prop("fruit-list-apple", "focused")).toBe(true)
      expect(t.prop("fruit-list-cherry", "disabled")).toBe(true)
      yield* t.emitTo(t.find("fruit-list-banana")!, "focus")
      expect(t.prop("fruit-list-banana", "focused")).toBe(true)
      yield* t.press("fruit-list-banana")
      expect(t.find("fruit-positioner")).toBeUndefined()
      expect(t.text("fruit-value")).toBe("Banana")
      yield* t.press("fruit")
      expect(t.prop("fruit-list-banana", "focused")).toBe(true)
      expect(t.prop("fruit-list-banana", "selected")).toBe(true)
      yield* t.emitTo(t.find("fruit-positioner")!, "dismiss", { reason: "escape" })
      expect(t.find("fruit-positioner")).toBeUndefined()
    }).pipe(Effect.scoped))

  it.effect("toggles values with multiple and stays open", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: true })
      yield* t.press("fruit")
      yield* t.press("fruit-list-apple")
      yield* t.press("fruit-list-date")
      expect(t.find("fruit-positioner")).toBeDefined()
      expect(t.text("fruit-value")).toBe("Apple, Date")
      yield* t.press("fruit-list-apple")
      expect(state(t)[0]).toEqual(["date"])
      expect(t.prop("fruit-list", "multiselectable")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("leaves arrows held with Alt, Ctrl or Meta on the trigger to the app", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      for (const chord of [{ alt: true }, { ctrl: true }, { meta: true }]) {
        expect(yield* t.emitTo(t.find("fruit")!, "keydown", { ...key("ArrowDown"), ...chord })).toBe(0)
      }
      expect(t.find("fruit-positioner")).toBeUndefined()
      yield* t.emitTo(t.find("fruit")!, "keydown", key("ArrowDown"))
      expect(t.find("fruit-positioner")).toBeDefined()
    }).pipe(Effect.scoped))
})

describe("Combobox", () => {
  it.effect("filters as the user types, highlights with arrows and picks with Enter", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      yield* t.input("combo", "an")
      expect(state(t)[5]).toBe(true)
      expect(state(t)[3]).toBe("banana")
      expect(t.prop("combo", "activeDescendant")).toBe("combo-list-banana")
      expect(t.find("combo-list-apple")).toBeUndefined()
      yield* t.emitTo(t.find("combo")!, "keydown", key("Enter"))
      expect(state(t).slice(1, 3)).toEqual(["banana", "Banana"])
      expect(state(t)[5]).toBe(false)
      yield* t.emitTo(t.find("combo")!, "keydown", key("ArrowDown"))
      expect(t.find("combo-list-apple")).toBeDefined()
      expect(state(t)[3]).toBe("apple")
      yield* t.emitTo(t.find("combo")!, "keydown", key("ArrowUp"))
      expect(state(t)[3]).toBe("date")
      yield* t.emitTo(t.find("combo")!, "keydown", key("ArrowUp"))
      expect(state(t)[3]).toBe("banana")
      yield* t.input("combo", "zz")
      expect(t.text("combo-empty")).toBe("No fruit")
      yield* t.emitTo(t.find("combo-positioner")!, "dismiss", { reason: "outside" })
      expect(state(t)[5]).toBe(false)
      yield* t.press("combo-trigger")
      expect(state(t)[5]).toBe(false)
      yield* t.press("combo-trigger")
      expect(state(t)[5]).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("collects values with multiple", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: true })
      yield* t.press("combo-trigger")
      yield* t.press("combo-list-apple")
      yield* t.press("combo-list-date")
      expect(state(t)[1]).toEqual(["apple", "date"])
      expect(t.prop("combo-list", "multiselectable")).toBe(true)
      expect(t.prop("combo-remove-date", "label")).toBe("Remove Date")
    }).pipe(Effect.scoped))

  it.effect("removes the last value with Backspace in the empty input", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: true })
      yield* t.press("combo-trigger")
      yield* t.press("combo-list-apple")
      yield* t.press("combo-list-date")
      yield* t.emitTo(t.find("combo")!, "keydown", key("Backspace"))
      expect(state(t)[1]).toEqual(["apple"])
      yield* t.input("combo", "b")
      yield* t.emitTo(t.find("combo")!, "keydown", key("Backspace"))
      expect(state(t)[1]).toEqual(["apple"])
      yield* t.input("combo", "")
      yield* t.emitTo(t.find("combo")!, "keydown", { ...key("Backspace"), alt: true })
      expect(state(t)[1]).toEqual(["apple"])
      yield* t.emitTo(t.find("combo")!, "keydown", key("Backspace"))
      expect(state(t)[1]).toEqual([])
    }).pipe(Effect.scoped))

  it.effect("highlights on hover only once the pointer has moved over the list", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      yield* t.emitTo(t.find("combo")!, "keydown", key("ArrowDown"))
      expect(state(t)[3]).toBe("apple")
      // The list opened under a resting pointer: hover alone keeps the keyboard's highlight.
      yield* t.emitTo(t.find("combo-list-date")!, "hover", { inside: true })
      expect(state(t)[3]).toBe("apple")
      expect(listens(t, "combo-list-date", "pointermove")).toBe(true)
      yield* t.emitTo(t.find("combo-list-date")!, "pointermove", moved)
      expect(state(t)[3]).toBe("date")
      expect(listens(t, "combo-list-date", "pointermove")).toBe(false)
      yield* t.emitTo(t.find("combo-list-banana")!, "hover", { inside: true })
      expect(state(t)[3]).toBe("banana")
      // The keyboard takes the highlight back until the pointer moves again.
      yield* t.emitTo(t.find("combo")!, "keydown", key("ArrowDown"))
      expect(state(t)[3]).toBe("date")
      yield* t.emitTo(t.find("combo-list-apple")!, "hover", { inside: true })
      expect(state(t)[3]).toBe("date")
      expect(listens(t, "combo-list-apple", "pointermove")).toBe(true)
    }).pipe(Effect.scoped))
})

describe("Autocomplete", () => {
  it.effect("suggests completions and puts the picked one in the input", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      yield* t.input("auto", "da")
      expect(t.find("auto-list-Date")).toBeDefined()
      expect(t.find("auto-list-Apple")).toBeUndefined()
      yield* t.press("auto-list-Date")
      expect(state(t)[4]).toBe("Date")
      expect(t.prop("auto", "value")).toBe("Date")
      expect(t.find("auto-list")).toBeUndefined()
    }).pipe(Effect.scoped))

  it.effect("highlights on hover only once the pointer has moved over the list", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      yield* t.input("auto", "a")
      yield* t.emitTo(t.find("auto-list-Apple")!, "hover", { inside: true })
      expect(t.prop("auto", "activeDescendant")).toBeUndefined()
      yield* t.emitTo(t.find("auto-list-Banana")!, "pointermove", moved)
      expect(t.prop("auto", "activeDescendant")).toBe("auto-list-Banana")
      yield* t.emitTo(t.find("auto-list-Apple")!, "hover", { inside: true })
      expect(t.prop("auto", "activeDescendant")).toBe("auto-list-Apple")
    }).pipe(Effect.scoped))
})
