import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { SortableList } from "../src/SortableList.ts"
import { VirtualGrid } from "../src/VirtualGrid.ts"
import { VirtualList, type VirtualListItem, type VirtualListScrollTo } from "../src/VirtualList.ts"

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
        props: { count: 1000, itemSize: 20, overscan: 2, measure: false, ...(scrollTo === undefined ? {} : { scrollTo }) },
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

const ChatMsg = UiSchema.TaggedEnum({ Scrolled: { first: Schema.Number, firstOffset: Schema.Number }, Return: {} })

/** Keeps where it was, `first` and how far into it, and comes back there. */
const Chat = Rune.component({
  name: "Chat",
  model: Schema.Struct({ first: Schema.Number, into: Schema.Number, returns: Schema.Number }),
  message: ChatMsg
}).make({
  init: () => ({ first: 0, into: 0, returns: 0 }),
  update: {
    Scrolled: ($, m) => $.evolve({ first: () => m.first, into: () => m.firstOffset }),
    Return: ($) => $.evolve({ returns: (n) => n + 1 })
  },
  view: (h, model) => {
    const scrollTo: VirtualListScrollTo | undefined = model.returns === 0
      ? undefined
      : { target: { _tag: "Index", index: model.first, offset: model.into }, id: model.returns }
    return h.col.children(
      VirtualList(h, {
        props: { count: 1000, itemSize: 20, ...(scrollTo === undefined ? {} : { scrollTo }) },
        onEmit: { Scrolled: ({ first, firstOffset }) => ChatMsg.Scrolled({ first, firstOffset }) },
        view: (list) =>
          list.viewport(h.scroll.style({ id: "chat-viewport", h: 100 })).children(
            list.list(h.col.style({ id: "chat" })).children(
              ...list.items.map((i) => list.item({ element: h.row.key(String(i)), index: i }).children(h.text(`Message ${i}`)))
            )
          )
      }),
      h.row.style({ id: "return" }).on("press", ChatMsg.Return()),
      h.text.style({ id: "place" }).children(`${model.first}+${model.into}`)
    )
  }
})

const mailKeys = ["a", "b", "c"]

const Mail = Rune.component({ name: "Mail", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    VirtualList(h, {
      props: { keys: mailKeys, itemSize: 30, horizontal: true },
      view: (list) =>
        list.viewport(h.scroll.style({ id: "mail-viewport", w: 100 })).children(
          list.list(h.row.style({ id: "mail" })).children(
            ...list.items.map((i) => list.item({ element: h.row.key(mailKeys[i]!).style({ id: `mail-${mailKeys[i]}` }), index: i }))
          )
        )
    })
})

const drawn: Array<number> = []

const line = (h: Rune.H<never>, item: VirtualListItem, i: number) => {
  drawn.push(i)
  return item({ element: h.row.key(String(i)).style({ id: `line-${i}` }), index: i }).children(h.text(`Line ${i}`))
}

const Log = Rune.component({ name: "Log", model: Schema.Struct({ sizes: Schema.Array(Schema.Number) }), message: UiSchema.TaggedEnum({ Grew: {} }) }).make({
  init: () => ({ sizes: Array.from({ length: 1000 }, () => 20) }),
  update: { Grew: ($) => $.evolve({ sizes: (sizes) => sizes.map((n) => n + 10) }) },
  view: (h, model) =>
    h.col.children(
      h.row.style({ id: "grow" }).on("press", { _tag: "Grew" as const }),
      VirtualList(h, {
        props: { count: 1000, itemSize: 20, sizes: model.sizes, measure: false },
        view: (list) =>
          list.viewport(h.scroll.style({ h: 100 })).children(
            list.list(h.col.style({ id: "log" })).children(...list.items.map((i) => Rune.lazy(h as Rune.H<never>, line, list.item, i)))
          )
      })
    )
})

const rows = (start: number, end: number, first: number, last: number, changed = true) => ({
  start,
  end,
  first,
  last,
  atStart: first === 0,
  atEnd: last === 999,
  offset: first * 20,
  viewport: 100,
  length: 20000,
  scrolling: false,
  changed
})

/** How many times the `virtual` prop of `node` crossed to Rune. */
const sentSpecs = (ops: ReadonlyArray<ReadonlyArray<unknown>>, node: number) =>
  ops.filter((op) => op[0] === "prop" && op[1] === node && typeof op[3] === "object" && op[3] !== null && "count" in op[3]).length

