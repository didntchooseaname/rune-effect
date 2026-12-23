import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import { type Indexed, layout, type LayoutTag, styled } from "./internal/parts.ts"
import { Align, alignOf, type Axis, range, Rows, requestKey, ScrollTarget, ScrollTo, sizeOf, specOf } from "./internal/virtual.ts"

export const VirtualListScrollTarget = ScrollTarget
export type VirtualListScrollTarget = ScrollTarget
export const VirtualListAlign = Align
export type VirtualListAlign = Align
export const VirtualListScrollTo = ScrollTo
export type VirtualListScrollTo = ScrollTo

export const VirtualListProps = Schema.Struct({
  count: Schema.optional(Schema.Number),
  itemSize: Schema.Number,
  sizes: Schema.optional(Schema.Array(Schema.Number)),
  measure: Schema.optional(Schema.Boolean),
  keys: Schema.optional(Schema.Array(Schema.String)),
  overscan: Schema.optional(Schema.Number),
  initialCount: Schema.optional(Schema.Number),
  scrollTo: Schema.optional(ScrollTo),
  horizontal: Schema.optional(Schema.Boolean)
})
export type VirtualListProps = typeof VirtualListProps.Type

const Scrolled = {
  first: Schema.Number,
  last: Schema.Number,
  atStart: Schema.Boolean,
  atEnd: Schema.Boolean,
  offset: Schema.Number,
  height: Schema.Number,
  length: Schema.Number,
  scrolling: Schema.Boolean,
  /**
   * How far the viewport's start is into `first`: the `offset` of an `Index` or `Key` target that
   * comes back to the same place.
   */
  firstOffset: Schema.Number
}

export const VirtualListEvents = UiSchema.TaggedEnum({ Scrolled })
export type VirtualListEvents = typeof VirtualListEvents.Type

const VirtualListMessage = UiSchema.TaggedEnum({
  ChangedRows: Rows,
  RequestedScroll: {},
  ScrolledTo: {}
})

const VirtualListModel = Schema.Struct({
  start: Schema.Number,
  end: Schema.Number,
  atStart: Schema.Boolean,
  atEnd: Schema.Boolean,
  scrolling: Schema.Boolean
})

const viewportRef = Rune.ref("virtual-list-viewport")
const listRef = Rune.ref("virtual-list")

const axisOf = (props: VirtualListProps): Axis => ({
  count: props.count ?? props.keys?.length ?? 0,
  size: props.itemSize,
  sizes: props.sizes,
  overscan: props.overscan,
  initialCount: props.initialCount,
  keys: props.keys
})

/** `item`, as a row drawn on its own takes it. */
export type VirtualListItem = Indexed<LayoutTag>

const measured: VirtualListItem = styled(layout, (index) => ({ role: "listitem", index }))
const uniform = {}
const items = new WeakMap<object, Map<string, VirtualListItem>>()

/** A list's `item`: the same function while its sizes are, for `Rune.lazy` to be given. */
const itemOf = (axis: Axis, exact: boolean, horizontal: boolean): VirtualListItem => {
  if (!exact) return measured
  const of = axis.sizes ?? uniform
  let known = items.get(of)
  // One entry for each size in use; a size that changes all the time (a zoom) starts over.
  if (known === undefined || known.size > 32) items.set(of, known = new Map())
  const key = `${horizontal ? "w" : "h"}${axis.size}`
  let item = known.get(key)
  if (item === undefined) {
    known.set(key, item = styled(layout, (index) => ({ role: "listitem", index, [horizontal ? "w" : "h"]: sizeOf(axis, index) })))
  }
  return item
}

