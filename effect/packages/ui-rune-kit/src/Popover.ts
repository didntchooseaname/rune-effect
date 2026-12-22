import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { directionRead, rightToLeft } from "./internal/direction.ts"
import { wait } from "./internal/menu.ts"
import { heading, layout, mounted, ownId, reading, text } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const PopoverSide = Schema.Literals(["top", "bottom", "left", "right", "inline-start", "inline-end"])
export type PopoverSide = typeof PopoverSide.Type

export const PopoverAlign = Schema.Literals(["start", "center", "end"])
export type PopoverAlign = typeof PopoverAlign.Type

export const PopoverProps = Schema.Struct({
  open: Schema.Boolean,
  modal: Schema.optional(Schema.Boolean),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  keepMounted: Schema.optional(Schema.Boolean),
  side: Schema.optional(PopoverSide),
  align: Schema.optional(PopoverAlign),
  sideOffset: Schema.optional(Schema.Number),
  id: Schema.optional(Schema.String)
})
export type PopoverProps = typeof PopoverProps.Type

export const PopoverOpenReason = Schema.Literals(["trigger-press", "trigger-hover"])
export type PopoverOpenReason = typeof PopoverOpenReason.Type

export const PopoverDismissReason = Schema.Literals([
  "trigger-press",
  "outside-press",
  "escape-key",
  "close-press",
  "focus-out",
  "close-watcher",
  "trigger-hover"
])
export type PopoverDismissReason = typeof PopoverDismissReason.Type

export const PopoverEvents = UiSchema.TaggedEnum({
  RequestedClose: { reason: PopoverDismissReason },
  RequestedOpen: { triggerId: Schema.NullOr(Schema.String), reason: PopoverOpenReason }
})
export type PopoverEvents = typeof PopoverEvents.Type

/** Where a hover on a trigger with `openOnHover` is: what the pointer resting or leaving does next. */
const PopoverHover = Schema.Union([
  Schema.TaggedStruct("Idle", {}),
  Schema.TaggedStruct("Opening", { trigger: Schema.String, closeDelay: Schema.Number }),
  // Opened by hover; a press during `grace` keeps it open as a press would have.
  Schema.TaggedStruct("Shown", { trigger: Schema.String, closeDelay: Schema.Number, grace: Schema.Boolean }),
  Schema.TaggedStruct("Closing", { trigger: Schema.String, closeDelay: Schema.Number })
])
type PopoverHover = typeof PopoverHover.Type

const PopoverModel = Schema.Struct({
  trigger: Schema.NullOr(Schema.String),
  // The trigger whose popup an outside press closed: the same press may land on it next.
  dismissed: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(PopoverOpenReason),
  hover: PopoverHover
})

const PopoverMessage = UiSchema.TaggedEnum({
  PressedTrigger: { trigger: Schema.String },
  HoveredTrigger: { trigger: Schema.String, inside: Schema.Boolean, delay: Schema.NullOr(Schema.Number), closeDelay: Schema.Number },
  HoveredPositioner: { inside: Schema.Boolean },
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  CompletedWaitBeforeOpening: {},
  CompletedWaitBeforeClosing: {},
  CompletedPressGrace: {}
})

const WaitBeforeOpening = wait("Popover.WaitBeforeOpening", PopoverMessage.CompletedWaitBeforeOpening)
const WaitBeforeClosing = wait("Popover.WaitBeforeClosing", PopoverMessage.CompletedWaitBeforeClosing)
const PressGrace = wait("Popover.PressGrace", PopoverMessage.CompletedPressGrace)

/** Milliseconds the mouse rests on a trigger with `openOnHover` before the popover opens. */
const DELAY = 300
/** Milliseconds after a hover opens the popover during which a press on its trigger keeps it open. */
const GRACE = 500

const idle: PopoverHover = { _tag: "Idle" }

/**
 * A popup anchored to its trigger, whose `open` lives in the consumer's Model. A press on the
 * trigger asks to open it or, while it is open for that trigger, to close it. Escape and a
 * press outside ask to close it. A trigger drawn with `openOnHover` also asks to open it once
 * the pointer has rested on it for `delay` (300 by default), and a popover opened that way is
 * never modal and asks to close `closeDelay` after the pointer leaves the trigger and the
 * positioner; a press within half a second of that keeps it open as a press would. Draw the
 * positioner and popup inside `popover.portal(builder)`, which is `undefined` while the
 * popover is closed unless `keepMounted` keeps it drawn and `hidden`; the positioner flips to
 * the other side when the popup doesn't fit.
 */
