import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import {
  chorded,
  constraintStyle,
  formField,
  heading,
  type HeadingTag,
  keyed,
  layout,
  type LayoutTag,
  ownId,
  reading,
  toggled
} from "./internal/parts.ts"
import { type ListItem, moveHighlight, PopupAlign, PopupSide, slug, valuesOf } from "./internal/listbox.ts"
import * as Validity from "./Validity.ts"
import * as Motion from "./Motion.ts"

const itemSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({ value, label: Schema.String, disabled: Schema.optional(Schema.Boolean), group: Schema.optional(Schema.String) })

export const SelectItem = itemSchema(Schema.String)
export type SelectItem<V extends string = string> = ListItem<V>

export const SelectValue = Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)]))
export type SelectValue<V extends string = string> = V | ReadonlyArray<V> | null

export const SelectChangeReason = Schema.Literals([
  "trigger-press",
  "list-navigation",
  "item-press",
  "outside-press",
  "escape-key",
  "close-press",
  "none"
])
export type SelectChangeReason = typeof SelectChangeReason.Type

const propsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({
    side: Schema.optional(PopupSide),
    align: Schema.optional(PopupAlign),
    sideOffset: Schema.optional(Schema.Number),
    open: Schema.Boolean,
    items: Schema.Array(itemSchema(value)),
    value: Schema.optional(Schema.NullOr(Schema.Union([value, Schema.Array(value)]))),
    multiple: Schema.optional(Schema.Boolean),
    placeholder: Schema.optional(Schema.String),
    disabled: Schema.optional(Schema.Boolean),
    readOnly: Schema.optional(Schema.Boolean),
    required: Schema.optional(Schema.Boolean),
    customValidity: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    form: Schema.optional(Schema.String),
    id: Schema.optional(Schema.String),
    modal: Schema.optional(Schema.Boolean)
  })

export const SelectProps = propsSchema(Schema.String)
export type SelectProps = typeof SelectProps.Type

const eventsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  UiSchema.TaggedEnum({
    Picked: { value: Schema.NullOr(Schema.Union([value, Schema.Array(value)])), reason: SelectChangeReason },
    RequestedClose: { reason: SelectChangeReason },
    RequestedOpen: { reason: SelectChangeReason }
  })

export const SelectEvents = eventsSchema(Schema.String)
export type SelectEvents = typeof SelectEvents.Type

/**
 * A select whose items are typed by `options.value`. The consumer owns `open` and `value` and
 * stores what `RequestedOpen`, `RequestedClose` and `Picked` ask for. A required select with no
 * value (an empty string counts as none) fails its constraints: a `Form` with `validate` refuses to submit and
 * focuses the trigger.
 */
