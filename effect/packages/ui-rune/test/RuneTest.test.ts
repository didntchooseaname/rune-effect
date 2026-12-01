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
  it.effect("finds elements by id, presses, types and reads text", () =>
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

const Observed = UiSchema.TaggedEnum({
  Menu: { x: Schema.Number, y: Schema.Number },
  Scrolled: { y: Schema.Number, content: Schema.Number },
  Laid: { width: Schema.Number },
  Loaded: { status: Schema.String },
  Dropped: { paths: Schema.Array(Schema.String) }
})

const Observer = Rune.component({
  name: "Observer",
  model: Schema.Struct({ log: Schema.Array(Schema.String) }),
  message: Observed
}).make({
  init: () => ({ log: [] }),
  update: ($, m) => $.evolve({ log: (l) => [...l, JSON.stringify(m)] }),
  view: (h, model) =>
    h.col.children(
      h.scroll.style({ id: "feed", h: 100 })
        .on("scroll", (p) => Observed.Scrolled({ y: p.y, content: p.contentHeight }))
        .on("contextmenu", (p) => Observed.Menu({ x: p.x, y: p.y }))
        .on("layout", (p) => Observed.Laid({ width: p.width })),
      h.image.style({ id: "pic", src: new Uint8Array([1, 2]), fit: "cover", w: 32, h: 32 })
        .on("load", (p) => Observed.Loaded({ status: p.status })),
      h.view.style({ id: "drop", layer: true, at: [10, 20] }).on("drop", (p) => Observed.Dropped({ paths: p.paths })),
      h.text.style({ id: "log" }).children(model.log.join("\n"))
    )
})

describe("RuneTest vocabulary", () => {
  it.effect("sends image props and the observer events", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Observer, {})
      expect(t.prop("pic", "fit")).toBe("cover")
      expect(t.prop("pic", "src")).toEqual(new Uint8Array([1, 2]))
      expect(t.prop("drop", "at")).toEqual([10, 20])
      const feed = t.find("feed")!
      yield* t.emitTo(feed, "scroll", { x: 0, y: 40, viewportWidth: 100, viewportHeight: 100, contentWidth: 100, contentHeight: 400 })
      yield* t.emitTo(feed, "contextmenu", { x: 5, y: 6 })
      yield* t.emitTo(feed, "layout", { x: 0, y: 0, width: 300, height: 100 })
      yield* t.emitTo(t.find("pic")!, "load", { status: "loaded", width: 2, height: 3 })
      yield* t.emitTo(t.find("drop")!, "drop", { paths: ["/a"] })
      const tags = t.text("log")!.split("\n").map((l) => JSON.parse(l)._tag)
      expect(tags).toEqual(["Scrolled", "Menu", "Laid", "Loaded", "Dropped"])
      expect(t.text("log")).toContain(`"content":400`)
    }).pipe(Effect.scoped))
})
