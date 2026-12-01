import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { heading, idOf, layout, mounted, ownId, reading, targets, text } from "./internal/parts.ts"

export const DialogProps = Schema.Struct({
  open: Schema.Boolean,
  modal: Schema.optional(Schema.Boolean),
  disablePointerDismissal: Schema.optional(Schema.Boolean),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  keepMounted: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type DialogProps = typeof DialogProps.Type

export const DialogDismissReason = Schema.Literals([
  "trigger-press",
  "outside-press",
  "escape-key",
  "close-press",
  "focus-out",
  "close-watcher"
])
export type DialogDismissReason = typeof DialogDismissReason.Type

export const DialogEvents = UiSchema.TaggedEnum({
  RequestedClose: { reason: DialogDismissReason },
  RequestedOpen: { triggerId: Schema.NullOr(Schema.String) }
})
export type DialogEvents = typeof DialogEvents.Type

const DialogMessage = UiSchema.TaggedEnum({
  PressedTrigger: { trigger: Schema.String },
  PressedClose: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) }
})

/**
 * A dialog whose `open` lives in the consumer's Model. A press on a trigger asks to open it,
 * and Escape, a press outside the popup and the close part ask to close it, which the consumer
 * may refuse. Draw the backdrop inside `dialog.portal(builder)`, which is `undefined` while the
 * dialog is closed unless `keepMounted` keeps it drawn and `hidden`: the backdrop covers the
 * window and holds the viewport, which centers the popup. The popup is modal unless `modal` is
 * `false`.
 */
export const Dialog = Rune.component({
  name: "Dialog",
  props: DialogProps,
  model: Schema.Struct({ trigger: Schema.NullOr(Schema.String) }),
  message: DialogMessage,
  events: DialogEvents
}).make({
  init: () => ({ trigger: null }),
  update: {
    PressedTrigger: ($, m) =>
      $.props.open
        ? $.emit(DialogEvents.RequestedClose({ reason: "trigger-press" }))
        : $.set({ trigger: m.trigger }).emit(DialogEvents.RequestedOpen({ triggerId: m.trigger })),
    PressedClose: ($) => $.emit(DialogEvents.RequestedClose({ reason: "close-press" })),
    Dismissed: ($, m) =>
      m.reason === "outside" && $.props.disablePointerDismissal === true
        ? $.model
        : $.emit(DialogEvents.RequestedClose({ reason: m.reason === "escape" ? "escape-key" : "outside-press" }))
  },
  parts: (p, model) => {
    const props = p.props
    const popupId = idOf(p)("popup")
    const titleId = idOf(p)("title")
    const descriptionId = idOf(p)("description")
    let drawnTrigger = idOf(p)("trigger")
    const triggerId = props.triggerId ?? model.trigger ?? drawnTrigger
    const triggerPart = p.part(layout, (b, id: string) =>
      b.style({ id, role: "button", hasPopup: "dialog", expanded: props.open, focusable: true, ...(props.open ? { controls: popupId } : {}) })
        .on("press", DialogMessage.PressedTrigger({ trigger: id })))
    const popupPart = p.part(layout, (b, id: string) =>
      b.style({
        id,
        role: "dialog",
        modal: props.modal !== false,
        labelledBy: titleId,
        describedBy: descriptionId,
        enter: "fade scale:0.96",
        exit: "fade scale:0.96"
      }).on("dismiss", (d) => DialogMessage.Dismissed({ reason: d.reason })))
    return {
      open: props.open,
      triggerId: props.open ? triggerId : null,
      trigger: reading(triggerPart, (b) => (drawnTrigger = ownId(b) ?? drawnTrigger)),
      portal: mounted(p.part(layout, (b, hidden: boolean) => b.style({ hidden })), props.open, props.keepMounted === true),
      backdrop: p.part(layout, (b) => b.style({ layer: true, w: "full", h: "full", enter: "fade", exit: "fade" })),
      viewport: p.part(layout, (b) => b.style({ w: "full", h: "full", center: true })),
      popup: reading(popupPart, (b) => ownId(b) ?? popupId),
      title: p.part(heading, (b) => b.style({ id: titleId, role: "heading", level: 2 })),
      description: p.part(text, (b) => b.style({ id: descriptionId })),
      close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", DialogMessage.PressedClose())),
      /** The control the popup focuses when it opens, instead of its first one. */
      initialFocus: p.part(targets, (b) => b.style({ autofocus: true }))
    }
  }
})