describe("VirtualList", () => {
  it.effect("draws the items Rune asks for, and reports what shows", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Feed, {})
      expect(t.prop("list", "role")).toBe("list")
      expect(t.prop("list", "virtual")).toEqual({ count: 1000, size: 20, overscan: 2 })
      expect(t.prop("row-0", "role")).toBe("listitem")
      expect(t.prop("row-0", "index")).toBe(0)
      expect(t.prop("row-0", "h")).toBe(20)
      expect(t.find("row-9")).toBeDefined()
      expect(t.find("row-10")).toBeUndefined()
      const list = t.find("list")!
      yield* t.emitTo(list, "rows", rows(0, 12, 0, 4))
      expect(t.find("row-11")).toBeDefined()
      expect(t.text("range")).toBe("0-4")
      yield* t.emitTo(list, "rows", rows(490, 515, 500, 504))
      expect(t.find("row-0")).toBeUndefined()
      expect(t.find("row-500")).toBeDefined()
      expect(t.prop("row-500", "index")).toBe(500)
      expect(t.text("range")).toBe("500-504")
      yield* t.emitTo(list, "rows", rows(480, 505, 502, 506, false))
      expect(t.find("row-480")).toBeDefined()
      expect(t.text("range")).toBe("500-504")
      yield* t.emitTo(list, "rows", rows(988, 1000, 995, 999))
      expect(t.text("range")).toBe("995-999 end")
    }).pipe(Effect.scoped))

  it.effect("draws only the new items when they are lazy, and all of them when their sizes change", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Log, {})
      const list = t.find("log")!
      yield* t.emitTo(list, "rows", rows(100, 115, 105, 109))
      drawn.length = 0
      yield* t.emitTo(list, "rows", rows(103, 118, 108, 112))
      expect(drawn).toEqual([115, 116, 117])
      expect(t.find("line-102")).toBeUndefined()
      expect([t.prop("line-103", "index"), t.prop("line-117", "h")]).toEqual([103, 20])
      drawn.length = 0
      yield* t.press("grow")
      expect(drawn).toHaveLength(15)
      expect(t.prop("line-117", "h")).toBe(30)
    }).pipe(Effect.scoped))

  it.effect("sends its keys to Rune once while they stay the same", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Mail, {})
      const list = t.find("mail")!
      expect(t.prop("mail", "virtual")).toEqual({ count: 3, size: 30, keys: ["a", "b", "c"], horizontal: true })
      expect(t.prop("mail-a", "role")).toBe("listitem")
      yield* t.emitTo(list, "rows", { ...rows(1, 3, 1, 2), atEnd: true })
      expect(t.find("mail-a")).toBeUndefined()
      expect(t.find("mail-c")).toBeDefined()
      expect(sentSpecs(t.ops, list)).toBe(1)
    }).pipe(Effect.scoped))

  it.effect("scrolls to an index when asked, drawn or not", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Feed, {})
      yield* t.press("jump")
      expect(t.ops).toContainEqual(["scrollToItem", t.find("list")!, 500, "start", false])
    }).pipe(Effect.scoped))

  it.effect("reports how far into its first item it starts, and comes back there", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Chat, {})
      const chat = t.find("chat")!
      yield* t.emitTo(chat, "rows", { ...rows(0, 12, 0, 4), firstOffset: 0 })
      expect(t.text("place")).toBe("0+0")
      yield* t.emitTo(chat, "rows", { ...rows(40, 60, 47, 52), firstOffset: 12.5 })
      expect(t.text("place")).toBe("47+12.5")
      yield* t.emitTo(chat, "rows", rows(50, 70, 55, 60))
      expect(t.text("place")).toBe("55+0")
      yield* t.emitTo(chat, "rows", { ...rows(40, 60, 47, 52), firstOffset: 12.5 })
      yield* t.press("return")
      expect(t.ops).toContainEqual(["scrollToItem", chat, 47, "start", false, 12.5])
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

const SortMsg = UiSchema.TaggedEnum({ Reordered: { from: Schema.Number, to: Schema.Number } })

