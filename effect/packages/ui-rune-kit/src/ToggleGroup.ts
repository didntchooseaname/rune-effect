import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { keyed, layout, toggled } from "./internal/parts.ts"

export const ToggleGroupOrientation = Schema.Literals(["horizontal", "vertical"])
export type ToggleGroupOrientation = typeof ToggleGroupOrientation.Type

const itemSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({ value, disabled: Schema.optional(Schema.Boolean) })

export const ToggleGroupItem = itemSchema(Schema.String)
export type ToggleGroupItem<V extends string = string> = { readonly value: V; readonly disabled?: boolean | undefined }

const propsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({
    value: Schema.Array(value),
    items: Schema.Array(itemSchema(value)),
    disabled: Schema.optional(Schema.Boolean),
    multiple: Schema.optional(Schema.Boolean),
    orientation: Schema.optional(ToggleGroupOrientation)
  })

export const ToggleGroupProps = propsSchema(Schema.String)
export type ToggleGroupProps = typeof ToggleGroupProps.Type

const eventsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  UiSchema.TaggedEnum({ Toggled: { value: Schema.Array(value) } })

export const ToggleGroupEvents = eventsSchema(Schema.String)
export type ToggleGroupEvents = typeof ToggleGroupEvents.Type

/**
 * A toggle group whose values are typed by `options.value`. Pressing an item toggles it:
 * alone unless `multiple`, so pressing the pressed item clears the group.
 */
export const makeToggleGroup = <V extends string>(options: { readonly value: Schema.Codec<V, string> }) => {
  const Events = eventsSchema(options.value)
  const Message = UiSchema.TaggedEnum({ Pressed: { value: options.value } })
  return Rune.component({
    name: "ToggleGroup",
    props: propsSchema(options.value),
    model: Schema.Struct({}),
    message: Message,
    events: Events
  }).make({
    init: () => ({}),
    update: {
      Pressed: ($, m) => {
        const item = $.props.items.find((i) => i.value === m.value)
        if ($.props.disabled === true || item === undefined || item.disabled === true) return $.model
        const on = !$.props.value.includes(m.value)
        return $.emit(Events.Toggled({ value: toggled($.props.value, m.value, on, $.props.multiple === true) as ReadonlyArray<V> }))
      }
    },
    parts: (p) => {
      const disabled = p.props.disabled === true
      const orientation = p.props.orientation ?? "horizontal"
      const isDisabled = (value: V) => disabled || p.props.items.some((i) => i.value === value && i.disabled === true)
      return {
        value: p.props.value,
        disabled,
        multiple: p.props.multiple === true,
        orientation,
        root: p.part(layout, (b) => b.style({ role: "group", focusGroup: true, orientation, disabled })),
        item: keyed(p.part(layout, (b, value: V) => {
          const off = isDisabled(value)
          const pressed = p.props.value.includes(value)
          const el = b.style({ role: "button", checked: pressed, selected: pressed, disabled: off, focusable: !off })
          return off ? el : el.on("press", Message.Pressed({ value }))
        }))
      }
    }
  })
}

/** A set of toggle buttons whose pressed values live in the consumer's Model. */
export const ToggleGroup = makeToggleGroup({ value: Schema.String })
