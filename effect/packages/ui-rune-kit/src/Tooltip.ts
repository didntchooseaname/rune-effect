import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import { directionRead, rightToLeft } from "./internal/direction.ts"
import { wait } from "./internal/menu.ts"
import { idOf, layout, ownId, reading } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const TooltipSide = Schema.Literals(["top", "bottom", "left", "right", "inline-start", "inline-end"])
export type TooltipSide = typeof TooltipSide.Type

export const TooltipAlign = Schema.Literals(["start", "center", "end"])
export type TooltipAlign = typeof TooltipAlign.Type

export const TooltipProps = Schema.Struct({
  open: Schema.Boolean,
  disabled: Schema.optional(Schema.Boolean),
  delay: Schema.optional(Schema.Number),
  closeDelay: Schema.optional(Schema.Number),
  keepOpenWhenFocused: Schema.optional(Schema.Boolean),
  closeOnClick: Schema.optional(Schema.Boolean),
  disableHoverablePopup: Schema.optional(Schema.Boolean),
  describesTrigger: Schema.optional(Schema.Boolean),
  side: Schema.optional(TooltipSide),
  align: Schema.optional(TooltipAlign),
  sideOffset: Schema.optional(Schema.Number),
  anchor: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String)
})
export type TooltipProps = typeof TooltipProps.Type

export const TooltipEvents = UiSchema.TaggedEnum({
  RequestedClose: {},
  RequestedOpen: {}
})
export type TooltipEvents = typeof TooltipEvents.Type

const TooltipMessage = UiSchema.TaggedEnum({
  EnteredTrigger: {},
  LeftTrigger: {},
  EnteredPopup: {},
  LeftPopup: {},
  FocusedTrigger: {},
  BlurredTrigger: {},
  PressedTrigger: {},
  PressedEscape: {},
  Dismissed: {},
  PressedOutside: {},
  CompletedWaitBeforeOpening: {},
  CompletedWaitBeforeClosing: {}
})

const WaitBeforeOpening = wait("Tooltip.WaitBeforeOpening", TooltipMessage.CompletedWaitBeforeOpening)
const WaitBeforeClosing = wait("Tooltip.WaitBeforeClosing", TooltipMessage.CompletedWaitBeforeClosing)

/** Milliseconds the pointer rests on the trigger before the tooltip opens. */
const DELAY = 600

/**
 * A tooltip whose `open` lives in the consumer's Model. It asks to open once the pointer has
 * rested on the trigger for `delay`, or when focus reaches the trigger without the pointer on
 * it, and asks to close when the pointer leaves the trigger and the popup (after
 * `closeDelay`), when focus leaves, on Escape, on a press outside and, unless `closeOnClick`
 * is `false`, when the trigger is pressed. Focus that the pointer didn't bring holds it open
 * after the pointer leaves, unless `keepOpenWhenFocused` is `false`. With `closeOnClick:
 * false` the trigger takes no `press` and a press on it keeps the tooltip open, so it reaches
 * the trigger's own handler or the nearest pressable element around it. Draw the positioner,
 * popup and arrow whether or not it is open: the positioner is `hidden` while it is closed.
 * `inline-start` and `inline-end` follow the nearest `DirectionProvider`.
 */
