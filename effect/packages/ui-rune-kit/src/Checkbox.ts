import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { CheckboxGroupKey, CheckboxGroupMessage, type CheckboxGroupShared } from "./internal/checkboxGroup.ts"
import { constraintStyle, layout } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"

export const CheckboxProps = Schema.Struct({
  checked: Schema.optional(Schema.Boolean),
  indeterminate: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  customValidity: Schema.optional(Schema.String),
  value: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  uncheckedValue: Schema.optional(Schema.String),
  parent: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type CheckboxProps = typeof CheckboxProps.Type

export const CheckboxEvents = UiSchema.TaggedEnum({ Toggled: { checked: Schema.Boolean } })
export type CheckboxEvents = typeof CheckboxEvents.Type

const CheckboxMessage = UiSchema.TaggedEnum({ Pressed: {} })

const isMember = (props: CheckboxProps) => props.parent !== true && props.value !== undefined

const resolve = (props: CheckboxProps, group: typeof CheckboxGroupShared.Type | undefined) => {
  const own = {
    indeterminate: props.indeterminate === true,
    disabled: props.disabled === true || group?.disabled === true,
    readOnly: props.readOnly === true,
    required: props.required === true
  }
  if (props.parent === true && group?.parent != null) {
    const { checked, controls, indeterminate } = group.parent
    return { ...own, role: "parent" as const, checked, indeterminate: own.indeterminate || indeterminate, controls }
  }
  if (group !== undefined && isMember(props)) {
    return { ...own, role: "member" as const, checked: group.value.includes(props.value!), controls: "" }
  }
  return { ...own, role: undefined, checked: props.checked === true, controls: "" }
}

/**
 * A checkbox whose value lives in the consumer's Model; emits `Toggled` with the asked-for
 * value. Inside a `CheckboxGroup` the group ticks it instead. With a `name`, a `Form` gets its
 * `value` (`"on"` by default) while it is ticked and its `uncheckedValue`, if any, otherwise.
 * A required checkbox that isn't ticked fails its constraints, as a native one does: a `Form`
 * with `validate` refuses to submit and focuses it, unless it is disabled. `customValidity` fails it with a
 * message of the consumer's.
 */
export const Checkbox = Rune.component({
  name: "Checkbox",
  props: CheckboxProps,
  model: Schema.Struct({}),
  message: CheckboxMessage,
  events: CheckboxEvents,
  reads: {
    group: {
      provider: CheckboxGroupKey,
      optional: true,
      report: (_model, props, id) =>
        isMember(props) ? { value: props.value!, disabled: props.disabled === true, id: props.id ?? id("root") } : null
    }
  }
}).make({
  init: () => ({}),
  update: {
    Pressed: ($) => {
      const r = resolve($.props, $.reads.group)
      if (r.disabled || r.readOnly) return $.model
      const toggled = $.emit(CheckboxEvents.Toggled({ checked: r.indeterminate ? true : !r.checked }))
      switch (r.role) {
        case "member":
          return toggled.send(CheckboxGroupKey, CheckboxGroupMessage.ToggledItem({ value: $.props.value! }))
        case "parent":
          return toggled.send(CheckboxGroupKey, CheckboxGroupMessage.ToggledParent())
        default:
          return toggled
      }
    }
  },
  parts: (p) => {
    const r = resolve(p.props, p.reads.group)
    const id = p.props.id ?? (r.role === "member" ? p.id("root") : undefined)
    // A ticked checkbox submits `value` ("on" by default), an unticked one `uncheckedValue`; a
    // member without a `name` takes its group's, and a parent submits nothing.
    const name = r.role === "parent" ? undefined : p.props.name ?? (r.role === "member" ? p.reads.group?.name ?? undefined : undefined)
    const formValue = r.checked ? p.props.value ?? "on" : p.props.uncheckedValue
    const validity = Validity.checked(r.checked, { required: r.required, customValidity: p.props.customValidity })
    return {
      checked: r.checked,
      indeterminate: r.indeterminate,
      disabled: r.disabled,
      readOnly: r.readOnly,
      required: r.required,
      validity,
      root: p.part(layout, (b) =>
        b.style({
          role: "checkbox",
          checked: r.checked,
          mixed: r.indeterminate,
          disabled: r.disabled,
          focusable: !r.disabled,
          ...(id === undefined ? {} : { id }),
          ...(name === undefined ? {} : { name, formValue }),
          ...(r.controls === "" ? {} : { controls: r.controls }),
          ...constraintStyle(validity, r.required, !r.disabled)
        }).on("press", CheckboxMessage.Pressed())),
      indicator: p.part(layout, (b) => b)
    }
  }
})
