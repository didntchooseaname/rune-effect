import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { heading, layout, mounted, ownId, reading, text } from "./internal/parts.ts"

export const PopoverSide = Schema.Literals(["top", "bottom", "left", "right"])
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

const PopoverModel = Schema.Struct({
  trigger: Schema.NullOr(Schema.String),
  // The trigger whose popup an outside press closed: the same press may land on it next.
  dismissed: Schema.NullOr(Schema.String)
})

const PopoverMessage = UiSchema.TaggedEnum({
  PressedTrigger: { trigger: Schema.String },
  EnteredTrigger: {},
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) }
})

/**
 * A popup anchored to its trigger, whose `open` lives in the consumer's Model. A press on the
 * trigger asks to open it or, while it is open for that trigger, to close it. Escape and a
 * press outside ask to close it. Draw the positioner and popup inside `popover.portal(builder)`,
 * which is `undefined` while the popover is closed unless `keepMounted` keeps it drawn and
 * `hidden`; the positioner flips to the other side when the popup doesn't fit.
 */
export const Popover = Rune.component({
  name: "Popover",
  props: PopoverProps,
  model: PopoverModel,
  message: PopoverMessage,
  events: PopoverEvents
}).make({
  init: () => ({ trigger: null, dismissed: null }),
  update: {
    PressedTrigger: ($, m) => {
      if ($.model.dismissed === m.trigger) return $.evolve({ dismissed: null })
      return $.props.open && ($.props.triggerId ?? $.model.trigger) === m.trigger
        ? $.emit(PopoverEvents.RequestedClose({ reason: "trigger-press" }))
        : $.set({ trigger: m.trigger, dismissed: null })
          .emit(PopoverEvents.RequestedOpen({ triggerId: m.trigger, reason: "trigger-press" }))
    },
    EnteredTrigger: ($) => ($.model.dismissed === null ? $.model : $.evolve({ dismissed: null })),
    PressedClose: ($) => $.emit(PopoverEvents.RequestedClose({ reason: "close-press" })),
    Dismissed: ($, m) => {
      if (!$.props.open) return $.model
      if (m.reason === "escape") return $.emit(PopoverEvents.RequestedClose({ reason: "escape-key" }))
      const closed = $.emit(PopoverEvents.RequestedClose({ reason: "outside-press" }))
      return $.props.modal === true ? closed : closed.evolve({ dismissed: $.props.triggerId ?? $.model.trigger })
    }
  },
  parts: (p, model) => {
    const props = p.props
    const popupId = props.id ?? p.id("popup")
    const titleId = p.id("title")
    const descriptionId = p.id("description")
    let drawnTrigger = p.id("trigger")
    const anchorId = () => props.triggerId ?? model.trigger ?? drawnTrigger
    const side = props.side ?? "bottom"
    const align = props.align ?? "center"
    const triggerPart = p.part(layout, (b, id: string, disabled: boolean) => {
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
          .on("hover", (h) => (h.inside ? PopoverMessage.EnteredTrigger() : undefined))
    })
    return {
      open: props.open,
      triggerId: props.open ? anchorId() : null,
      side,
      align,
      trigger: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly disabled?: boolean | undefined
      }) => {
        drawnTrigger = ownId(o.element) ?? drawnTrigger
        return triggerPart(o.element as any, drawnTrigger, o.disabled === true) as ReturnType<B["attr"]>
      },
      portal: mounted(p.part(layout, (b, hidden: boolean) => b.style({ hidden })), props.open, props.keepMounted === true),
      positioner: p.part(layout, (b) =>
        b.style({
          layer: true,
          modal: props.modal === true,
          anchor: anchorId(),
          side,
          anchorAlign: align,
          anchorGap: props.sideOffset ?? 6,
          anchorFit: true
        }).on("dismiss", (d) => PopoverMessage.Dismissed({ reason: d.reason }))),
      popup: reading(
        p.part(layout, (b, id: string) =>
          b.style({ id, role: "dialog", labelledBy: titleId, describedBy: descriptionId, enter: "fade slide-down:4", exit: "fade" })),
        (b) => ownId(b) ?? popupId
      ),
      title: p.part(heading, (b) => b.style({ id: titleId, role: "heading", level: 2 })),
      description: p.part(text, (b) => b.style({ id: descriptionId })),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", PopoverMessage.PressedClose()))
    }
  }
})