/**
 * A list that draws only the items near the visible part of its viewport. Rune lays the list out
 * and scrolls it, and asks for items only when the ones it needs move, so scrolling runs no
 * JavaScript. Draw an `item` for each index in `items`. Items are measured, starting from
 * `itemSize` (or `sizes[index]`); with `measure: false` those sizes are exact.
 *
 * Each time it asks, the view draws every item it holds again. `Rune.lazy` keeps those already
 * drawn, so a fast scroll builds the new ones alone: `v.items.map((i) => Rune.lazy(h, line, v.item, rows[i], i))`,
 * where `line` is a function of the module that ends in `item({ element, index: i })`.
 *
 * To come back to a place after a remount, keep `first` and `firstOffset` from `Scrolled` and ask
 * for `Index` (or `Key`) with that `offset`: an `Offset` target would land elsewhere once the items
 * above are only estimated. Like `offset`, `firstOffset` is as of the last `Scrolled`, which comes
 * when what shows changes and when a scroll ends. Rune places an item's offset on vertical lists.
 */
export const VirtualList = Rune.component({
  name: "VirtualList",
  props: VirtualListProps,
  model: VirtualListModel,
  message: VirtualListMessage,
  events: VirtualListEvents
}).make({
  init: () => ({ start: 0, end: -1, atStart: true, atEnd: false, scrolling: false }),
  update: {
    ChangedRows: ($, m) => {
      const model = $.model
      const same = model.start === m.start && model.end === m.end && model.atStart === m.atStart && model.atEnd === m.atEnd &&
        model.scrolling === m.scrolling
      const step = same ? $ : $.set({ start: m.start, end: m.end, atStart: m.atStart, atEnd: m.atEnd, scrolling: m.scrolling })
      if (!m.changed) return same ? $.model : step
      const { atEnd, atStart, first, last, length, offset, scrolling, viewport } = m
      const firstOffset = m.firstOffset ?? 0
      return step.emit(
        VirtualListEvents.Scrolled({ first, last, atStart, atEnd, offset, height: viewport, length, scrolling, firstOffset })
      )
    },
    RequestedScroll: ($) => {
      const to = $.props.scrollTo
      if (to === undefined) return $.model
      const smooth = to.behavior === "smooth"
      const done = () => VirtualListMessage.ScrolledTo()
      switch (to.target._tag) {
        case "End":
          return $.run(RuneCommand.scrollToItem(listRef, { index: -1, smooth }, done))
        case "Offset": {
          const at = Math.max(0, to.target.offset)
          return $.run(RuneCommand.scrollTo(viewportRef, $.props.horizontal === true ? { x: at, y: 0, smooth } : { x: 0, y: at, smooth }, done))
        }
        case "Index":
        case "Key": {
          const axis = axisOf($.props)
          const index = to.target._tag === "Index" ? to.target.index : (axis.keys ?? []).indexOf(to.target.key)
          if (index < 0 || index >= axis.count) return $.model
          const offset = to.target.offset
          const at = { index, align: alignOf(to), smooth, ...(offset === undefined ? {} : { offset }) }
          return $.run(RuneCommand.scrollToItem(listRef, at, done))
        }
      }
    },
    ScrolledTo: ($) => $.model
  },
  subscriptions: ({ props }) => [
    props.scrollTo !== undefined &&
    Subscription.make("scrollTo", requestKey(props.scrollTo), () => Stream.make(VirtualListMessage.RequestedScroll()))
  ],
  parts: (p, model) => {
    const axis = axisOf(p.props)
    const horizontal = p.props.horizontal === true
    const exact = p.props.measure === false
    const items = range(axis, model.start, model.end)
    return {
      items,
      count: axis.count,
      atStart: model.atStart,
      atEnd: model.atEnd,
      scrolling: model.scrolling,
      viewport: p.part(["scroll"], (b) => b.style(horizontal ? { scrollX: true } : {}).ref(viewportRef)),
      list: p.part(layout, (b) =>
        b.style({ role: "list", virtual: specOf(axis, { horizontal }) }).ref(listRef).on("rows", (r) => VirtualListMessage.ChangedRows(r))),
      item: itemOf(axis, exact, horizontal)
    }
  }
})
