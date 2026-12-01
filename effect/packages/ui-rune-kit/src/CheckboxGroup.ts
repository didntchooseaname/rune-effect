import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { CheckboxGroupKey, CheckboxGroupMessage, CheckboxGroupReport, CheckboxGroupShared } from "./internal/checkboxGroup.ts"
import { layout, toggled } from "./internal/parts.ts"

export const CheckboxGroupProps = Schema.Struct({
  value: Schema.Array(Schema.String),
  allValues: Schema.optional(Schema.Array(Schema.String)),
  disabled: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String)
})
export type CheckboxGroupProps = typeof CheckboxGroupProps.Type

export const CheckboxGroupEvents = UiSchema.TaggedEnum({ Updated: { value: Schema.Array(Schema.String) } })
export type CheckboxGroupEvents = typeof CheckboxGroupEvents.Type

const CheckboxGroupModel = Schema.Struct({ remembered: Schema.Array(Schema.String) })

type Report = typeof CheckboxGroupReport.Type

const parentOf = (collected: ReadonlyArray<Report>, props: CheckboxGroupProps) => {
  const all = props.allValues
  if (all === undefined) return null
  const value = new Set(props.value)
  const ticked = all.filter((item) => value.has(item)).length
  return {
    checked: all.length > 0 && ticked === all.length,
    indeterminate: ticked > 0 && ticked < all.length,
    controls: all.flatMap((item) => collected.flatMap((r) => (r !== null && r.value === item ? [r.id] : [])).sort()).join(" ")
  }
}

/** The parent checkbox cycles mixed, all, none and back to the mixed selection it remembers. */
const cycle = (remembered: ReadonlyArray<string>, props: CheckboxGroupProps, collected: ReadonlyArray<Report>) => {
  const all = props.allValues ?? []
  const locked = new Set(collected.flatMap((r) => (r?.disabled === true ? [r.value] : [])))
  const free = all.filter((item) => !locked.has(item))
  if (free.length === 0) return undefined
  const ticked = new Set(props.value)
  const status = (values: ReadonlyArray<string>) => {
    const set = new Set(values)
    const count = free.filter((item) => set.has(item)).length
    return count === 0 ? "none" : count === free.length ? "all" : "some"
  }
  const keep = (values: ReadonlyArray<string>) => {
    const set = new Set(values)
    return all.filter((item) => (locked.has(item) ? ticked : set).has(item))
  }
  switch (status(props.value)) {
    case "all":
      return { value: keep([]), remembered }
    case "some":
      return { value: keep(all), remembered: props.value }
    case "none":
      return { value: keep(status(remembered) === "some" ? remembered : all), remembered }
  }
}

/**
 * A group of checkboxes whose ticked values live in the consumer's Model. A `Checkbox` with a
 * `value` inside it is a member; one with `parent: true` ticks or clears them all (give the
 * group `allValues`). Each ticked member submits its `value` under its own `name`, or the
 * group's `name` when it has none.
 */
export const CheckboxGroup = Rune.component({
  name: "CheckboxGroup",
  props: CheckboxGroupProps,
  model: CheckboxGroupModel,
  message: CheckboxGroupMessage,
  events: CheckboxGroupEvents,
  shares: {
    key: CheckboxGroupKey,
    value: ({ collected, props }) => ({
      value: props.value,
      disabled: props.disabled === true,
      name: props.name ?? null,
      parent: parentOf(collected, props)
    }),
    schema: CheckboxGroupShared,
    receives: ["ToggledItem", "ToggledParent"],
    collects: { schema: CheckboxGroupReport }
  }
}).make({
  init: ($) => ({ remembered: $.props.value }),
  update: {
    ToggledItem: ($, m) => {
      if ($.props.disabled === true) return $.model
      const next = toggled($.props.value, m.value, !$.props.value.includes(m.value), true)
      return $.evolve({ remembered: () => next }).emit(CheckboxGroupEvents.Updated({ value: next }))
    },
    ToggledParent: ($) => {
      if ($.props.disabled === true) return $.model
      const next = cycle($.model.remembered, $.props, $.collected)
      return next === undefined
        ? $.model
        : $.evolve({ remembered: () => next.remembered }).emit(CheckboxGroupEvents.Updated({ value: next.value }))
    }
  },
  parts: (p) => {
    const disabled = p.props.disabled === true
    return {
      value: p.props.value,
      disabled,
      root: p.part(layout, (b) => b.style({ role: "group", disabled }))
    }
  }
})
