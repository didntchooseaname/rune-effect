import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { windowOf } from "../src/internal/virtual.ts"
import { VirtualGrid } from "../src/VirtualGrid.ts"
import { VirtualList, type VirtualListScrollTo } from "../src/VirtualList.ts"

const ListMsg = UiSchema.TaggedEnum({ Scrolled: { first: Schema.Number, last: Schema.Number, atEnd: Schema.Boolean }, Jump: {} })

const Feed = Rune.component({
  name: "Feed",
  model: Schema.Struct({ range: Schema.String, jump: Schema.Number }),
  message: ListMsg
}).make({
  init: () => ({ range: "", jump: 0 }),
  update: {
    Scrolled: ($, m) => $.evolve({ range: () => `${m.first}-${m.last}${m.atEnd ? " end" : ""}` }),
    Jump: ($) => $.evolve({ jump: (n) => n + 1 })
  },
  view: (h, model) => {
    const scrollTo: VirtualListScrollTo | undefined = model.jump === 0
      ? undefined
      : { target: { _tag: "Index", index: 500 }, align: "start", id: model.jump }
    return h.col.children(
      VirtualList(h, {
        props: { count: 1000, itemSize: 20, overscan: 2, ...(scrollTo === undefined ? {} : { scrollTo }) },
        onEmit: { Scrolled: ({ atEnd, first, last }) => ListMsg.Scrolled({ first, last, atEnd }) },
        view: (list) =>
          list.viewport(h.scroll.style({ id: "viewport", h: 100 })).children(
            list.list(h.col.style({ id: "list" })).children(
              ...list.items.map((i) => list.item({ element: h.row.key(String(i)).style({ id: `row-${i}` }), index: i }).children(h.text(`Row ${i}`)))
            )
          )
      }),
      h.row.style({ id: "jump" }).on("press", ListMsg.Jump()),
      h.text.style({ id: "range" }).children(model.range)
    )
  }
})

const scroll = (x: number, y: number) => ({ x, y, viewportWidth: 200, viewportHeight: 100, contentWidth: 200, contentHeight: 20000 })

describe("windowOf", () => {
  it("covers the viewport plus overscan and leaves room around it", () => {
    const w = windowOf({ count: 100, size: 10, overscan: 1 }, 205, 50)
    expect([w.first, w.last, w.items[0], w.items.at(-1), w.before, w.after, w.length]).toEqual([20, 25, 19, 26, 190, 730, 1000])
    const sized = windowOf({ count: 4, size: 10, sizes: [10, 30, 10, 50], overscan: 0 }, 15, 20)
    expect([sized.first, sized.last, sized.before, sized.after]).toEqual([1, 1, 10, 60])
  })
})

describe("VirtualList", () => {
  it.live("draws the items in view with room for the rest", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Feed, {})
      expect(t.prop("list", "role")).toBe("list")
      expect(t.prop("row-0", "role")).toBe("listitem")
      expect(t.prop("row-0", "h")).toBe(20)
      yield* t.emitTo(t.find("viewport")!, "scroll", scroll(0, 0))
      expect(t.find("row-6")).toBeDefined()
      expect(t.find("row-7")).toBeUndefined()
      expect(t.prop("list", "pb")).toBe(20000 - 7 * 20)
      expect(t.text("range")).toBe("0-4")
      yield* t.emitTo(t.find("viewport")!, "scroll", scroll(0, 10000))
      expect(t.find("row-0")).toBeUndefined()
      expect(t.find("row-500")).toBeDefined()
      expect(t.prop("list", "pt")).toBe(498 * 20)
      expect(t.text("range")).toBe("500-504")
      yield* t.emitTo(t.find("viewport")!, "scroll", scroll(0, 19900))
      expect(t.text("range")).toBe("995-999 end")
    }).pipe(Effect.scoped))

  it.live("scrolls to an index when asked", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Feed, {})
      const viewport = t.find("viewport")!
      yield* t.emitTo(viewport, "scroll", scroll(0, 0))
      yield* t.press("jump")
      expect(t.ops).toContainEqual(["scrollTo", viewport, 0, 10000, false])
    }).pipe(Effect.scoped))
})

const Sheet = Rune.component({ name: "Sheet", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    VirtualGrid(h, {
      props: { rows: { count: 100, size: 30, overscan: 0 }, columns: { count: 50, size: 80, overscan: 0 } },
      view: (grid) =>
        grid.viewport(h.scroll.style({ id: "sheet", w: 240, h: 90 })).children(
          grid.grid(h.col.style({ id: "grid" })).children(
            grid.body(h.col.style({ id: "body" })).children(
              ...grid.rows.map((r) =>
                grid.row({ element: h.row.key(String(r)).style({ id: `r${r}` }), index: r }).children(
                  ...grid.columns.map((c) => grid.cell({ element: h.view.key(String(c)).style({ id: `c${r}-${c}` }), index: c }))
                )
              )
            )
          )
        )
    })
})

describe("VirtualGrid", () => {
  it.live("windows rows and columns from the scroll", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Sheet, {})
      expect(t.prop("sheet", "scrollX")).toBe(true)
      expect(t.prop("grid", "w")).toBe(4000)
      yield* t.emitTo(t.find("sheet")!, "scroll", { x: 800, y: 600, viewportWidth: 240, viewportHeight: 90, contentWidth: 4000, contentHeight: 3000 })
      expect(t.find("c20-10")).toBeDefined()
      expect(t.find("c22-12")).toBeDefined()
      expect(t.find("c23-10")).toBeUndefined()
      expect(t.find("c20-13")).toBeUndefined()
      expect(t.prop("body", "pt")).toBe(600)
      expect(t.prop("r20", "pl")).toBe(800)
      expect(t.prop("c20-10", "w")).toBe(80)
      expect(t.prop("r20", "role")).toBe("row")
    }).pipe(Effect.scoped))
})
