import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { clamp, heading, layout, mounted, ownId, reading, text } from "./internal/parts.ts"
import { restingSnap, type Snap, snapsOf } from "./internal/snap.ts"
import * as Motion from "./Motion.ts"

export const DrawerSwipeDirection = Schema.Literals(["up", "down", "left", "right"])
export type DrawerSwipeDirection = typeof DrawerSwipeDirection.Type

/**
 * How much of a drawer shows at a snap point: a number up to `1` is a share of the window's
 * height, a larger number is points, and a string is a length in `px` or `rem`.
 */
export const DrawerSnapPoint = Schema.Union([Schema.Number, Schema.String])
export type DrawerSnapPoint = typeof DrawerSnapPoint.Type

export const DrawerProps = Schema.Struct({
  open: Schema.Boolean,
  modal: Schema.optional(Schema.Boolean),
  disablePointerDismissal: Schema.optional(Schema.Boolean),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  keepMounted: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String),
  swipeDirection: Schema.optional(DrawerSwipeDirection),
  snapPoints: Schema.optional(Schema.Array(DrawerSnapPoint)),
  snapPoint: Schema.optional(Schema.NullOr(DrawerSnapPoint)),
  snapToSequentialPoints: Schema.optional(Schema.Boolean)
})
export type DrawerProps = typeof DrawerProps.Type

export const DrawerDismissReason = Schema.Literals(["trigger-press", "outside-press", "escape-key", "close-press", "swipe"])
export type DrawerDismissReason = typeof DrawerDismissReason.Type

export const DrawerOpenReason = Schema.Literals(["trigger-press", "swipe"])
export type DrawerOpenReason = typeof DrawerOpenReason.Type

export const DrawerEvents = UiSchema.TaggedEnum({
  RequestedClose: { reason: DrawerDismissReason },
  RequestedOpen: { triggerId: Schema.NullOr(Schema.String), reason: DrawerOpenReason },
  Snapped: { snapPoint: DrawerSnapPoint }
})
export type DrawerEvents = typeof DrawerEvents.Type

const DrawerModel = Schema.Struct({
  trigger: Schema.NullOr(Schema.String),
  swipe: Schema.Number,
  swiping: Schema.Boolean,
  // The window's height, which fractional snap points are shares of; 0 until it is laid out.
  viewport: Schema.Number
})

const Phase = Schema.Literals(["down", "move", "up"])

const DrawerMessage = UiSchema.TaggedEnum({
  PressedTrigger: { trigger: Schema.String },
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  Swiped: { phase: Phase, dx: Schema.Number, dy: Schema.Number, width: Schema.Number, height: Schema.Number },
  SwipedArea: { phase: Phase, dx: Schema.Number, dy: Schema.Number, direction: DrawerSwipeDirection },
  MeasuredViewport: { height: Schema.Number },
  PressedSnapTrigger: {}
})

/** How far a swipe must travel, as a share of the popup's size, to close it. */
const CLOSE_SHARE = 0.4
/** Points a swipe area must be dragged to open the drawer. */
const OPEN_DISTANCE = 40

const sign = (direction: DrawerSwipeDirection) => (direction === "down" || direction === "right" ? 1 : -1)
const vertical = (direction: DrawerSwipeDirection) => direction === "up" || direction === "down"

/** Travel along `direction`, positive toward it. */
const along = (direction: DrawerSwipeDirection, dx: number, dy: number) => (vertical(direction) ? dy : dx) * sign(direction)

/** The snap points a drawer uses (only one that swipes up or down), and the one it rests at. */
const snapping = (props: DrawerProps, viewport: number) => {
  const direction = props.swipeDirection ?? "down"
  const snaps = vertical(direction) ? snapsOf(props.snapPoints ?? [], viewport) : []
  const first = props.snapPoints?.[0]
  const wanted = props.snapPoint != null && props.snapPoints?.includes(props.snapPoint) === true ? props.snapPoint : first
  // Undefined until its height is known, so the drawer shows whole until the window is laid out.
  const current: Snap | undefined = snaps.find((s) => s.point === wanted)
  return { snaps, current }
}

const edges = {
  down: { justify: "end", align: "stretch", enter: `slide-up:48 fade ${Motion.spatial.normal}`, exit: `slide-down:48 fade ${Motion.effects.normal}` },
  up: { justify: "start", align: "stretch", enter: `slide-down:48 fade ${Motion.spatial.normal}`, exit: `slide-up:48 fade ${Motion.effects.normal}` },
  left: { justify: "start", align: "start", enter: `slide-right:48 fade ${Motion.spatial.normal}`, exit: `slide-left:48 fade ${Motion.effects.normal}` },
  right: { justify: "start", align: "end", enter: `slide-left:48 fade ${Motion.spatial.normal}`, exit: `slide-right:48 fade ${Motion.effects.normal}` }
} as const

