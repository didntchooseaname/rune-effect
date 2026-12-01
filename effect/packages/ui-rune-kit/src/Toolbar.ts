import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import { keyed, layout } from "./internal/parts.ts"

export const ToolbarOrientation = Schema.Literals(["horizontal", "vertical"])
export type ToolbarOrientation = typeof ToolbarOrientation.Type

export const ToolbarItem = Schema.Struct({
  value: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
  focusableWhenDisabled: Schema.optional(Schema.Boolean),
  group: Schema.optional(Schema.String)
})
export type ToolbarItem = typeof ToolbarItem.Type

export const ToolbarGroup = Schema.Struct({
  value: Schema.String,
  disabled: Schema.optional(Schema.Boolean)
})
export type ToolbarGroup = typeof ToolbarGroup.Type

export const ToolbarProps = Schema.Struct({
  items: Schema.Array(ToolbarItem),
  groups: Schema.optional(Schema.Array(ToolbarGroup)),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(ToolbarOrientation)
})
export type ToolbarProps = typeof ToolbarProps.Type

/**
 * A row of controls that arrow keys move between, so Tab enters and leaves it as one stop.
 * A disabled item stays focusable when `focusableWhenDisabled`; leave its press handler off,
 * as `toolbar.isDisabled(value)` tells.
 */
export const Toolbar = Rune.component({
  name: "Toolbar",
  props: ToolbarProps,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => {
    const disabled = p.props.disabled === true
    const orientation = p.props.orientation ?? "horizontal"
    const groupOff = (group: string | undefined) =>
      group !== undefined && (p.props.groups ?? []).some((g) => g.value === group && g.disabled === true)
    const item = (value: string) => p.props.items.find((i) => i.value === value)
    const isDisabled = (value: string) => {
      const i = item(value)
      return disabled || i?.disabled === true || groupOff(i?.group)
    }
    const control = (value: string) => {
      const off = isDisabled(value)
      return { disabled: off, focusable: !off || item(value)?.focusableWhenDisabled === true }
    }
    return {
      disabled,
      orientation,
      isDisabled,
      root: p.part(layout, (b) => b.style({ role: "toolbar", focusGroup: true, orientation, disabled })),
      group: keyed(p.part(layout, (b, value: string) => b.style({ role: "group", disabled: disabled || groupOff(value) }))),
      button: keyed(p.part(layout, (b, value: string) => b.style({ role: "button", ...control(value) }))),
      link: keyed(p.part(layout, (b, value: string) => b.style({ role: "link", ...control(value) }))),
      input: keyed(p.part(["input"], (b, value: string) => b.style(control(value)))),
      separator: p.part(layout, (b) =>
        b.style({ role: "separator", orientation: orientation === "horizontal" ? "vertical" : "horizontal" }))
    }
  }
})
