import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { idOf, layout } from "./internal/parts.ts"

export const CollapsibleProps = Schema.Struct({
  open: Schema.Boolean,
  disabled: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type CollapsibleProps = typeof CollapsibleProps.Type

export const CollapsibleEvents = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean, reason: Schema.Literal("trigger-press") }
})
export type CollapsibleEvents = typeof CollapsibleEvents.Type

const CollapsibleMessage = UiSchema.TaggedEnum({ PressedTrigger: {} })

/** A panel the trigger shows and hides. Render `collapsible.panel` only while `collapsible.open`. */
export const Collapsible = Rune.component({
  name: "Collapsible",
  props: CollapsibleProps,
  model: Schema.Struct({}),
  message: CollapsibleMessage,
  events: CollapsibleEvents
}).make({
  init: () => ({}),
  update: {
    PressedTrigger: ($) =>
      $.props.disabled === true
        ? $.model
        : $.emit(CollapsibleEvents.Toggled({ open: !$.props.open, reason: "trigger-press" }))
  },
  parts: (p) => {
    const panelId = idOf(p)("panel")
    const disabled = p.props.disabled === true
    return {
      open: p.props.open,
      disabled,
      root: p.part(layout, (b) => b),
      trigger: p.part(layout, (b) =>
        b.style({ role: "button", expanded: p.props.open, controls: panelId, disabled, focusable: !disabled })
          .on("press", CollapsibleMessage.PressedTrigger())),
      panel: p.part(layout, (b) => b.style({ id: panelId, enter: "fade slide-down:4", exit: "fade" }))
    }
  }
})