/**
 * A panel that slides in from an edge of the window, whose `open` lives in the consumer's
 * Model. Dragging the popup toward its edge past a threshold asks to close it; dragging a
 * `swipeArea` away from the edge asks to open it. A drawer that swipes up or down with
 * `snapPoints` rests at `snapPoint` (the first when left out), showing that much of itself: a
 * release rests on the nearest snap point and emits `Snapped` for a new one, past the lowest it
 * asks to close, and `snapTrigger` steps through them. Rune reports no swipe velocity, so the
 * distance alone decides, as `snapToSequentialPoints` asks. Rune moves the popup with the finger
 * itself and tells the drawer only where a swipe starts and ends, so `swipeMovement` is where it
 * started, and a swipe away from the edge shows the taller snap point once released. Draw the backdrop inside
 * `drawer.portal(builder)`, which is `undefined` while the drawer is closed unless `keepMounted`
 * keeps it drawn and `hidden`.
 */
export const Drawer = Rune.component({
  name: "Drawer",
  props: DrawerProps,
  model: DrawerModel,
  message: DrawerMessage,
  events: DrawerEvents
}).make({
  init: () => ({ trigger: null, swipe: 0, swiping: false, viewport: 0 }),
  update: {
    PressedTrigger: ($, m) =>
      $.props.open
        ? $.emit(DrawerEvents.RequestedClose({ reason: "trigger-press" }))
        : $.evolve({ trigger: () => m.trigger }).emit(DrawerEvents.RequestedOpen({ triggerId: m.trigger, reason: "trigger-press" })),
    PressedClose: ($) => $.emit(DrawerEvents.RequestedClose({ reason: "close-press" })),
    Dismissed: ($, m) =>
      m.reason === "outside" && $.props.disablePointerDismissal === true
        ? $.model
        : $.emit(DrawerEvents.RequestedClose({ reason: m.reason === "escape" ? "escape-key" : "outside-press" })),
    Swiped: ($, m) => {
      const direction = $.props.swipeDirection ?? "down"
      const { current, snaps } = snapping($.props, $.model.viewport)
      if (current !== undefined) {
        // Toward the edge shrinks the drawer, away from it grows it up to the tallest snap point.
        const tallest = snaps[snaps.length - 1]!.height
        const travel = clamp(along(direction, m.dx, m.dy), current.height - tallest, current.height)
        if (m.phase !== "up") return $.evolve({ swipe: () => travel, swiping: () => m.phase === "move" && travel !== 0 })
        const reset = $.evolve({ swipe: () => 0, swiping: () => false })
        const rest = restingSnap(snaps, current.height - travel)
        if (rest === null) return reset.emit(DrawerEvents.RequestedClose({ reason: "swipe" }))
        return rest.point === current.point ? reset : reset.emit(DrawerEvents.Snapped({ snapPoint: rest.point }))
      }
      const travel = Math.max(0, along(direction, m.dx, m.dy))
      if (m.phase !== "up") return $.evolve({ swipe: () => travel, swiping: () => m.phase === "move" && travel > 0 })
      const size = vertical(direction) ? m.height : m.width
      const reset = $.evolve({ swipe: () => 0, swiping: () => false })
      return travel > size * CLOSE_SHARE ? reset.emit(DrawerEvents.RequestedClose({ reason: "swipe" })) : reset
    },
    MeasuredViewport: ($, m) => (m.height === $.model.viewport ? $.model : $.evolve({ viewport: () => m.height })),
    PressedSnapTrigger: ($) => {
      const { current, snaps } = snapping($.props, $.model.viewport)
      // Heights not known yet: the order of `snapPoints`.
      const order = snaps.length === ($.props.snapPoints ?? []).length ? snaps.map((s) => s.point) : $.props.snapPoints ?? []
      if (current === undefined || order.length < 2) return $.model
      const next = order[(order.indexOf(current.point) + 1) % order.length]!
      return $.emit(DrawerEvents.Snapped({ snapPoint: next }))
    },
    SwipedArea: ($, m) =>
      m.phase === "up" && !$.props.open && -along(m.direction, m.dx, m.dy) >= OPEN_DISTANCE
        ? $.emit(DrawerEvents.RequestedOpen({ triggerId: null, reason: "swipe" }))
        : $.model
  },
  parts: (p, model) => {
    const props = p.props
    const direction = props.swipeDirection ?? "down"
    const edge = edges[direction]
    const popupId = props.id ?? p.id("popup")
    const titleId = p.id("title")
    const descriptionId = p.id("description")
    let drawnTrigger = p.id("trigger")
    const triggerId = props.triggerId ?? model.trigger ?? drawnTrigger
    const { current, snaps } = snapping(props, model.viewport)
    // The popup follows a swipe toward its edge by shifting (a live value, which Rune moves itself
    // during a drag); at a snap point it shows that much of itself, and a swipe away from the edge
    // grows it.
    const toward = Math.max(0, model.swipe)
    const shift = vertical(direction) ? [0, toward * sign(direction)] as const : [toward * sign(direction), 0] as const
    const cap = current?.height ?? Infinity
    const follow = sign(direction) > 0 ? [0, cap] as const : [-cap, 0] as const
    const offset = current !== undefined
      ? { maxH: Math.max(0, current.height - Math.min(0, model.swipe)), clip: true, translate: shift }
      : { translate: shift }
    const triggerPart = p.part(layout, (b, id: string) =>
      b.style({ id, role: "button", hasPopup: "dialog", expanded: props.open, focusable: true, ...(props.open ? { controls: popupId } : {}) })
        .on("press", DrawerMessage.PressedTrigger({ trigger: id })))
    const popupPart = p.part(layout, (b, id: string) =>
      b.style({
        id,
        role: "dialog",
        modal: props.modal !== false,
        labelledBy: titleId,
        describedBy: descriptionId,
        enter: edge.enter,
        exit: edge.exit,
        gesture: { axis: vertical(direction) ? "y" : "x", follow },
        ...offset
      })
        .on("dismiss", (d) => DrawerMessage.Dismissed({ reason: d.reason }))
        .on("drag", (d) => DrawerMessage.Swiped({ phase: d.phase, dx: d.dx, dy: d.dy, width: d.width, height: d.height })))
    const swipeAreaPart = p.part(layout, (b, d: DrawerSwipeDirection, off: boolean) =>
      off ? b : b.on("drag", (g) => DrawerMessage.SwipedArea({ phase: g.phase, dx: g.dx, dy: g.dy, direction: d })))
    return {
      open: props.open,
      triggerId: props.open ? triggerId : null,
      swiping: model.swiping,
      swipeDirection: direction,
      swipeMovement: model.swipe,
      snapPoint: current?.point ?? null,
      expanded: current?.point === 1,
      trigger: reading(triggerPart, (b) => (drawnTrigger = ownId(b) ?? drawnTrigger)),
      portal: mounted(p.part(layout, (b, hidden: boolean) => b.style({ hidden })), props.open, props.keepMounted === true),
      backdrop: p.part(layout, (b) => {
        const el = b.style({ layer: true, w: "full", h: "full", justify: edge.justify, align: edge.align, ...Motion.fades })
        return (props.snapPoints ?? []).length === 0 ? el : el.on("layout", (l) => DrawerMessage.MeasuredViewport({ height: l.height }))
      }),
      viewport: p.part(layout, (b) => b),
      popup: reading(popupPart, (b) => ownId(b) ?? popupId),
      content: p.part(layout, (b) => b),
      title: p.part(heading, (b) => b.style({ id: titleId, role: "heading", level: 2 })),
      description: p.part(text, (b) => b.style({ id: descriptionId })),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", DrawerMessage.PressedClose())),
      /** Moves the drawer to its next snap point, by height, wrapping; disabled with fewer than two. */
      snapTrigger: p.part(layout, (b) => {
        const off = snaps.length < 2 && (props.snapPoints ?? []).length < 2
        const el = b.style({ role: "button", disabled: off, focusable: !off })
        return off ? el : el.on("press", DrawerMessage.PressedSnapTrigger())
      }),
      /** A polite live region for the current snap point, which the consumer writes. */
      snapStatus: p.part(["view", "row", "col", "text"], (b) => b.style({ role: "status" })),
      swipeArea: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly swipeDirection?: DrawerSwipeDirection | undefined
        readonly disabled?: boolean | undefined
      }) => swipeAreaPart(o.element as any, o.swipeDirection ?? direction, o.disabled === true) as ReturnType<B["attr"]>
    }
  }
})
