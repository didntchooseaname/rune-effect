import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Slider } from "@effect/ui-rune-kit/Slider"
import { VirtualList, type VirtualListItem } from "@effect/ui-rune-kit/VirtualList"

// The operations of js-framework-benchmark, plus a long virtual list, a slider and a field that
// filters a menu as it is typed in.

const adjectives = [
  "pretty", "large", "big", "small", "tall", "short", "long", "handsome", "plain", "quaint", "clean", "elegant", "easy",
  "angry", "crazy", "helpful", "mushy", "odd", "unsightly", "adorable", "important", "inexpensive", "cheap", "expensive",
  "fancy"
]
const colours = ["red", "yellow", "blue", "green", "pink", "brown", "purple", "brown", "white", "black", "orange"]
const nouns = ["table", "chair", "house", "bbq", "desk", "car", "pony", "cookie", "sandwich", "burger", "pizza", "mouse", "keyboard"]

const Row = Schema.Struct({ id: Schema.Number, label: Schema.String })
type Row = typeof Row.Type

const Mode = Schema.Literals(["table", "list", "slider", "menu"])

const BenchModel = Schema.Struct({
  rows: Schema.Array(Row),
  selected: Schema.Number,
  nextId: Schema.Number,
  seed: Schema.Number,
  mode: Mode,
  value: Schema.Number,
  query: Schema.String
})
type BenchModel = typeof BenchModel.Type

export const BenchMessage = UiSchema.TaggedEnum({
  Run: { count: Schema.Number },
  Add: {},
  Update: {},
  Clear: {},
  Swap: {},
  Select: { id: Schema.Number },
  Remove: { id: Schema.Number },
  Show: { mode: Mode },
  Slid: { value: Schema.Number },
  Typed: { value: Schema.String }
})
type BenchMessage = typeof BenchMessage.Type

// A fixed-seed generator, so every run builds the same labels.
const random = (seed: number, max: number): [number, number] => {
  const next = (seed * 1103515245 + 12345) % 2147483648
  return [next % max, next]
}

const build = (model: BenchModel, count: number): { rows: ReadonlyArray<Row>; nextId: number; seed: number } => {
  let seed = model.seed
  let nextId = model.nextId
  const rows: Array<Row> = new Array(count)
  for (let i = 0; i < count; i++) {
    const [a, s1] = random(seed, adjectives.length)
    const [c, s2] = random(s1, colours.length)
    const [n, s3] = random(s2, nouns.length)
    seed = s3
    rows[i] = { id: nextId++, label: `${adjectives[a]} ${colours[c]} ${nouns[n]}` }
  }
  return { rows, nextId, seed }
}

const LIST_COUNT = 100_000

/** What the menu filters: every adjective with every colour and noun of the first few. */
const MENU: ReadonlyArray<string> = adjectives.flatMap((a) =>
  colours.slice(0, 5).flatMap((c) => nouns.slice(0, 8).map((n) => `${a} ${c} ${n}`))
)

const button = (h: Rune.H<BenchMessage>, id: string, message: BenchMessage) =>
  h.row.style({ id, px: 8, py: 4, radius: 4, fill: "card", role: "button" }).on("press", message).children(h.text(id))

const table = (h: Rune.H<BenchMessage>, model: BenchModel) =>
  h.scroll.style({ id: "table", grow: 1 }).children(
    h.col.style({ id: "rows" }).children(
      ...model.rows.map((row) =>
        h.row.key(String(row.id)).style({ h: 24, gap: 8, align: "center", selected: row.id === model.selected }).children(
          h.text.style({ w: 60 }).children(String(row.id)),
          h.text.style({ id: `l${row.id}`, grow: 1 }).on("press", BenchMessage.Select({ id: row.id })).children(row.label),
          h.view.style({ id: `x${row.id}`, w: 20, h: 20 }).on("press", BenchMessage.Remove({ id: row.id })).children(h.text("x"))
        )
      )
    )
  )

const line = (h: Rune.H<BenchMessage>, item: VirtualListItem, i: number) =>
  item({ element: h.row.key(String(i)).style({ px: 8, gap: 8, align: "center" }), index: i }).children(
    h.text.style({ w: 60 }).children(String(i)),
    h.text(`Item ${i}`)
  )

const list = (h: Rune.H<BenchMessage>) =>
  h.col.style({ grow: 1 }).children(
    VirtualList(h, {
      // Exact sizes, and nothing listens to `Scrolled`: scrolling alone, not a view that
      // follows it.
      props: { count: LIST_COUNT, itemSize: 24, measure: false },
      view: (v) =>
        v.viewport(h.scroll.style({ id: "list", grow: 1 })).children(
          v.list(h.col).children(
            ...v.items.map((i) => Rune.lazy(h, line, v.item, i))
          )
        )
    })
  )

