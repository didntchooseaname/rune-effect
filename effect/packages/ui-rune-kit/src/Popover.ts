import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { idOf, layout } from "./internal/parts.ts"

export const PopoverProps = Schema.Struct({
  open: Schema.Boolean,
  side: Schema.optional(Schema.Literals(["top", "bottom", "left", "right"])),
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
  sideOffset: Schema.optional(Schema.Number),
  id: Schema.optional(Schema.String)
})
export type PopoverProps = typeof PopoverProps.Type

export const PopoverEvents = UiSchema.TaggedEnum({
  OpenChanged: { open: Schema.Boolean, reason: Schema.Literals(["trigger-press", "close-press", "escape-key", "outside-press"]) }
})
export type PopoverEvents = typeof PopoverEvents.Type

const PopoverMessage = UiSchema.TaggedEnum({
  PressedTrigger: {},
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) }
})

/**
 * A popup anchored to its trigger, whose `open` lives in the consumer's Model. Render the popup
 * only while `popover.open`. It flips to the other side when it doesn't fit.
 */
export const Popover = Rune.component({
  name: "Popover",
  props: PopoverProps,
  model: Schema.Struct({}),
  message: PopoverMessage,
  events: PopoverEvents
}).make({
  init: () => ({}),
  update: {
    PressedTrigger: ($) => $.emit(PopoverEvents.OpenChanged({ open: !$.props.open, reason: "trigger-press" })),
    PressedClose: ($) => $.emit(PopoverEvents.OpenChanged({ open: false, reason: "close-press" })),
    Dismissed: ($, m) =>
      $.emit(PopoverEvents.OpenChanged({ open: false, reason: m.reason === "escape" ? "escape-key" : "outside-press" }))
  },
  parts: (p) => {
    const triggerId = idOf(p)("trigger")
    const popupId = idOf(p)("popup")
    return {
      open: p.props.open,
      trigger: p.part(layout, (b) =>
        b.style({ id: triggerId, role: "button", hasPopup: "dialog", expanded: p.props.open, controls: popupId, focusable: true })
          .on("press", PopoverMessage.PressedTrigger())),
      popup: p.part(layout, (b) =>
        b.style({
          id: popupId,
          role: "dialog",
          layer: true,
          modal: true,
          anchor: triggerId,
          side: p.props.side ?? "bottom",
          anchorAlign: p.props.align ?? "start",
          anchorGap: p.props.sideOffset ?? 6,
          anchorFit: true,
          enter: "fade slide-down:4",
          exit: "fade"
        }).on("dismiss", (d) => PopoverMessage.Dismissed({ reason: d.reason }))),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", PopoverMessage.PressedClose()))
    }
  }
})
