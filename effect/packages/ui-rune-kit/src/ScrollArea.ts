import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import { clamp, layout, ownId, reading } from "./internal/parts.ts"

export const ScrollAreaOrientation = Schema.Literals(["vertical", "horizontal"])
export type ScrollAreaOrientation = typeof ScrollAreaOrientation.Type

export const ScrollAreaOverflowEdgeThreshold = Schema.Union([
  Schema.Number,
  Schema.Struct({
    xStart: Schema.optional(Schema.Number),
    xEnd: Schema.optional(Schema.Number),
    yStart: Schema.optional(Schema.Number),
    yEnd: Schema.optional(Schema.Number)
  })
])
export type ScrollAreaOverflowEdgeThreshold = typeof ScrollAreaOverflowEdgeThreshold.Type

export const ScrollAreaProps = Schema.Struct({
  overflowEdgeThreshold: Schema.optional(ScrollAreaOverflowEdgeThreshold)
})
export type ScrollAreaProps = typeof ScrollAreaProps.Type

const Axis = Schema.Literals(["x", "y"])

const ScrollAreaMessage = UiSchema.TaggedEnum({
  Scrolled: {
    x: Schema.Number,
    y: Schema.Number,
    viewportWidth: Schema.Number,
    viewportHeight: Schema.Number,
    contentWidth: Schema.Number,
    contentHeight: Schema.Number
  },
  Hovered: { inside: Schema.Boolean },
  StoppedScrolling: { axis: Axis },
  MeasuredTrack: { axis: Axis, length: Schema.Number },
  DraggedThumb: { axis: Axis, phase: Schema.String, travel: Schema.Number },
  PressedTrack: { axis: Axis, at: Schema.Number },
  ScrolledTo: {}
})

const ScrollAreaModel = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  viewportWidth: Schema.Number,
  viewportHeight: Schema.Number,
  contentWidth: Schema.Number,
  contentHeight: Schema.Number,
  hovering: Schema.Boolean,
  scrollingX: Schema.Boolean,
  scrollingY: Schema.Boolean,
  trackX: Schema.Number,
  trackY: Schema.Number,
  /** The offset a thumb drag started from. */
  grabbed: Schema.Number
})
type Model = typeof ScrollAreaModel.Type
type Axis = typeof Axis.Type

const MIN_THUMB_SIZE = 16
const SCROLL_TIMEOUT = 500

const StopScrolling = Command.make(
  "ScrollArea.stopScrolling",
  { args: { axis: Axis }, mode: "switch", group: ["axis"] },
  ({ axis }) => Effect.as(Effect.sleep(SCROLL_TIMEOUT), ScrollAreaMessage.StoppedScrolling({ axis }))
)

const viewportRef = Rune.ref("scroll-area-viewport")

const thresholdsOf = (t: ScrollAreaOverflowEdgeThreshold | undefined) => {
  const all = typeof t === "number" ? { xStart: t, xEnd: t, yStart: t, yEnd: t } : t ?? {}
  return { xStart: all.xStart ?? 0, xEnd: all.xEnd ?? 0, yStart: all.yStart ?? 0, yEnd: all.yEnd ?? 0 }
}

/** Where an axis stands: its offset, how far it can scroll, its viewport and content, and its thumb. */
const axisOf = (model: Model, axis: Axis) => {
  const offset = axis === "x" ? model.x : model.y
  const viewport = axis === "x" ? model.viewportWidth : model.viewportHeight
  const content = axis === "x" ? model.contentWidth : model.contentHeight
  const track = (axis === "x" ? model.trackX : model.trackY) || viewport
  const max = Math.max(0, content - viewport)
  const thumb = content > 0 ? Math.min(track, Math.max(MIN_THUMB_SIZE, track * viewport / content)) : track
  const room = Math.max(0, track - thumb)
  return { offset, viewport, content, track, max, thumb, room, thumbOffset: max > 0 ? room * clamp(offset, 0, max) / max : 0 }
}

/**
 * A scroll viewport with scrollbars drawn by the consumer, and the overflow state of each edge.
 * Dragging a thumb or pressing its track scrolls the viewport.
 */
