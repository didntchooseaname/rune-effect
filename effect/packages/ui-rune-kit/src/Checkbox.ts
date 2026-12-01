import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { layout } from "./internal/parts.ts"

export const CheckboxProps = Schema.Struct({
  checked: Schema.optional(Schema.Boolean),
  indeterminate: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type CheckboxProps = typeof CheckboxProps.Type

export const CheckboxEvents = UiSchema.TaggedEnum({ Toggled: { checked: Schema.Boolean } })
export type CheckboxEvents = typeof CheckboxEvents.Type

const CheckboxMessage = UiSchema.TaggedEnum({ Pressed: {} })

/** A checkbox whose value lives in the consumer's Model; emits `Toggled` with the asked-for value. */
export const Checkbox = Rune.component({
  name: "Checkbox",
  props: CheckboxProps,
  model: Schema.Struct({}),
  message: CheckboxMessage,
  events: CheckboxEvents
}).make({
  init: () => ({}),
  update: {
    Pressed: ($) =>
      $.props.disabled === true || $.props.readOnly === true
        ? $.model
        : $.emit(CheckboxEvents.Toggled({ checked: $.props.indeterminate === true ? true : !$.props.checked }))
  },
  parts: (p) => {
    const checked = p.props.checked === true
    const indeterminate = p.props.indeterminate === true
    const disabled = p.props.disabled === true
    return {
      checked,
      indeterminate,
      disabled,
      readOnly: p.props.readOnly === true,
      root: p.part(layout, (b) =>
        b.style({
          role: "checkbox",
          checked,
          mixed: indeterminate,
          disabled,
          focusable: !disabled,
          ...(p.props.id === undefined ? {} : { id: p.props.id })
        }).on("press", CheckboxMessage.Pressed())),
      indicator: p.part(layout, (b) => b)
    }
  }
})