export const makeSelect = <V extends string>(options: { readonly value: Schema.Codec<V, string> }) => {
  const Events = eventsSchema(options.value)
  const Message = UiSchema.TaggedEnum({
    PressedTrigger: {},
    KeyedTrigger: { key: Schema.String },
    PressedItem: { value: options.value },
    FocusedItem: { value: options.value },
    Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
    PressedClose: {}
  })
  type Props = Omit<SelectProps, "items" | "value"> & { readonly items: ReadonlyArray<ListItem<V>>; readonly value?: SelectValue<V> | undefined }
  const start = (props: Props): V | null => {
    const selected = valuesOf(props.value)[0]
    return selected ?? moveHighlight(props.items, null, 1, false)?.value ?? null
  }
  return Rune.component({
    name: "Select",
    props: propsSchema(options.value),
    model: Schema.Struct({ highlighted: Schema.NullOr(options.value) }),
    message: Message,
    events: Events
  }).make({
    init: () => ({ highlighted: null }),
    update: ($, message) => {
      const props = $.props as Props
      const open = (reason: SelectChangeReason) =>
        props.disabled === true ? $.model : $.set({ highlighted: start(props) }).emit(Events.RequestedOpen({ reason }))
      const close = (reason: SelectChangeReason) => (props.open ? $.emit(Events.RequestedClose({ reason })) : $.model)
      return Message.match(message, {
        PressedTrigger: () => (props.open ? close("trigger-press") : open("trigger-press")),
        KeyedTrigger: () => (props.open ? $.model : open("list-navigation")),
        FocusedItem: ({ value }) => ($.model.highlighted === value ? $.model : $.set({ highlighted: value })),
        Dismissed: ({ reason }) => close(reason === "escape" ? "escape-key" : "outside-press"),
        PressedClose: () => close("close-press"),
        PressedItem: ({ value }) => {
          const item = props.items.find((i) => i.value === value)
          if (item === undefined || item.disabled === true || props.disabled === true || props.readOnly === true) return $.model
          if (props.multiple === true) {
            const values = valuesOf(props.value)
            return $.emit(Events.Picked({ value: toggled(values, value, !values.includes(value), true) as ReadonlyArray<V>, reason: "item-press" }))
          }
          return $.emit(Events.Picked({ value, reason: "item-press" })).emit(Events.RequestedClose({ reason: "item-press" }))
        }
      })
    },
    parts: (p, model) => {
      const props = p.props as Props
      const values = valuesOf(props.value)
      const disabled = props.disabled === true
      const base = props.id ?? p.id("select")
      let triggerId = base
      const listId = `${base}-list`
      const labelId = `${base}-label`
      const itemId = (v: V) => `${listId}-${slug(v)}`
      const labels = values.map((v) => props.items.find((i) => i.value === v)?.label ?? v)
      const isSelected = (v: V) => values.includes(v)
      // An empty string counts as no value, as in a native select.
      const validity = Validity.choice(values.some((v) => v !== ""), {
        required: props.required === true,
        customValidity: props.customValidity,
        kind: "list"
      })
      const item = p.part(layout, (b, value: V) => {
        const it = props.items.find((i) => i.value === value)
        const off = disabled || it?.disabled === true
        const el = b.style({
          id: itemId(value),
          role: "option",
          selected: isSelected(value),
          checked: isSelected(value),
          disabled: off,
          focusable: !off,
          ...(it === undefined ? {} : { label: it.label })
        }).focused(props.open && model.highlighted === value).on("focus", Message.FocusedItem({ value }))
        return off ? el : el.on("press", Message.PressedItem({ value }))
      })
      const indicator = p.part(heading, (b) => b)
      const group = p.part(layout, (b, name: string) => b.style({ role: "group", labelledBy: `${listId}-group-${slug(name)}` }))
      const groupLabel = p.part(heading, (b, name: string) => b.style({ id: `${listId}-group-${slug(name)}` }))
      const none = <B>(_: B) => undefined
      return {
        open: props.open,
        mounted: props.open,
        selected: (props.multiple === true ? values : values[0] ?? null) as V | ReadonlyArray<V> | null,
        placeholder: values.length === 0,
        valueText: values.length === 0 ? props.placeholder ?? "" : labels.join(", "),
        disabled,
        readOnly: props.readOnly === true,
        required: props.required === true,
        validity,
        multiple: props.multiple === true,
        side: props.side ?? "bottom",
        align: props.align ?? "start",
        highlighted: props.open ? model.highlighted : null,
        label: p.part(heading, (b) => b.style({ id: labelId })),
        trigger: reading(
          p.part(layout, (b, id: string) => {
            const el = b.style({
              id,
              role: "combobox",
              hasPopup: "listbox",
              expanded: props.open,
              controls: listId,
              labelledBy: labelId,
              disabled,
              focusable: !disabled,
              ...formField(props.name, props.form, props.multiple === true ? values : values[0] ?? ""),
              ...constraintStyle(validity, props.required === true, !disabled)
            })
            return disabled ? el : el.on("press", Message.PressedTrigger()).on("keydown", (k) =>
              !chorded(k) && (k.key === "ArrowDown" || k.key === "ArrowUp") ? Message.KeyedTrigger({ key: k.key }) : undefined, { preventDefault: true })
          }),
          (b) => (triggerId = ownId(b) ?? triggerId)
        ),
        value: p.part(heading, (b) => b),
        icon: p.part(heading, (b) => b),
        backdrop: p.part(layout, (b) => b),
        positioner: p.part(layout, (b) =>
          b.style({
            layer: true,
            modal: props.modal !== false,
            anchor: triggerId,
            side: props.side ?? "bottom",
            anchorAlign: props.align ?? "start",
            anchorGap: props.sideOffset ?? 4,
            anchorFit: true,
            ...Motion.drops
          }).on("dismiss", (d) => Message.Dismissed({ reason: d.reason }))),
        popup: p.part(layout, (b) => b),
        list: p.part(layout, (b) =>
          b.style({
            id: listId,
            role: "listbox",
            focusGroup: true,
            orientation: "vertical",
            labelledBy: labelId,
            ...(props.multiple === true ? { multiselectable: true } : {})
          })),
        item: keyed(item),
        itemText: p.part(heading, (b) => b),
        itemIndicator: <B extends View.PartTarget<HeadingTag>>(o: { readonly element: B; readonly value: V; readonly keepMounted?: boolean | undefined }) =>
          o.keepMounted === true || isSelected(o.value) ? indicator(o.element) : undefined,
        group: <B extends View.PartTarget<LayoutTag>>(o: { readonly element: B; readonly group: string }) => group(o.element, o.group),
        groupLabel: <B extends View.PartTarget<HeadingTag>>(o: { readonly element: B; readonly group: string }) => groupLabel(o.element, o.group),
        separator: p.part(layout, (b) => b.style({ role: "separator" })),
        close: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", Message.PressedClose())),
        arrow: none,
        scrollUpArrow: none,
        scrollDownArrow: none
      }
    }
  })
}

/** A select over string values. */
export const Select = makeSelect({ value: Schema.String })