export const Popover = Rune.component({
  name: "Popover",
  props: PopoverProps,
  model: PopoverModel,
  message: PopoverMessage,
  events: PopoverEvents,
  reads: directionRead
}).make({
  init: () => ({ trigger: null, dismissed: null, reason: null, hover: idle }),
  update: ($, m) => {
    const props = $.props
    const current = props.triggerId ?? $.model.trigger
    const byHover = props.open && $.model.reason === "trigger-hover"
    const hoverClose = (closeDelay: number, trigger: string) =>
      closeDelay > 0
        ? $.evolve({ hover: () => ({ _tag: "Closing", trigger, closeDelay }) }).run(WaitBeforeClosing.make({ delay: closeDelay }))
        : $.evolve({ hover: () => idle }).run(Command.interrupt(WaitBeforeClosing))
          .emit(PopoverEvents.RequestedClose({ reason: "trigger-hover" }))
    const openByHover = (trigger: string, closeDelay: number) =>
      $.evolve({
        dismissed: () => null,
        trigger: () => trigger,
        reason: () => "trigger-hover" as const,
        hover: (): PopoverHover => ({ _tag: "Shown", trigger, closeDelay, grace: true })
      }).run(PressGrace.make({ delay: GRACE }))
        .emit(PopoverEvents.RequestedOpen({ triggerId: trigger, reason: "trigger-hover" }))
    switch (m._tag) {
      case "PressedTrigger": {
        const hover = $.model.hover
        if (hover._tag === "Shown" && hover.grace && hover.trigger === m.trigger && props.open) {
          return $.evolve({ reason: () => "trigger-press", hover: () => idle }).run(Command.interrupt(PressGrace))
        }
        const stopped = $.evolve({ hover: () => idle }).run(Command.interrupt(WaitBeforeOpening))
        if ($.model.dismissed === m.trigger) return stopped.evolve({ dismissed: () => null })
        return props.open && current === m.trigger
          ? stopped.emit(PopoverEvents.RequestedClose({ reason: "trigger-press" }))
          : stopped.evolve({ trigger: () => m.trigger, dismissed: () => null, reason: () => "trigger-press" })
            .emit(PopoverEvents.RequestedOpen({ triggerId: m.trigger, reason: "trigger-press" }))
      }
      case "HoveredTrigger": {
        const hover = $.model.hover
        if (m.delay === null) return m.inside && $.model.dismissed !== null ? $.evolve({ dismissed: () => null }) : $.model
        if (!m.inside) {
          if (hover._tag === "Opening") return $.evolve({ hover: () => idle }).run(Command.interrupt(WaitBeforeOpening))
          return byHover && hover._tag === "Shown" ? hoverClose(m.closeDelay, hover.trigger) : $.model
        }
        const shown: PopoverHover = { _tag: "Shown", trigger: m.trigger, closeDelay: m.closeDelay, grace: false }
        if (props.open && current === m.trigger) {
          return hover._tag === "Closing"
            ? $.evolve({ dismissed: () => null, hover: () => shown }).run(Command.interrupt(WaitBeforeClosing))
            : $.evolve({ dismissed: () => null })
        }
        // Open by hover for another trigger: it moves there at once.
        if (byHover) {
          return $.evolve({ dismissed: () => null, trigger: () => m.trigger, hover: () => shown })
            .run(Command.interrupt(WaitBeforeClosing))
            .emit(PopoverEvents.RequestedOpen({ triggerId: m.trigger, reason: "trigger-hover" }))
        }
        if (props.open) return $.evolve({ dismissed: () => null })
        return m.delay > 0
          ? $.evolve({ dismissed: () => null, hover: () => ({ _tag: "Opening", trigger: m.trigger, closeDelay: m.closeDelay }) })
            .run(WaitBeforeOpening.make({ delay: m.delay }))
          : openByHover(m.trigger, m.closeDelay)
      }
      case "HoveredPositioner": {
        const hover = $.model.hover
        if (!byHover) return $.model
        if (m.inside) {
          return hover._tag === "Closing"
            ? $.evolve({ hover: () => ({ _tag: "Shown", trigger: hover.trigger, closeDelay: hover.closeDelay, grace: false }) })
              .run(Command.interrupt(WaitBeforeClosing))
            : $.model
        }
        return hover._tag === "Shown" ? hoverClose(hover.closeDelay, hover.trigger) : $.model
      }
      case "CompletedWaitBeforeOpening": {
        const hover = $.model.hover
        return hover._tag === "Opening" && !props.open ? openByHover(hover.trigger, hover.closeDelay) : $.evolve({ hover: () => idle })
      }
      case "CompletedPressGrace": {
        const hover = $.model.hover
        return hover._tag === "Shown" ? $.evolve({ hover: () => ({ ...hover, grace: false }) }) : $.model
      }
      case "CompletedWaitBeforeClosing":
        return $.model.hover._tag === "Closing" && byHover
          ? $.evolve({ hover: () => idle }).emit(PopoverEvents.RequestedClose({ reason: "trigger-hover" }))
          : $.model
      case "PressedClose":
        return $.evolve({ hover: () => idle }).emit(PopoverEvents.RequestedClose({ reason: "close-press" }))
      case "Dismissed": {
        if (!props.open) return $.model
        const quiet = $.evolve({ hover: () => idle }).run(Command.interrupt(WaitBeforeClosing))
        if (m.reason === "escape") return quiet.emit(PopoverEvents.RequestedClose({ reason: "escape-key" }))
        const closed = quiet.emit(PopoverEvents.RequestedClose({ reason: "outside-press" }))
        return props.modal === true && !byHover ? closed : closed.evolve({ dismissed: () => current })
      }
    }
  },
  parts: (p, model) => {
    const props = p.props
    const popupId = props.id ?? p.id("popup")
    const titleId = p.id("title")
    const descriptionId = p.id("description")
    let drawnTrigger = p.id("trigger")
    const anchorId = () => props.triggerId ?? model.trigger ?? drawnTrigger
    const rtl = rightToLeft(p.reads.provider)
    const side = props.side ?? "bottom"
    const placed = side === "inline-start" ? (rtl ? "right" : "left") : side === "inline-end" ? (rtl ? "left" : "right") : side
    const align = props.align ?? "center"
    const openReason = props.open ? model.reason ?? "trigger-press" : null
    const modal = props.modal === true && openReason !== "trigger-hover"
    const triggerPart = p.part(layout, (b, id: string, disabled: boolean, delay: number | null, closeDelay: number) => {
      const open = props.open && anchorId() === id
      const el = b.style({
        id,
        role: "button",
        hasPopup: "dialog",
        expanded: open,
        disabled,
        focusable: !disabled,
        ...(open ? { controls: popupId } : {})
      })
      return disabled
        ? el
        : el.on("press", PopoverMessage.PressedTrigger({ trigger: id }))
          .on("hover", (h) => PopoverMessage.HoveredTrigger({ trigger: id, inside: h.inside, delay, closeDelay }))
    })
    const positionerPart = p.part(layout, (b) =>
      b.style({
        layer: true,
        modal,
        anchor: anchorId(),
        side: placed,
        anchorAlign: align,
        anchorGap: props.sideOffset ?? 6,
        anchorFit: true
      })
        .on("dismiss", (d) => PopoverMessage.Dismissed({ reason: d.reason }))
        .on("hover", (h) => (openReason === "trigger-hover" ? PopoverMessage.HoveredPositioner({ inside: h.inside }) : undefined)))
    return {
      open: props.open,
      triggerId: props.open ? anchorId() : null,
      openReason,
      side,
      align,
      trigger: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly openOnHover?: boolean | undefined
        readonly delay?: number | undefined
        readonly closeDelay?: number | undefined
        readonly disabled?: boolean | undefined
      }) => {
        drawnTrigger = ownId(o.element) ?? drawnTrigger
        const delay = o.openOnHover === true ? o.delay ?? DELAY : null
        return triggerPart(o.element as any, drawnTrigger, o.disabled === true, delay, o.closeDelay ?? 0) as ReturnType<B["attr"]>
      },
      portal: mounted(p.part(layout, (b, hidden: boolean) => b.style({ hidden })), props.open, props.keepMounted === true),
      positioner: positionerPart,
      popup: reading(
        p.part(layout, (b, id: string) =>
          b.style({ id, role: "dialog", labelledBy: titleId, describedBy: descriptionId, ...Motion.drops })),
        (b) => ownId(b) ?? popupId
      ),
      title: p.part(heading, (b) => b.style({ id: titleId, role: "heading", level: 2 })),
      description: p.part(text, (b) => b.style({ id: descriptionId })),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", PopoverMessage.PressedClose()))
    }
  }
})
