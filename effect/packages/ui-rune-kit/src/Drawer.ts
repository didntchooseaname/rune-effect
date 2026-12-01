import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { heading, layout, mounted, ownId, reading, text } from "./internal/parts.ts"

export const DrawerSwipeDirection = Schema.Literals(["up", "down", "left", "right"])
export type DrawerSwipeDirection = typeof DrawerSwipeDirection.Type

export const DrawerProps = Schema.Struct({
  open: Schema.Boolean,
  modal: Schema.optional(Schema.Boolean),
  disablePointerDismissal: Schema.optional(Schema.Boolean),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  keepMounted: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String),
  swipeDirection: Schema.optional(DrawerSwipeDirection)
})
export type DrawerProps = typeof DrawerProps.Type

export const DrawerDismissReason = Schema.Literals(["trigger-press", "outside-press", "escape-key", "close-press", "swipe"])
export type DrawerDismissReason = typeof DrawerDismissReason.Type

export const DrawerOpenReason = Schema.Literals(["trigger-press", "swipe"])
export type DrawerOpenReason = typeof DrawerOpenReason.Type

export const DrawerEvents = UiSchema.TaggedEnum({
  RequestedClose: { reason: DrawerDismissReason },
  RequestedOpen: { triggerId: Schema.NullOr(Schema.String), reason: DrawerOpenReason }
})
export type DrawerEvents = typeof DrawerEvents.Type

const DrawerModel = Schema.Struct({
  trigger: Schema.NullOr(Schema.String),
  swipe: Schema.Number,
  swiping: Schema.Boolean
})

const Phase = Schema.Literals(["down", "move", "up"])

const DrawerMessage = UiSchema.TaggedEnum({
  PressedTrigger: { trigger: Schema.String },
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  Swiped: { phase: Phase, dx: Schema.Number, dy: Schema.Number, width: Schema.Number, height: Schema.Number },
  SwipedArea: { phase: Phase, dx: Schema.Number, dy: Schema.Number, direction: DrawerSwipeDirection }
})

/** How far a swipe must travel, as a share of the popup's size, to close it. */
const CLOSE_SHARE = 0.4
/** Points a swipe area must be dragged to open the drawer. */
const OPEN_DISTANCE = 40

const sign = (direction: DrawerSwipeDirection) => (direction === "down" || direction === "right" ? 1 : -1)
const vertical = (direction: DrawerSwipeDirection) => direction === "up" || direction === "down"

/** Travel along `direction`, positive toward it. */
const along = (direction: DrawerSwipeDirection, dx: number, dy: number) => (vertical(direction) ? dy : dx) * sign(direction)

const edges = {
  down: { justify: "end", align: "stretch", enter: "slide-up:48 fade", exit: "slide-down:48 fade" },
  up: { justify: "start", align: "stretch", enter: "slide-down:48 fade", exit: "slide-up:48 fade" },
  left: { justify: "start", align: "start", enter: "slide-right:48 fade", exit: "slide-left:48 fade" },
  right: { justify: "start", align: "end", enter: "slide-left:48 fade", exit: "slide-right:48 fade" }
} as const

/**
 * A panel that slides in from an edge of the window, whose `open` lives in the consumer's
 * Model. Dragging the popup toward its edge past a threshold asks to close it; dragging a
 * `swipeArea` away from the edge asks to open it. Draw the backdrop inside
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
  init: () => ({ trigger: null, swipe: 0, swiping: false }),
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
      const travel = Math.max(0, along(direction, m.dx, m.dy))
      if (m.phase !== "up") return $.evolve({ swipe: () => travel, swiping: () => m.phase === "move" && travel > 0 })
      const size = vertical(direction) ? m.height : m.width
      const reset = $.evolve({ swipe: () => 0, swiping: () => false })
      return travel > size * CLOSE_SHARE ? reset.emit(DrawerEvents.RequestedClose({ reason: "swipe" })) : reset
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
    // The popup follows the finger by shifting toward its edge.
    const offset = model.swipe === 0
      ? {}
      : direction === "down"
      ? { mb: -model.swipe }
      : direction === "up"
      ? { mt: -model.swipe }
      : direction === "right"
      ? { mr: -model.swipe }
      : { ml: -model.swipe }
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
      trigger: reading(triggerPart, (b) => (drawnTrigger = ownId(b) ?? drawnTrigger)),
      portal: mounted(p.part(layout, (b, hidden: boolean) => b.style({ hidden })), props.open, props.keepMounted === true),
      backdrop: p.part(layout, (b) =>
        b.style({ layer: true, w: "full", h: "full", justify: edge.justify, align: edge.align, enter: "fade", exit: "fade" })),
      viewport: p.part(layout, (b) => b),
      popup: reading(popupPart, (b) => ownId(b) ?? popupId),
      content: p.part(layout, (b) => b),
      title: p.part(heading, (b) => b.style({ id: titleId, role: "heading", level: 2 })),
      description: p.part(text, (b) => b.style({ id: descriptionId })),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", DrawerMessage.PressedClose())),
      swipeArea: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly swipeDirection?: DrawerSwipeDirection | undefined
        readonly disabled?: boolean | undefined
      }) => swipeAreaPart(o.element as any, o.swipeDirection ?? direction, o.disabled === true) as ReturnType<B["attr"]>
    }
  }
})
