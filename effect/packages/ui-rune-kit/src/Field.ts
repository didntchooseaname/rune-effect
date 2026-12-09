import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as Validation from "effect/ui/Validation"
import { Fieldset } from "./Fieldset.ts"
import { heading, layout } from "./internal/parts.ts"

export const FieldProps = Schema.Struct({
  id: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  invalid: Schema.optional(Schema.Boolean),
  described: Schema.optional(Schema.Boolean),
  dirty: Schema.optional(Schema.Boolean),
  filled: Schema.optional(Schema.Boolean)
})
export type FieldProps = typeof FieldProps.Type

const FieldMessage = UiSchema.TaggedEnum({ Focused: {}, Blurred: {} })

const control = ["input", "view", "row", "col"] as const

/**
 * A form control with its label, description and error. The label names the control and the
 * control is described by the error while the field is invalid, by the description otherwise.
 * `field.error(builder)` is `undefined` unless the field is invalid and enabled; while it is
 * shown, `control` and each `member` are marked `invalid`, for a `Form` to focus after a submit.
 */
export const Field = Rune.component({
  name: "Field",
  props: FieldProps,
  model: Schema.Struct({ touched: Schema.Boolean, focused: Schema.Boolean }),
  message: FieldMessage,
  reads: { fieldset: { provider: Fieldset, optional: true } }
}).make({
  init: () => ({ touched: false, focused: false }),
  update: {
    Focused: ($) => ($.model.focused ? $.model : $.set({ ...$.model, focused: true })),
    Blurred: ($) => $.set({ touched: true, focused: false })
  },
  parts: (p, model) => {
    const disabled = p.props.disabled === true || p.reads.fieldset?.disabled === true
    const invalid = p.props.invalid === true
    const controlId = p.props.id ?? p.id("control")
    const labelId = `${controlId}-label`
    const descriptionId = `${controlId}-description`
    const errorId = `${controlId}-error`
    const legendId = `${controlId}-legend`
    const showError = invalid && !disabled
    const describedBy = showError ? errorId : p.props.described === true ? descriptionId : undefined
    const focusable = <B extends { on(event: "focus" | "blur", handler: any): B }>(b: B) =>
      b.on("focus", FieldMessage.Focused()).on("blur", FieldMessage.Blurred())
    const marked = showError ? { invalid: true } : {}
    const error = p.part(heading, (b) => b.style({ id: errorId, role: "alert" }))
    return {
      disabled,
      invalid,
      valid: p.props.invalid === false,
      touched: model.touched,
      dirty: p.props.dirty === true,
      filled: p.props.filled === true,
      focused: model.focused,
      root: p.part(layout, (b) => b.style({ disabled })),
      label: p.part(heading, (b) => b.style({ id: labelId })),
      control: p.part(control, (b) =>
        focusable(b.style({ id: controlId, labelledBy: labelId, describedBy, disabled, ...marked }))),
      legend: p.part(heading, (b) => b.style({ id: legendId })),
      focusWithin: p.part(layout, (b) => b.style({ disabled })),
      group: p.part(layout, (b) => b.style({ role: "group", labelledBy: legendId, describedBy, disabled })),
      member: p.part(control, (b) => focusable(b.style({ describedBy, disabled, ...marked }))),
      description: p.part(heading, (b) => b.style({ id: descriptionId })),
      error: <B extends Parameters<typeof error>[0]>(b: B) => (showError ? error(b) : undefined)
    }
  }
})

/** The `invalid` and `filled` props of a field from its `Validation` state. */
export const fieldValidationProps = (field: Validation.Field<unknown>) => ({
  invalid: field._tag === "Invalid" ? true : field._tag === "Valid" ? false : undefined,
  filled: !field.empty
})
