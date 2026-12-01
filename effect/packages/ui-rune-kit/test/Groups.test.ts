import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Accordion, AccordionItem, Checkbox, CheckboxGroup, ToggleGroup, Toolbar } from "../src/index.ts"

const Msg = UiSchema.TaggedEnum({
  Faq: { value: Schema.Array(Schema.String) },
  Align: { value: Schema.Array(Schema.String) },
  Toppings: { value: Schema.Array(Schema.String) },
  Bold: {}
})

const questions = ["shipping", "returns", "warranty"]
const toppings = ["cheese", "olives", "basil"]

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({ multiple: Schema.Boolean }),
  model: Schema.Struct({
    faq: Schema.Array(Schema.String),
    align: Schema.Array(Schema.String),
    toppings: Schema.Array(Schema.String),
    bold: Schema.Number
  }),
  message: Msg
}).make({
  init: () => ({ faq: ["shipping"], align: ["left"], toppings: ["cheese"], bold: 0 }),
  update: {
    Faq: ($, m) => $.evolve({ faq: () => m.value }),
    Align: ($, m) => $.evolve({ align: () => m.value }),
    Toppings: ($, m) => $.evolve({ toppings: () => m.value }),
    Bold: ($) => $.evolve({ bold: (n) => n + 1 })
  },
  view: (h, model) =>
    h.col.children(
      Accordion(h, {
        props: { value: model.faq, multiple: h.props.multiple },
        onEmit: { Toggled: ({ value }) => Msg.Faq({ value }) },
        view: (accordion) =>
          accordion.root(h.col.style({ id: "faq" })).children(
            ...questions.map((q, index) =>
              AccordionItem(h, {
                key: q,
                props: { value: q, index, disabled: q === "warranty" },
                view: (item) =>
                  item.root(h.col).children(
                    item.header(h.row.style({ id: `${q}-header` })).children(
                      item.trigger(h.row.style({ id: `${q}-trigger` })).children(h.text(q))
                    ),
                    item.panel(h.col)?.children(h.text.style({ id: `${q}-answer` }).children(`About ${q}`))
                  )
              })
            )
          )
      }),
      ToggleGroup(h, {
        props: { value: model.align, items: [{ value: "left" }, { value: "center" }, { value: "right", disabled: true }] },
        onEmit: { Toggled: ({ value }) => Msg.Align({ value }) },
        view: (group) =>
          group.root(h.row.style({ id: "align" })).children(
            ...["left", "center", "right"].map((v) => group.item({ element: h.row.style({ id: `align-${v}` }), value: v }))
          )
      }),
      Toolbar(h, {
        props: { items: [{ value: "bold" }, { value: "italic", disabled: true, focusableWhenDisabled: true }] },
        view: (toolbar) =>
          toolbar.root(h.row.style({ id: "toolbar" })).children(
            toolbar.button({ element: h.row.style({ id: "bold" }), value: "bold" }).on("press", Msg.Bold()),
            toolbar.separator(h.view.style({ id: "toolbar-separator" })),
            toolbar.button({ element: h.row.style({ id: "italic" }), value: "italic" })
          )
      }),
      CheckboxGroup(h, {
        props: { value: model.toppings, allValues: toppings },
        onEmit: { Updated: ({ value }) => Msg.Toppings({ value }) },
        view: (group) =>
          group.root(h.col.style({ id: "toppings" })).children(
            Checkbox(h, { props: { parent: true, id: "all" }, view: (c) => c.root(h.row) }),
            ...toppings.map((t) => Checkbox(h, { key: t, props: { value: t, id: t }, view: (c) => c.root(h.row) }))
          )
      }),
      h.text.style({ id: "state" }).children(`${model.faq.join(",")}|${model.align.join(",")}|${model.toppings.join(",")}|${model.bold}`)
    )
})

describe("Accordion", () => {
  it.effect("opens one item at a time and names each panel by its trigger", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      expect(t.prop("shipping-header", "role")).toBe("heading")
      expect(t.prop("shipping-header", "level")).toBe(3)
      expect(t.prop("shipping-trigger", "expanded")).toBe(true)
      expect(t.prop("shipping-trigger", "controls")).toBe("shipping-trigger-panel")
      expect(t.prop("shipping-trigger-panel", "labelledBy")).toBe("shipping-trigger")
      expect(t.prop("shipping-trigger-panel", "role")).toBe("region")
      expect(t.text("shipping-answer")).toBe("About shipping")
      yield* t.press("returns-trigger")
      expect(t.find("shipping-answer")).toBeUndefined()
      expect(t.text("returns-answer")).toBe("About returns")
      yield* t.press("returns-trigger")
      expect(t.find("returns-answer")).toBeUndefined()
      expect(t.prop("warranty-trigger", "disabled")).toBe(true)
      yield* t.press("warranty-trigger")
      expect(t.text("state")).toBe("|left|cheese|0")
    }).pipe(Effect.scoped))

  it.effect("keeps several items open with multiple", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: true })
      yield* t.press("returns-trigger")
      expect(t.text("state")!.split("|")[0]).toBe("shipping,returns")
      expect(t.find("shipping-answer")).toBeDefined()
    }).pipe(Effect.scoped))
})

describe("ToggleGroup", () => {
  it.effect("presses one item at a time and skips disabled ones", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      expect(t.prop("align", "focusGroup")).toBe(true)
      expect(t.prop("align-left", "checked")).toBe(true)
      yield* t.press("align-center")
      expect(t.prop("align-center", "checked")).toBe(true)
      expect(t.prop("align-left", "checked")).toBe(false)
      expect(t.prop("align-right", "disabled")).toBe(true)
      yield* t.press("align-center")
      expect(t.text("state")!.split("|")[1]).toBe("")
    }).pipe(Effect.scoped))
})

describe("Toolbar", () => {
  it.effect("is one focus group and keeps a disabled item focusable when asked", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      expect(t.prop("toolbar", "role")).toBe("toolbar")
      expect(t.prop("toolbar", "focusGroup")).toBe(true)
      expect(t.prop("toolbar-separator", "orientation")).toBe("vertical")
      expect(t.prop("italic", "disabled")).toBe(true)
      expect(t.prop("italic", "focusable")).toBe(true)
      yield* t.press("bold")
      expect(t.text("state")!.split("|")[3]).toBe("1")
    }).pipe(Effect.scoped))
})

describe("CheckboxGroup", () => {
  it.effect("ticks members and cycles the parent through mixed, all and none", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { multiple: false })
      const toppingsOf = () => t.text("state")!.split("|")[2]
      expect(t.prop("cheese", "checked")).toBe(true)
      expect(t.prop("all", "mixed")).toBe(true)
      expect(t.prop("all", "controls")).toBe("cheese olives basil")
      yield* t.press("olives")
      expect(toppingsOf()).toBe("cheese,olives")
      yield* t.press("all")
      expect(toppingsOf()).toBe("cheese,olives,basil")
      expect(t.prop("all", "checked")).toBe(true)
      yield* t.press("all")
      expect(toppingsOf()).toBe("")
      yield* t.press("all")
      expect(toppingsOf()).toBe("cheese,olives")
    }).pipe(Effect.scoped))
})