const slider = (h: Rune.H<BenchMessage>, model: BenchModel) =>
  h.col.style({ gap: 8, pad: 16 }).children(
    Slider(h, {
      props: { value: model.value, min: 0, max: 1000, id: "slider" },
      onEmit: {
        Moved: ({ value }) => BenchMessage.Slid({ value: typeof value === "number" ? value : value[0]! }),
        Committed: () => undefined
      },
      view: (s) =>
        s.root(h.col).children(
          s.control(h.row.style({ w: 400, h: 24, align: "center" })).children(
            s.track(h.row.style({ w: "full", h: 6, radius: 3, fill: "control-track" })).children(
              s.indicator(h.view.style({ id: "fill", h: 6, radius: 3, fill: "accent" })),
              s.thumb(h.view.style({ w: 16, h: 16, radius: 8, fill: "white", border: "separator" }))
            )
          ),
          h.text.style({ id: "value" }).children(String(model.value))
        )
    })
  )

/** A launcher's work for each letter: a controlled field, a search of the menu and new rows. */
const menu = (h: Rune.H<BenchMessage>, model: BenchModel) => {
  const found = MENU.filter((name) => name.includes(model.query))
  return h.col.style({ id: "menu", gap: 8, pad: 16 }).children(
    h.input.style({ id: "query", w: 320, h: 32 }).value(model.query).on("input", ({ value }) => BenchMessage.Typed({ value })),
    h.text.style({ id: "found" }).children(String(found.length)),
    h.col.children(
      ...found.slice(0, 12).map((name, i) =>
        h.row.key(name).style({ h: 28, px: 8, gap: 8, radius: 6, align: "center", selected: i === 0, hoverFill: "hover" }).children(
          h.view.style({ w: 14, h: 14, radius: 4, fill: "accent" }),
          h.text.style({ grow: 1 }).children(name)
        )
      )
    )
  )
}

export const Bench = Rune.component({ name: "Bench", model: BenchModel, message: BenchMessage }).make({
  init: () => ({ rows: [], selected: 0, nextId: 1, seed: 42, mode: "table", value: 0, query: "" }),
  update: {
    Run: ($, { count }) => {
      const next = build($.model, count)
      return $.set({ ...$.model, ...next, selected: 0 })
    },
    Add: ($) => {
      const next = build($.model, 1000)
      return $.set({ ...$.model, ...next, rows: [...$.model.rows, ...next.rows] })
    },
    Update: ($) =>
      $.evolve({ rows: (rows) => rows.map((row, i) => (i % 10 === 0 ? { id: row.id, label: `${row.label} !!!` } : row)) }),
    Clear: ($) => $.evolve({ rows: () => [], selected: () => 0 }),
    Swap: ($) =>
      $.evolve({
        rows: (rows) => {
          if (rows.length < 999) return rows
          const next = [...rows]
          const a = next[1]!
          next[1] = next[998]!
          next[998] = a
          return next
        }
      }),
    Select: ($, { id }) => $.evolve({ selected: () => id }),
    Remove: ($, { id }) => $.evolve({ rows: (rows) => rows.filter((row) => row.id !== id) }),
    Show: ($, { mode }) => $.evolve({ mode: () => mode }),
    Slid: ($, { value }) => $.evolve({ value: () => value }),
    Typed: ($, { value }) => $.evolve({ query: () => value })
  },
  view: (h, model) =>
    h.col.style({ w: "full", h: "full", fill: "bg" }).children(
      h.row.style({ gap: 4, pad: 4, wrap: true }).children(
        button(h, "run", BenchMessage.Run({ count: 1000 })),
        button(h, "runlots", BenchMessage.Run({ count: 10000 })),
        button(h, "add", BenchMessage.Add()),
        button(h, "update", BenchMessage.Update()),
        button(h, "clear", BenchMessage.Clear()),
        button(h, "swaprows", BenchMessage.Swap()),
        button(h, "show-table", BenchMessage.Show({ mode: "table" })),
        button(h, "show-list", BenchMessage.Show({ mode: "list" })),
        button(h, "show-slider", BenchMessage.Show({ mode: "slider" })),
        button(h, "show-menu", BenchMessage.Show({ mode: "menu" }))
      ),
      h.text.style({ id: "count" }).children(String(model.rows.length)),
      model.mode === "table"
        ? table(h, model)
        : model.mode === "list"
        ? list(h)
        : model.mode === "slider"
        ? slider(h, model)
        : menu(h, model)
    )
})
