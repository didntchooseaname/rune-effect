import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { SortableList } from "@effect/ui-rune-kit/SortableList"
import { VirtualGrid } from "@effect/ui-rune-kit/VirtualGrid"
import { VirtualList, type VirtualListScrollTo } from "@effect/ui-rune-kit/VirtualList"
import { button, card } from "./ui.ts"

const ListsMessage = UiSchema.TaggedEnum({
  ScrolledInboxList: { first: Schema.Number, last: Schema.Number },
  PressedJump: {},
  ReorderedChoresList: { from: Schema.Number, to: Schema.Number }
})

const COUNT = 10000
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export const Lists = Rune.component({
  name: "Lists",
  model: Schema.Struct({ first: Schema.Number, last: Schema.Number, jumps: Schema.Number, chores: Schema.Array(Schema.String) }),
  message: ListsMessage
}).make({
  init: () => ({ first: 0, last: 0, jumps: 0, chores: ["Dishes", "Laundry", "Plants", "Trash"] }),
  update: {
    ScrolledInboxList: ($, m) => $.evolve({ first: () => m.first, last: () => m.last }),
    PressedJump: ($) => $.evolve({ jumps: (n) => n + 1 }),
    ReorderedChoresList: ($, m) =>
      $.evolve({
        chores: (chores) => {
          const next = [...chores]
          const [moved] = next.splice(m.from, 1)
          if (moved === undefined) return chores
          next.splice(m.to, 0, moved)
          return next
        }
      })
  },
  view: (h, model) => {
    const scrollTo: VirtualListScrollTo | undefined = model.jumps === 0
      ? undefined
      : { target: { _tag: "Index", index: 5000 }, align: "start", id: model.jumps }
    return h.col.style({ gap: 14 }).children(
      card(h, "SORTABLE LIST").children(
        SortableList(h, {
          props: { items: model.chores },
          onEmit: { Reordered: ({ from, to }) => ListsMessage.ReorderedChoresList({ from, to }) },
          view: (sort) =>
            h.col.style({ gap: 6 }).children(
              sort.list(h.col.style({ gap: 2, label: "Chores" })).children(
                ...model.chores.map((id) => {
                  const drop = sort.dropPosition(id)
                  return sort.item({
                    element: h.row.style({
                      id: `chore-${id}`,
                      h: 32,
                      gap: 8,
                      px: 8,
                      align: "center",
                      radius: 6,
                      fill: sort.moving?.id === id ? "press" : "transparent",
                      border: drop === undefined ? "transparent" : "accent"
                    }),
                    id
                  }).children(
                    sort.handle({ element: h.row.style({ id: `chore-${id}-handle`, px: 6, radius: 4, hover: "hover", label: `Move ${id}` }), id })
                      .children(h.text.style({ color: "text-secondary" }).children("::")),
                    h.text(id)
                  )
                })
              ),
              sort.status(h.text.style({ id: "chores-status", color: "text-secondary", size: 11 })).children(
                sort.announcement === undefined
                  ? "Drag a row, or press its handle and use the arrow keys."
                  : `${sort.announcement.id}: ${sort.announcement._tag === "PickedUp" ? "picked up" : sort.announcement._tag === "Moved" ? "moving to" : sort.announcement._tag === "Dropped" ? "dropped at" : "back at"} ${sort.announcement.position} of ${sort.announcement.count}`
              ),
              h.text.style({ id: "chores-order", size: 11 }).children(model.chores.join(", "))
            )
        })
      ),
      card(h, "VIRTUAL LIST").children(
        h.row.style({ gap: 8, align: "center" }).children(
          h.text.style({ id: "list-range", grow: 1, color: "text-secondary", size: 11 }).children(
            `Showing ${model.first + 1} to ${model.last + 1} of ${COUNT}`
          ),
          button(h, "list-jump").on("press", ListsMessage.PressedJump()).children(h.text("Go to 5001"))
        ),
        VirtualList(h, {
          props: { count: COUNT, itemSize: 28, measure: false, ...(scrollTo === undefined ? {} : { scrollTo }) },
          onEmit: { Scrolled: ({ first, last }) => ListsMessage.ScrolledInboxList({ first, last }) },
          view: (list) =>
            list.viewport(h.scroll.style({ id: "list-viewport", h: 160, radius: 6, border: "separator" })).children(
              list.list(h.col).children(
                ...list.items.map((i) =>
                  list.item({ element: h.row.key(String(i)).style({ id: `list-${i}`, px: 10, align: "center", hover: "hover" }), index: i })
                    .children(h.text(`Item ${i + 1}`))
                )
              )
            )
        })
      ),
      card(h, "VIRTUAL GRID").children(
        VirtualGrid(h, {
          props: { rows: { count: 1000, size: 26 }, columns: { count: letters.length, size: 72 } },
          view: (grid) =>
            grid.viewport(h.scroll.style({ id: "grid-viewport", h: 156, radius: 6, border: "separator" })).children(
              grid.grid(h.col).children(
                grid.body(h.col).children(
                  ...grid.rows.map((r) =>
                    grid.row({ element: h.row.key(String(r)), index: r }).children(
                      ...grid.columns.map((c) =>
                        grid.cell({ element: h.view.key(String(c)).style({ id: `cell-${r}-${c}`, px: 6, justify: "center" }), index: c })
                          .children(h.text.style({ size: 11, color: c === 0 ? "text-secondary" : "text" }).children(`${letters[c]}${r + 1}`))
                      )
                    )
                  )
                )
              )
            )
        })
      )
    )
  }
})
