import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Command from "effect/ui/Command"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import { indexed, layout } from "./internal/parts.ts"
import { Align, type Axis, requestKey, ScrollTarget, ScrollTo, sizeOf, targetOffset, windowOf } from "./internal/virtual.ts"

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
  scrolling: Schema.Boolean
}

export const VirtualListEvents = UiSchema.TaggedEnum({ Scrolled })
export type VirtualListEvents = typeof VirtualListEvents.Type

const VirtualListMessage = UiSchema.TaggedEnum({
  ScrolledViewport: {
    x: Schema.Number,
    y: Schema.Number,
    viewportWidth: Schema.Number,
    viewportHeight: Schema.Number,
    contentWidth: Schema.Number,
    contentHeight: Schema.Number
  },
  StoppedScrolling: {},
  RequestedScroll: {},
  ScrolledTo: {}
})

const VirtualListModel = Schema.Struct({ offset: Schema.Number, viewport: Schema.Number, scrolling: Schema.Boolean })

const StopScrolling = Command.make(
  "VirtualList.stopScrolling",
  { args: {}, mode: "switch" },
  () => Effect.as(Effect.sleep(150), VirtualListMessage.StoppedScrolling())
)

const viewportRef = Rune.ref("virtual-list-viewport")

const axisOf = (props: VirtualListProps): Axis => ({
  count: props.count ?? props.keys?.length ?? 0,
  size: props.itemSize,
  sizes: props.sizes,
  overscan: props.overscan,
  initialCount: props.initialCount,
  keys: props.keys
})

/**
 * A list that draws only the items near the visible part of its viewport, with room left
 * before and after them so the viewport scrolls over the whole list. Draw an `item` for each
 * index in `items`; each is `itemSize` long, or `sizes[index]`.
 */
export const VirtualList = Rune.component({
  name: "VirtualList",
  props: VirtualListProps,
  model: VirtualListModel,
  message: VirtualListMessage,
  events: VirtualListEvents
}).make({
  init: () => ({ offset: 0, viewport: 0, scrolling: false }),
  update: {
    ScrolledViewport: ($, m) => {
      const horizontal = $.props.horizontal === true
      const offset = horizontal ? m.x : m.y
      const viewport = horizontal ? m.viewportWidth : m.viewportHeight
      const moved = offset !== $.model.offset
      const w = windowOf(axisOf($.props), offset, viewport)
      const scrolling = $.model.scrolling || moved
      return $.set({ offset, viewport, scrolling })
        .run(...(moved ? [StopScrolling.make({})] : []))
        .emit(VirtualListEvents.Scrolled({ first: w.first, last: w.last, atStart: w.atStart, atEnd: w.atEnd, offset, height: viewport, length: w.length, scrolling }))
    },
    StoppedScrolling: ($) => $.evolve({ scrolling: () => false }),
    RequestedScroll: ($) => {
      const to = $.props.scrollTo
      if (to === undefined) return $.model
      const at = targetOffset(axisOf($.props), to, $.model.offset, $.model.viewport)
      if (at === undefined || at === $.model.offset) return $.model
      const xy = $.props.horizontal === true ? { x: at, y: 0 } : { x: 0, y: at }
      return $.run(RuneCommand.scrollTo(viewportRef, { ...xy, smooth: to.behavior === "smooth" }, () => VirtualListMessage.ScrolledTo()))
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
    const w = windowOf(axis, model.offset, model.viewport)
    return {
      items: w.items,
      count: axis.count,
      atStart: w.atStart,
      atEnd: w.atEnd,
      scrolling: model.scrolling,
      viewport: p.part(["scroll"], (b) =>
        b.style(horizontal ? { scrollX: true } : {}).ref(viewportRef).on("scroll", (s) => VirtualListMessage.ScrolledViewport(s))),
      list: p.part(layout, (b) => b.style({ role: "list", ...(horizontal ? { pl: w.before, pr: w.after } : { pt: w.before, pb: w.after }) })),
      item: indexed(p.part(layout, (b, index: number) => {
        const size = sizeOf(axis, index)
        return b.style({ role: "listitem", ...(horizontal ? { w: size } : { h: size }) })
      }))
    }
  }
})
