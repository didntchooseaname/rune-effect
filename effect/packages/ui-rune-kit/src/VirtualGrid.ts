import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import { indexed, layout } from "./internal/parts.ts"
import {
  alignOf,
  type Axis,
  lengthOf,
  offsetOf,
  range,
  requestKey,
  Rows,
  ScrollTo,
  sizeOf,
  specOf,
  targetOffset
} from "./internal/virtual.ts"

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
  scrolling: Schema.Boolean,
  /** How far the viewport's start is into `first`: the `offset` of an `Index` target that comes back to it. */
  firstOffset: Schema.Number
}

export const VirtualGridEvents = UiSchema.TaggedEnum({ ScrolledColumns: Scrolled, ScrolledRows: Scrolled })
export type VirtualGridEvents = typeof VirtualGridEvents.Type

const VirtualGridMessage = UiSchema.TaggedEnum({
  ChangedRows: Rows,
  RequestedScroll: { axis: Schema.Literals(["rows", "columns"]) },
  ScrolledTo: {}
})

const Span = Schema.Struct({ start: Schema.Number, end: Schema.Number, offset: Schema.Number, viewport: Schema.Number })
type Span = typeof Span.Type

const VirtualGridModel = Schema.Struct({ rows: Span, columns: Span })

const viewportRef = Rune.ref("virtual-grid-viewport")
const bodyRef = Rune.ref("virtual-grid-body")

const axisOf = (a: VirtualGridAxis): Axis => ({
  count: a.count ?? 0,
  size: a.size,
  sizes: a.sizes,
  overscan: a.overscan,
  initialCount: a.initialCount
})

const initial: Span = { start: 0, end: -1, offset: 0, viewport: 0 }

/**
 * A grid that draws only the rows and columns near the visible part of its viewport, which
 * scrolls both ways. Rune lays out and scrolls the rows itself and asks for rows and columns only
 * when the ones it needs move. Draw a `row` for each index in `rows` inside `body`, and in each a
 * `cell` for each index in `columns`. Sizes are exact: `size`, or `sizes[index]`. An `Index` target
 * with the `firstOffset` an event reported for its `first` comes back to the same place.
 */
export const VirtualGrid = Rune.component({
  name: "VirtualGrid",
  props: VirtualGridProps,
  model: VirtualGridModel,
  message: VirtualGridMessage,
  events: VirtualGridEvents
}).make({
  init: () => ({ rows: initial, columns: initial }),
  update: {
    ChangedRows: ($, m) => {
      const columns = m.columns
      const model = $.model
      // Only new ranges draw anything: where the columns stand is kept with them, for `scrollTo`.
      const rowsMoved = m.start !== model.rows.start || m.end !== model.rows.end
      const columnsMoved = columns !== undefined && (columns.start !== model.columns.start || columns.end !== model.columns.end)
      const next = {
        rows: rowsMoved ? { start: m.start, end: m.end, offset: m.offset, viewport: m.viewport } : model.rows,
        columns: columnsMoved ? { start: columns.start, end: columns.end, offset: columns.offset, viewport: columns.viewport } : model.columns
      }
      const scrolled = (a: typeof m | NonNullable<typeof columns>) => ({
        first: a.first,
        last: a.last,
        atStart: a.atStart,
        atEnd: a.atEnd,
        offset: a.offset,
        height: a.viewport,
        length: a.length,
        scrolling: a.scrolling,
        firstOffset: a.firstOffset ?? 0
      })
      const events = [
        ...(m.changed ? [VirtualGridEvents.ScrolledRows(scrolled(m))] : []),
        ...(columns?.changed === true ? [VirtualGridEvents.ScrolledColumns(scrolled(columns))] : [])
      ]
      if (!rowsMoved && !columnsMoved) return events.length === 0 ? model : $.emit(...events)
      return $.set(next).emit(...events)
    },
    RequestedScroll: ($, m) => {
      const done = () => VirtualGridMessage.ScrolledTo()
      if (m.axis === "rows") {
        const to = $.props.rows.scrollTo
        if (to === undefined) return $.model
        const smooth = to.behavior === "smooth"
        switch (to.target._tag) {
          case "End":
            return $.run(RuneCommand.scrollToItem(bodyRef, { index: -1, smooth }, done))
          case "Offset":
            return $.run(RuneCommand.scrollTo(viewportRef, { x: NaN, y: Math.max(0, to.target.offset), smooth }, done))
          default: {
            const index = to.target._tag === "Index" ? to.target.index : -1
            if (index < 0 || index >= ($.props.rows.count ?? 0)) return $.model
            const offset = to.target.offset
            const at = { index, align: alignOf(to), smooth, ...(offset === undefined ? {} : { offset }) }
            return $.run(RuneCommand.scrollToItem(bodyRef, at, done))
          }
        }
      }
      const to = $.props.columns.scrollTo
      if (to === undefined) return $.model
      const at = targetOffset(axisOf($.props.columns), to, $.model.columns.offset, $.model.columns.viewport)
      if (at === undefined) return $.model
      return $.run(RuneCommand.scrollTo(viewportRef, { x: at, y: NaN, smooth: to.behavior === "smooth" }, done))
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
    const rows = range(rowAxis, model.rows.start, model.rows.end)
    const columns = range(columnAxis, model.columns.start, model.columns.end)
    const before = columns.length === 0 ? 0 : offsetOf(columnAxis, columns[0]!)
    const after = columns.length === 0 ? 0 : Math.max(0, lengthOf(columnAxis) - offsetOf(columnAxis, columns[columns.length - 1]! + 1))
    return {
      rows,
      columns,
      viewport: p.part(["scroll"], (b) => b.style({ scrollX: true }).ref(viewportRef)),
      grid: p.part(layout, (b) => b.style({ role: "grid", w: lengthOf(columnAxis) })),
      body: p.part(layout, (b) =>
        b.style({ role: "group", virtual: specOf(rowAxis, { columns: columnAxis }) }).ref(bodyRef).on(
          "rows",
          (r) => VirtualGridMessage.ChangedRows(r)
        )),
      row: indexed(p.part(layout, (b, index: number) =>
        b.style({ role: "row", index, h: sizeOf(rowAxis, index), pl: before, pr: after }))),
      cell: indexed(p.part(layout, (b, index: number) => b.style({ role: "gridcell", index, w: sizeOf(columnAxis, index) })))
    }
  }
})
