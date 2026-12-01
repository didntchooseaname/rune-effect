import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { idOf, layout, text } from "./internal/parts.ts"

export const DialogProps = Schema.Struct({
  open: Schema.Boolean,
  dismissible: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type DialogProps = typeof DialogProps.Type

export const DialogOpenChangeReason = Schema.Literals(["trigger-press", "close-press", "escape-key", "outside-press"])
export type DialogOpenChangeReason = typeof DialogOpenChangeReason.Type

export const DialogEvents = UiSchema.TaggedEnum({
  OpenChanged: { open: Schema.Boolean, reason: DialogOpenChangeReason }
})
export type DialogEvents = typeof DialogEvents.Type

const DialogMessage = UiSchema.TaggedEnum({
  PressedTrigger: {},
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) }
})

/**
 * A modal dialog whose `open` lives in the consumer's Model. Render the backdrop and popup only
 * while `dialog.open`; the backdrop draws above the app, traps focus and reports Escape and
 * outside presses as `OpenChanged` requests the consumer may refuse.
 */
export const Dialog = Rune.component({
  name: "Dialog",
  props: DialogProps,
  model: Schema.Struct({}),
  message: DialogMessage,
  events: DialogEvents
}).make({
  init: () => ({}),
  update: {
    PressedTrigger: ($) => $.emit(DialogEvents.OpenChanged({ open: !$.props.open, reason: "trigger-press" })),
    PressedClose: ($) => $.emit(DialogEvents.OpenChanged({ open: false, reason: "close-press" })),
    Dismissed: ($, m) =>
      $.props.dismissible === false
        ? $.model
        : $.emit(DialogEvents.OpenChanged({ open: false, reason: m.reason === "escape" ? "escape-key" : "outside-press" }))
  },
  parts: (p) => {
    const titleId = idOf(p)("title")
    const descriptionId = idOf(p)("description")
    const popupId = idOf(p)("popup")
    return {
      open: p.props.open,
      trigger: p.part(layout, (b) =>
        b.style({ role: "button", hasPopup: "dialog", expanded: p.props.open, controls: popupId, focusable: true })
          .on("press", DialogMessage.PressedTrigger())),
      backdrop: p.part(layout, (b) =>
        b.style({ layer: true, modal: true, w: "full", h: "full", center: true, enter: "fade", exit: "fade" })
          .on("dismiss", (d) => DialogMessage.Dismissed({ reason: d.reason }))),
      popup: p.part(layout, (b) =>
        b.style({
          id: popupId,
          role: "dialog",
          labelledBy: titleId,
          describedBy: descriptionId,
          enter: "fade scale:0.96",
          exit: "fade scale:0.96"
        })),
      title: p.part(text, (b) => b.style({ id: titleId, role: "heading", level: 2 })),
      description: p.part(text, (b) => b.style({ id: descriptionId })),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", DialogMessage.PressedClose()))
    }
  }
})