export const Tooltip = Rune.component({
  name: "Tooltip",
  props: TooltipProps,
  model: Schema.Struct({ hovered: Schema.Boolean, focused: Schema.Boolean }),
  message: TooltipMessage,
  events: TooltipEvents,
  reads: directionRead
}).make({
  init: () => ({ hovered: false, focused: false }),
  update: ($, message) => {
    const props = $.props
    const off = props.disabled === true
    const open = props.open && !off
    const held = $.model.focused && props.keepOpenWhenFocused !== false
    const close = (delay: number) =>
      delay > 0
        ? $.run(WaitBeforeClosing.make({ delay }))
        : $.run(Command.interrupt(WaitBeforeClosing)).emit(TooltipEvents.RequestedClose())
    switch (message._tag) {
      case "EnteredTrigger": {
        const hovered = $.evolve({ hovered: () => true })
        if (off) return hovered
        if (open) return hovered.run(Command.interrupt(WaitBeforeClosing))
        const delay = props.delay ?? DELAY
        return delay > 0 ? hovered.run(WaitBeforeOpening.make({ delay })) : hovered.emit(TooltipEvents.RequestedOpen())
      }
      case "LeftTrigger": {
        const delay = props.closeDelay ?? 0
        const left = $.evolve({ hovered: () => false })
        if (!open) return left.run(Command.interrupt(WaitBeforeOpening))
        if (held) return left
        return delay > 0
          ? left.run(WaitBeforeClosing.make({ delay }))
          : left.run(Command.interrupt(WaitBeforeClosing)).emit(TooltipEvents.RequestedClose())
      }
      case "LeftPopup":
        return open && !held ? close(props.closeDelay ?? 0) : $.model
      case "EnteredPopup":
        return open ? $.run(Command.interrupt(WaitBeforeClosing)) : $.model
      case "FocusedTrigger": {
        // A press focuses the trigger too; only focus that the pointer didn't bring opens it.
        if ($.model.hovered) return $.model
        const focused = $.evolve({ focused: () => true })
        return off || open ? focused : focused.emit(TooltipEvents.RequestedOpen())
      }
      case "BlurredTrigger": {
        const blurred = $.evolve({ focused: () => false })
        return open
          ? blurred.run(Command.interrupt(WaitBeforeClosing)).emit(TooltipEvents.RequestedClose())
          : blurred.run(Command.interrupt(WaitBeforeOpening))
      }
      case "PressedTrigger": {
        if (props.closeOnClick === false) return $.model
        const stopped = $.run(Command.interrupt(WaitBeforeOpening))
        return open ? stopped.run(Command.interrupt(WaitBeforeClosing)).emit(TooltipEvents.RequestedClose()) : stopped
      }
      case "PressedEscape":
      case "Dismissed":
        return open ? close(0) : $.model
      case "PressedOutside":
        // The positioner hears a press on the trigger as outside it too.
        return open && !(props.closeOnClick === false && $.model.hovered) ? close(0) : $.model
      case "CompletedWaitBeforeOpening":
        return open || off ? $.model : $.emit(TooltipEvents.RequestedOpen())
      case "CompletedWaitBeforeClosing":
        return open && !held ? $.emit(TooltipEvents.RequestedClose()) : $.model
    }
  },
  parts: (p) => {
    const props = p.props
    const disabled = props.disabled === true
    const open = props.open && !disabled
    const rtl = rightToLeft(p.reads.provider)
    const side = props.side ?? "top"
    const align = props.align ?? "center"
    const placed = side === "inline-start" ? (rtl ? "right" : "left") : side === "inline-end" ? (rtl ? "left" : "right") : side
    const popupId = idOf(p)("popup")
    const describes = props.describesTrigger === true && !disabled
    let drawnTrigger = idOf(p)("trigger")
    const triggerPart = p.part(layout, (b, id: string) => {
      const el = b.style({ id, ...(describes ? { describedBy: popupId } : {}) })
        .on("hover", (h) => (h.inside ? TooltipMessage.EnteredTrigger() : TooltipMessage.LeftTrigger()))
        .on("focus", TooltipMessage.FocusedTrigger())
        .on("blur", TooltipMessage.BlurredTrigger())
        .on("keydown", (k) => (k.key === "Escape" && open ? TooltipMessage.PressedEscape() : undefined), { preventDefault: true })
      return props.closeOnClick === false ? el : el.on("press", TooltipMessage.PressedTrigger())
    })
    const positionerPart = p.part(layout, (b) => {
      const el = b.style({
        layer: true,
        hidden: !open,
        anchor: props.anchor ?? drawnTrigger,
        side: placed,
        anchorAlign: align,
        anchorGap: props.sideOffset ?? 6,
        anchorFit: true
      }).on("dismiss", (d) => (d.reason === "outside" ? TooltipMessage.PressedOutside() : TooltipMessage.Dismissed()))
      return props.disableHoverablePopup === true
        ? el
        : el.on("hover", (h) => (h.inside ? TooltipMessage.EnteredPopup() : TooltipMessage.LeftPopup()))
    })
    return {
      open,
      side,
      align,
      trigger: reading(triggerPart, (b) => (drawnTrigger = ownId(b) ?? drawnTrigger)),
      positioner: positionerPart,
      popup: p.part(layout, (b) =>
        b.style({ id: popupId, ...(describes ? { role: "tooltip" } : {}), ...Motion.appears })),
      arrow: p.part(layout, (b) => b)
    }
  }
})
