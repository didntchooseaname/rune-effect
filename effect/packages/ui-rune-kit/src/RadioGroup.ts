import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { layout } from "./internal/parts.ts"

export const RadioGroupProps = Schema.Struct({
  value: Schema.NullOr(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"]))
})
export type RadioGroupProps = typeof RadioGroupProps.Type

export const RadioGroupEvents = UiSchema.TaggedEnum({ ValueChanged: { value: Schema.String } })
export type RadioGroupEvents = typeof RadioGroupEvents.Type

const RadioGroupMessage = UiSchema.TaggedEnum({ Selected: { value: Schema.String } })

/** A set of radio buttons; arrow keys move between them. `radioGroup.item(builder, value)`. */
export const RadioGroup = Rune.component({
  name: "RadioGroup",
  props: RadioGroupProps,
  model: Schema.Struct({}),
  message: RadioGroupMessage,
  events: RadioGroupEvents
}).make({
  init: () => ({}),
  update: {
    Selected: ($, m) =>
      $.props.disabled === true || m.value === $.props.value ? $.model : $.emit(RadioGroupEvents.ValueChanged({ value: m.value }))
  },
  parts: (p) => {
    const disabled = p.props.disabled === true
    return {
      value: p.props.value,
      root: p.part(layout, (b) =>
        b.style({ role: "radiogroup", focusGroup: true, orientation: p.props.orientation ?? "vertical", disabled })),
      item: p.part(layout, (b, value: string) =>
        b.style({ role: "radio", checked: p.props.value === value, disabled, focusable: !disabled })
          .on("press", RadioGroupMessage.Selected({ value }))),
      indicator: p.part(layout, (b, value: string) => b.style({ opacity: p.props.value === value ? 1 : 0, layout: true }))
    }
  }
})
