import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "../src/index.ts"
import { RuneLocator, RuneScene } from "../src/testing/index.ts"

const TodoMessage = UiSchema.TaggedEnum({
  ChangedDraft: { value: Schema.String },
  PressedAdd: {},
  PressedRemove: { index: Schema.Number },
  PressedClear: {}
})

const Todo = Rune.component({
  name: "Todo",
  model: Schema.Struct({ draft: Schema.String, items: Schema.Array(Schema.String) }),
  message: TodoMessage
}).make({
  init: () => ({ draft: "", items: [] }),
  update: {
    ChangedDraft: ($, { value }) => $.evolve({ draft: value }),
    PressedAdd: ($) => $.model.draft === "" ? $.model : $.evolve({ items: (i) => [...i, $.model.draft], draft: "" }),
    PressedRemove: ($, { index }) => $.evolve({ items: (i) => i.filter((_, at) => at !== index) }),
    PressedClear: ($) => $.evolve({ items: [] })
  },
  view: (h, model) =>
    h.col.children(
      h.input.style({ id: "draft", label: "New item" }).placeholder("Milk, eggs…").value(model.draft)
        .on("input", ({ value }) => TodoMessage.ChangedDraft({ value }))
        .on("submit", TodoMessage.PressedAdd())
        .on("keydown", ({ key }) => key === "Escape" ? TodoMessage.ChangedDraft({ value: "" }) : undefined),
      h.row.style({ id: "add", role: "button", disabled: model.draft === "" }).on("press", TodoMessage.PressedAdd())
        .children(h.text("Add")),
      h.col.style({ id: "list", role: "list" }).children(
        model.items.map((item, index) =>
          h.row.style({ id: `item-${index}`, role: "listitem" }).children(
            h.text(item),
            h.row.style({ role: "button", label: `Remove ${item}` }).on("press", TodoMessage.PressedRemove({ index }))
          )
        )
      ),
      h.text.style({ id: "count", role: "status" }).children(`${model.items.length} items`)
    )
})

const draft = RuneLocator.label("New item")
const add = RuneLocator.role("button", { name: "Add" })

describe("RuneScene", () => {
  it.effect("types, adds on a press and on Return, and removes", () =>
    Effect.gen(function*() {
      const s = yield* RuneScene.make(Todo, {})
      s.expect(add).toBeDisabled()
        .type(draft, "Milk")
        .expect(draft).toHaveValue("Milk")
        .expect(add).toBeDisabled(false)
        .expect(add).toBeEnabled()
        .click("Add")
        .expect(RuneLocator.id("item-0")).toHaveText("Milk")
        .expect(draft).toHaveValue("")
        .type(RuneLocator.placeholder("Milk, eggs…"), "Eggs")
        .submit(draft)
        .expect(RuneLocator.role("listitem")).toHaveCount(2)
        .click(RuneLocator.role("button", { name: "Remove Milk" }))
        .expect(RuneLocator.role("status")).toHaveText("1 items")
      assert.strictEqual(s.get(RuneLocator.id("item-0")).props?.id, "item-0")
    }))

  it.effect("clears the draft on Escape and ignores other keys", () =>
    Effect.gen(function*() {
      const s = yield* RuneScene.make(Todo, {})
      s.type(draft, "Bread")
        .keydown(draft, "a")
        .expectIgnored()
        .keydown(draft, "Escape")
        .expect(draft).toHaveValue("")
        .expect(draft).toHaveAccessibleName("New item")
        .expect(draft).toHaveProp("id", "draft")
    }))
})
