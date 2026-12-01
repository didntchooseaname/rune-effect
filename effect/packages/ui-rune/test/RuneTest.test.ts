import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "../src/index.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({ Add: {}, Typed: { value: Schema.String } })

const Todo = Rune.component({
  name: "Todo",
  model: Schema.Struct({ draft: Schema.String, items: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: () => ({ draft: "", items: [] }),
  update: {
    Typed: ($, m) => $.evolve({ draft: () => m.value }),
    Add: ($) => $.evolve({ items: (i) => [...i, $.model.draft], draft: () => "" })
  },
  view: (h, model) =>
    h.col.children(
      h.input.style({ id: "draft" }).value(model.draft).on("input", (p) => Msg.Typed({ value: p.value })),
      h.row.style({ id: "add" }).on("press", Msg.Add()).children(h.text("Add")),
      h.col.style({ id: "list" }).children(model.items.map((item, i) => h.text.style({ id: `item-${i}` }).children(item)))
    )
})

describe("RuneTest", () => {
  it.live("finds elements by id, presses, types and reads text", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Todo, {})
      yield* t.input("draft", "milk")
      expect(t.prop("draft", "value")).toBe("milk")
      yield* t.press("add")
      yield* t.input("draft", "eggs")
      yield* t.press("add")
      expect(t.text("item-0")).toBe("milk")
      expect(t.text("item-1")).toBe("eggs")
      expect(t.text("list")).toBe("milkeggs")
      expect(t.prop("draft", "value")).toBe("")
    }).pipe(Effect.scoped))
})
