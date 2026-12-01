import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { VirtualGrid } from "@effect/ui-rune-kit/VirtualGrid"
import { VirtualList, type VirtualListScrollTo } from "@effect/ui-rune-kit/VirtualList"
import { button, card } from "./ui.ts"

const Msg = UiSchema.TaggedEnum({
  Scrolled: { first: Schema.Number, last: Schema.Number },
  Jump: {}
})

const COUNT = 10000
const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

export const Lists = Rune.component({
  name: "Lists",
  model: Schema.Struct({ first: Schema.Number, last: Schema.Number, jumps: Schema.Number }),
  message: Msg
}).make({
  init: () => ({ first: 0, last: 0, jumps: 0 }),
  update: {
    Scrolled: ($, m) => $.evolve({ first: () => m.first, last: () => m.last }),
    Jump: ($) => $.evolve({ jumps: (n) => n + 1 })
  },
  view: (h, model) => {
    const scrollTo: VirtualListScrollTo | undefined = model.jumps === 0
      ? undefined
      : { target: { _tag: "Index", index: 5000 }, align: "start", id: model.jumps }
    return h.col.style({ gap: 14 }).children(
      card(h, "VIRTUAL LIST").children(
        h.row.style({ gap: 8, align: "center" }).children(
          h.text.style({ id: "list-range", grow: 1, color: "text-secondary", size: 11 }).children(
            `Showing ${model.first + 1} to ${model.last + 1} of ${COUNT}`
          ),
          button(h, "list-jump").on("press", Msg.Jump()).children(h.text("Go to 5001"))
        ),
        VirtualList(h, {
          props: { count: COUNT, itemSize: 28, ...(scrollTo === undefined ? {} : { scrollTo }) },
          onEmit: { Scrolled: ({ first, last }) => Msg.Scrolled({ first, last }) },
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