const Chores = Rune.component({ name: "Chores", model: Schema.Array(Schema.String), message: SortMsg }).make({
  init: () => ["dishes", "laundry", "plants", "trash"],
  update: {
    Reordered: ($, m) => {
      const next = [...$.model]
      const [moved] = next.splice(m.from, 1)
      next.splice(m.to, 0, moved!)
      return next
    }
  },
  view: (h, chores) =>
    SortableList(h, {
      props: { items: chores },
      onEmit: { Reordered: ({ from, to }) => SortMsg.Reordered({ from, to }) },
      view: (sort) =>
        h.col.children(
          sort.list(h.col.style({ id: "chores" })).children(
            ...chores.map((id) =>
              sort.item({ element: h.row.style({ id: `chore-${id}` }), id }).children(
                sort.handle({ element: h.row.style({ id: `handle-${id}` }), id }),
                h.text(`${id}${sort.dropPosition(id) === undefined ? "" : ` (${sort.dropPosition(id)})`}`)
              )
            )
          ),
          h.text.style({ id: "order" }).children(chores.join(",")),
          sort.status(h.text.style({ id: "status" })).children(
            sort.announcement === undefined ? "" : `${sort.announcement._tag} ${sort.announcement.id} ${sort.announcement.position}/${sort.announcement.count}`
          )
        )
    })
})

const keyOf = (key: string) => ({ key, shift: false, ctrl: false, alt: false, meta: false, mod: false })

describe("SortableList", () => {
  it.effect("moves a row with its handle and the keyboard", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Chores, {})
      expect(t.prop("chores", "role")).toBe("list")
      yield* t.press("handle-laundry")
      expect(t.text("status")).toBe("PickedUp laundry 2/4")
      yield* t.emitTo(t.find("handle-laundry")!, "keydown", keyOf("ArrowDown"))
      yield* t.emitTo(t.find("handle-laundry")!, "keydown", keyOf("ArrowDown"))
      expect(t.text("status")).toBe("Moved laundry 4/4")
      expect(t.text("chore-trash")).toContain("(after)")
      yield* t.press("handle-laundry")
      expect(t.text("order")).toBe("dishes,plants,trash,laundry")
      expect(t.text("status")).toBe("Dropped laundry 4/4")
      yield* t.press("handle-trash")
      yield* t.emitTo(t.find("handle-trash")!, "keydown", keyOf("Home"))
      yield* t.emitTo(t.find("handle-trash")!, "keydown", keyOf("Escape"))
      expect(t.text("order")).toBe("dishes,plants,trash,laundry")
      expect(t.text("status")).toBe("Cancelled trash 3/4")
      yield* t.press("handle-plants")
      yield* t.press("handle-dishes")
      expect(t.text("order")).toBe("plants,dishes,trash,laundry")
    }).pipe(Effect.scoped))

  it.effect("moves a row dragged by the pointer", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Chores, {})
      const row = t.find("chore-dishes")!
      expect(t.prop("chore-dishes", "gesture")).toEqual({ axis: "y", unit: true, slop: 4 })
      const drag = (phase: string, dy: number) => ({ phase, x: 10, y: 10 + dy, width: 200, height: 30, dx: 0, dy })
      yield* t.emitTo(row, "drag", drag("down", 0))
      yield* t.emitTo(row, "drag", drag("move", 2))
      expect(t.text("status")).toBe("")
      yield* t.emitTo(row, "drag", drag("move", 62))
      expect(t.text("status")).toBe("PickedUp dishes 3/4")
      yield* t.emitTo(row, "drag", drag("up", 62))
      expect(t.text("order")).toBe("laundry,plants,dishes,trash")
    }).pipe(Effect.scoped))
})

describe("VirtualGrid", () => {
  it.effect("draws the rows and columns Rune asks for", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Sheet, {})
      expect(t.prop("sheet", "scrollX")).toBe(true)
      expect(t.prop("grid", "w")).toBe(4000)
      expect(t.prop("body", "virtual")).toEqual({ count: 100, size: 30, overscan: 0, columns: { count: 50, size: 80, overscan: 0 } })
      const at = (start: number, end: number, offset: number) => ({
        start,
        end,
        first: start,
        last: end - 1,
        atStart: false,
        atEnd: false,
        offset,
        viewport: 90,
        length: 3000,
        scrolling: false,
        changed: true
      })
      yield* t.emitTo(t.find("body")!, "rows", { ...at(20, 23, 600), columns: at(10, 13, 800) })
      expect(t.find("c20-10")).toBeDefined()
      expect(t.find("c22-12")).toBeDefined()
      expect(t.find("c23-10")).toBeUndefined()
      expect(t.find("c20-13")).toBeUndefined()
      expect(t.prop("r20", "index")).toBe(20)
      expect(t.prop("r20", "pl")).toBe(800)
      expect(t.prop("r20", "pr")).toBe(4000 - 13 * 80)
      expect(t.prop("c20-10", "w")).toBe(80)
      expect(t.prop("r20", "role")).toBe("row")
    }).pipe(Effect.scoped))
})