export const ScrollArea = Rune.component({
  name: "ScrollArea",
  props: ScrollAreaProps,
  model: ScrollAreaModel,
  message: ScrollAreaMessage
}).make({
  init: () => ({
    x: 0,
    y: 0,
    viewportWidth: 0,
    viewportHeight: 0,
    contentWidth: 0,
    contentHeight: 0,
    hovering: false,
    scrollingX: false,
    scrollingY: false,
    trackX: 0,
    trackY: 0,
    grabbed: 0
  }),
  update: {
    Scrolled: ($, m) => {
      const movedX = m.x !== $.model.x
      const movedY = m.y !== $.model.y
      const next = {
        ...$.model,
        x: m.x,
        y: m.y,
        viewportWidth: m.viewportWidth,
        viewportHeight: m.viewportHeight,
        contentWidth: m.contentWidth,
        contentHeight: m.contentHeight,
        scrollingX: $.model.scrollingX || movedX,
        scrollingY: $.model.scrollingY || movedY
      }
      const stops = [
        ...(movedX ? [StopScrolling.make({ axis: "x" })] : []),
        ...(movedY ? [StopScrolling.make({ axis: "y" })] : [])
      ]
      return $.set(next).run(...stops)
    },
    Hovered: ($, m) => $.evolve({ hovering: () => m.inside }),
    StoppedScrolling: ($, m) => (m.axis === "x" ? $.evolve({ scrollingX: () => false }) : $.evolve({ scrollingY: () => false })),
    MeasuredTrack: ($, m) => (m.axis === "x" ? $.evolve({ trackX: () => m.length }) : $.evolve({ trackY: () => m.length })),
    DraggedThumb: ($, m) => {
      const a = axisOf($.model, m.axis)
      if (m.phase === "down") return $.evolve({ grabbed: () => a.offset })
      if (a.room <= 0) return $.model
      const to = clamp($.model.grabbed + m.travel * a.max / a.room, 0, a.max)
      return $.run(scrollTo($.model, m.axis, to))
    },
    PressedTrack: ($, m) => {
      const a = axisOf($.model, m.axis)
      if (a.room <= 0) return $.model
      return $.run(scrollTo($.model, m.axis, clamp((m.at - a.thumb / 2) * a.max / a.room, 0, a.max)))
    },
    ScrolledTo: ($) => $.model
  },
  parts: (p, model) => {
    const t = thresholdsOf(p.props.overflowEdgeThreshold)
    const x = axisOf(model, "x")
    const y = axisOf(model, "y")
    const hasOverflowX = x.max > 0
    const hasOverflowY = y.max > 0
    // A thumb names the viewport it scrolls, which the view draws before its scrollbars.
    let viewportId = p.id("viewport")
    const viewportPart = p.part(["scroll"], (b, id: string) =>
      b.style({ id }).ref(viewportRef).on("scroll", (s) => ScrollAreaMessage.Scrolled(s)))
    const scrollbarPart = p.part(layout, (b, axis: Axis) =>
      b.style({ role: "scrollbar", orientation: axis === "x" ? "horizontal" : "vertical", range: [axis === "x" ? x.offset : y.offset, 0, (axis === "x" ? x : y).max] })
        .on("layout", (r) => ScrollAreaMessage.MeasuredTrack({ axis, length: axis === "x" ? r.width : r.height }))
        .on("drag", (d) => (d.phase === "down" ? ScrollAreaMessage.PressedTrack({ axis, at: axis === "x" ? d.x : d.y }) : undefined)))
    // The thumb moves as a live value, and Rune scrolls the viewport as it drags.
    const thumbPart = p.part(layout, (b, axis: Axis) => {
      const a = axis === "x" ? x : y
      const gesture = { axis, scroll: viewportId, ratio: a.room > 0 ? a.max / a.room : 0 }
      return b.style(axis === "x" ? { w: a.thumb, translate: [a.thumbOffset, 0], gesture } : { h: a.thumb, translate: [0, a.thumbOffset], gesture })
        .on("drag", (d) => ScrollAreaMessage.DraggedThumb({ axis, phase: d.phase, travel: axis === "x" ? d.dx : d.dy }))
    })
    return {
      scrolling: model.scrollingX || model.scrollingY,
      scrollingX: model.scrollingX,
      scrollingY: model.scrollingY,
      hovering: model.hovering,
      hasOverflowX,
      hasOverflowY,
      overflowXStart: x.offset > t.xStart,
      overflowXEnd: x.max - x.offset > t.xEnd,
      overflowYStart: y.offset > t.yStart,
      overflowYEnd: y.max - y.offset > t.yEnd,
      cornerHidden: !(hasOverflowX && hasOverflowY),
      root: p.part(layout, (b) => b.on("hover", ({ inside }) => ScrollAreaMessage.Hovered({ inside }))),
      viewport: reading(viewportPart, (b) => (viewportId = ownId(b) ?? viewportId)),
      content: p.part(layout, (b) => b),
      /** The track with its thumb inside; `undefined` while its axis doesn't overflow, unless `keepMounted`. */
      scrollbar: View.wrapPart(
        scrollbarPart,
        <B extends View.PartTarget<"view" | "row" | "col">, T extends View.PartTarget<"view" | "row" | "col">>(
          { element, keepMounted, orientation, thumb }: {
            readonly element: B
            readonly thumb: T
            readonly orientation?: ScrollAreaOrientation | undefined
            readonly keepMounted?: boolean | undefined
          }
        ): ReturnType<B["attr"]> | undefined => {
          const axis: Axis = orientation === "horizontal" ? "x" : "y"
          if (keepMounted !== true && !(axis === "x" ? hasOverflowX : hasOverflowY)) return undefined
          const track = scrollbarPart(element, axis) as any
          return track.children(thumbPart(thumb, axis))
        }
      ),
      corner: <B extends View.PartTarget<"view" | "row" | "col">>(element: B) =>
        hasOverflowX && hasOverflowY ? (element as unknown as ReturnType<B["attr"]>) : undefined
    }
  }
})

const scrollTo = (model: Model, axis: Axis, to: number) =>
  RuneCommand.scrollTo(viewportRef, axis === "x" ? { x: to, y: model.y } : { x: model.x, y: to }, () => ScrollAreaMessage.ScrolledTo())
