import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import { indexed, layout } from "./internal/parts.ts"
import { type Axis, lengthOf, requestKey, ScrollTo, sizeOf, targetOffset, windowOf } from "./internal/virtual.ts"

export const VirtualGridAxis = Schema.Struct({
  count: Schema.optional(Schema.Number),
  size: Schema.Number,
  sizes: Schema.optional(Schema.Array(Schema.Number)),
  overscan: Schema.optional(Schema.Number),
  initialCount: Schema.optional(Schema.Number),
  scrollTo: Schema.optional(ScrollTo)
})
export type VirtualGridAxis = typeof VirtualGridAxis.Type

export const VirtualGridProps = Schema.Struct({ rows: VirtualGridAxis, columns: VirtualGridAxis })
export type VirtualGridProps = typeof VirtualGridProps.Type

const Scrolled = {
  first: Schema.Number,
  last: Schema.Number,
  atStart: Schema.Boolean,
  atEnd: Schema.Boolean,
  offset: Schema.Number,
  height: Schema.Number,
  length: Schema.Number,
  scrolling: Schema.Boolean
}

export const VirtualGridEvents = UiSchema.TaggedEnum({ ScrolledColumns: Scrolled, ScrolledRows: Scrolled })
export type VirtualGridEvents = typeof VirtualGridEvents.Type

const VirtualGridMessage = UiSchema.TaggedEnum({
  ScrolledViewport: {
    x: Schema.Number,
    y: Schema.Number,
    viewportWidth: Schema.Number,
    viewportHeight: Schema.Number,
    contentWidth: Schema.Number,
    contentHeight: Schema.Number
  },
  RequestedScroll: { axis: Schema.Literals(["rows", "columns"]) },
  ScrolledTo: {}
})

const VirtualGridModel = Schema.Struct({ x: Schema.Number, y: Schema.Number, width: Schema.Number, height: Schema.Number })

const viewportRef = Rune.ref("virtual-grid-viewport")

const axisOf = (a: VirtualGridAxis): Axis => ({
  count: a.count ?? 0,
  size: a.size,
  sizes: a.sizes,
  overscan: a.overscan,
  initialCount: a.initialCount
})

/**
 * A grid that draws only the rows and columns near the visible part of its viewport, which
 * scrolls both ways. Draw a `row` for each index in `rows` inside `body`, and in each a `cell`
 * for each index in `columns`. Sizes are exact: `size`, or `sizes[index]`.
 */
export const VirtualGrid = Rune.component({
  name: "VirtualGrid",
  props: VirtualGridProps,
  model: VirtualGridModel,
  message: VirtualGridMessage,
  events: VirtualGridEvents
}).make({
  init: () => ({ x: 0, y: 0, width: 0, height: 0 }),
  update: {
    ScrolledViewport: ($, m) => {
      const report = (a: VirtualGridAxis, offset: number, viewport: number, moved: boolean) => {
        const w = windowOf(axisOf(a), offset, viewport)
        return { first: w.first, last: w.last, atStart: w.atStart, atEnd: w.atEnd, offset, height: viewport, length: w.length, scrolling: moved }
      }
      const rowsMoved = m.y !== $.model.y || m.viewportHeight !== $.model.height
      const columnsMoved = m.x !== $.model.x || m.viewportWidth !== $.model.width
      return $.set({ x: m.x, y: m.y, width: m.viewportWidth, height: m.viewportHeight }).emit(
        ...(rowsMoved ? [VirtualGridEvents.ScrolledRows(report($.props.rows, m.y, m.viewportHeight, m.y !== $.model.y))] : []),
        ...(columnsMoved ? [VirtualGridEvents.ScrolledColumns(report($.props.columns, m.x, m.viewportWidth, m.x !== $.model.x))] : [])
      )
    },
    RequestedScroll: ($, m) => {
      const rows = m.axis === "rows"
      const a = rows ? $.props.rows : $.props.columns
      if (a.scrollTo === undefined) return $.model
      const at = targetOffset(axisOf(a), a.scrollTo, rows ? $.model.y : $.model.x, rows ? $.model.height : $.model.width)
      if (at === undefined) return $.model
      const to = rows ? { x: $.model.x, y: at } : { x: at, y: $.model.y }
      return $.run(RuneCommand.scrollTo(viewportRef, { ...to, smooth: a.scrollTo.behavior === "smooth" }, () => VirtualGridMessage.ScrolledTo()))
    },
    ScrolledTo: ($) => $.model
  },
  subscriptions: ({ props }) => [
    props.rows.scrollTo !== undefined &&
    Subscription.make("scrollRows", requestKey(props.rows.scrollTo), () => Stream.make(VirtualGridMessage.RequestedScroll({ axis: "rows" }))),
    props.columns.scrollTo !== undefined &&
    Subscription.make("scrollColumns", requestKey(props.columns.scrollTo), () => Stream.make(VirtualGridMessage.RequestedScroll({ axis: "columns" })))
  ],
  parts: (p, model) => {
    const rowAxis = axisOf(p.props.rows)
    const columnAxis = axisOf(p.props.columns)
    const rows = windowOf(rowAxis, model.y, model.height)
    const columns = windowOf(columnAxis, model.x, model.width)
    return {
      rows: rows.items,
      columns: columns.items,
      viewport: p.part(["scroll"], (b) =>
        b.style({ scrollX: true }).ref(viewportRef).on("scroll", (s) => VirtualGridMessage.ScrolledViewport(s))),
      grid: p.part(layout, (b) => b.style({ role: "grid", w: lengthOf(columnAxis) })),
      body: p.part(layout, (b) => b.style({ role: "group", pt: rows.before, pb: rows.after })),
      row: indexed(p.part(layout, (b, index: number) =>
        b.style({ role: "row", h: sizeOf(rowAxis, index), pl: columns.before, pr: columns.after }))),
      cell: indexed(p.part(layout, (b, index: number) => b.style({ role: "gridcell", w: sizeOf(columnAxis, index) })))
    }
  }
})
