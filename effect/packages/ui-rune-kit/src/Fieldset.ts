import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import { heading, layout } from "./internal/parts.ts"

export const FieldsetProps = Schema.Struct({
  disabled: Schema.optional(Schema.Boolean)
})
export type FieldsetProps = typeof FieldsetProps.Type

/** Several fields under one legend. A disabled fieldset disables every `Field` inside it. */
export const Fieldset = Rune.component({
  name: "Fieldset",
  props: FieldsetProps,
  model: Schema.Struct({}),
  message: Schema.Never,
  shares: { value: ({ props }) => ({ disabled: props.disabled === true }), schema: Schema.Struct({ disabled: Schema.Boolean }) }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => {
    const disabled = p.props.disabled === true
    const legendId = p.id("legend")
    return {
      disabled,
      root: p.part(layout, (b) => b.style({ role: "group", labelledBy: legendId, disabled })),
      legend: p.part(heading, (b) => b.style({ id: legendId }))
    }
  }
})
