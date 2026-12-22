import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { type TextFilter, textFilter } from "./internal/filter.ts"
import { FilterMode, filterItems, groupsOf, moveHighlight, PopupAlign, PopupSide, slug, valuesOf } from "./internal/listbox.ts"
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
import * as Validity from "./Validity.ts"
import * as Motion from "./Motion.ts"

export const ComboboxFilterMode = FilterMode
export type ComboboxFilterMode = FilterMode

export const ComboboxItem = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
  group: Schema.optional(Schema.String)
})
export type ComboboxItem = typeof ComboboxItem.Type

export const ComboboxValue = Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)]))
export type ComboboxValue = typeof ComboboxValue.Type

export const ComboboxChangeReason = Schema.Literals([
  "trigger-press",
  "outside-press",
  "item-press",
  "close-press",
  "escape-key",
  "list-navigation",
  "input-change",
  "input-clear",
  "clear-press",
  "none",
  "chip-remove-press"
])
export type ComboboxChangeReason = typeof ComboboxChangeReason.Type

export const ComboboxHighlightReason = Schema.Literals(["keyboard", "pointer", "none"])
export type ComboboxHighlightReason = typeof ComboboxHighlightReason.Type

export const ComboboxProps = Schema.Struct({
  side: Schema.optional(PopupSide),
  align: Schema.optional(PopupAlign),
  sideOffset: Schema.optional(Schema.Number),
  open: Schema.Boolean,
  inputValue: Schema.String,
  items: Schema.Array(ComboboxItem),
  value: Schema.optional(ComboboxValue),
  multiple: Schema.optional(Schema.Boolean),
  filter: Schema.optional(FilterMode),
  filteredItems: Schema.optional(Schema.Array(ComboboxItem)),
  limit: Schema.optional(Schema.Number),
  locale: Schema.optional(Schema.String),
  autoHighlight: Schema.optional(Schema.Boolean),
  highlightItemOnHover: Schema.optional(Schema.Boolean),
  loopFocus: Schema.optional(Schema.Boolean),
  placeholder: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  customValidity: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String)
})
export type ComboboxProps = typeof ComboboxProps.Type

export const ComboboxEvents = UiSchema.TaggedEnum({
  Highlighted: { value: Schema.NullOr(Schema.String), index: Schema.Number, reason: ComboboxHighlightReason },
  Picked: { value: ComboboxValue, reason: ComboboxChangeReason },
  RequestedClose: { reason: ComboboxChangeReason },
  RequestedInputValue: { inputValue: Schema.String, reason: ComboboxChangeReason },
  RequestedOpen: { reason: ComboboxChangeReason }
})
export type ComboboxEvents = typeof ComboboxEvents.Type

const ComboboxMessage = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Keyed: { key: Schema.String },
  PressedTrigger: {},
  PressedItem: { value: Schema.String },
  HoveredItem: { value: Schema.String },
  MovedPointer: { value: Schema.String },
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  Blurred: {},
  PressedClear: {},
  RemovedChip: { value: Schema.String }
})

/** Whether the input shows the single selection's label, as the locale compares it. */
const showsSelection = (props: ComboboxProps) => {
  const query = props.inputValue.trim()
  const value = valuesOf(props.value)[0]
  if (props.multiple === true || query === "" || value === undefined || value === "") return false
  const label = props.items.find((i) => i.value === value)?.label ?? value
  return label.length === query.length && textFilter(props.locale).contains(label, query)
}

/** What the list shows: all items while the input shows the single selection's label. */
const shownItems = (props: ComboboxProps) => {
  const bypass = showsSelection(props)
  if (props.filteredItems !== undefined && !bypass) return props.filteredItems
  return filterItems(props.items, bypass ? "" : props.inputValue, props.filter ?? "contains", props.limit, props.locale)
}

/**
 * The matchers a `Combobox` filters with, for a consumer's own filter. Each takes an item's text
 * and the query, and ignores case, accents and punctuation. An empty query matches everything.
 */
export interface ComboboxFilter extends TextFilter {}

/** The `ComboboxFilter` for a locale, the runtime's when left out. It's cached. */
export const makeComboboxFilter = (locale?: string | undefined): ComboboxFilter => textFilter(locale)

/**
 * An input that filters a list of items to pick from. The consumer owns `open`, `inputValue`
 * and `value`. Focus stays in the input: arrow keys highlight an item, Enter picks it. The
 * pointer highlights items once it moves over the list. With `multiple`, Backspace in the empty
 * input removes the last value. A required combobox with no value picked (an empty string counts
 * as none) fails its constraints, whatever the input holds: a `Form` with `validate` refuses to
 * submit and focuses the input.
 */
export const Combobox = Rune.component({
  name: "Combobox",
  props: ComboboxProps,
  // `pointer`: the pointer has moved over the list since it opened or the keyboard last moved the highlight.
  model: Schema.Struct({ highlighted: Schema.NullOr(Schema.String), dismissed: Schema.Boolean, pointer: Schema.Boolean }),
  message: ComboboxMessage,
  events: ComboboxEvents
}).make({
  init: () => ({ highlighted: null, dismissed: false, pointer: false }),
  update: ($, message) => {
    const props = $.props
    if (props.disabled === true) return $.model
    const shown = shownItems(props)
    const values = valuesOf(props.value)
    const multiple = props.multiple === true
    const highlight = (value: string | null, reason: ComboboxHighlightReason, pointer = reason === "pointer" && $.model.pointer) => {
      const next = $.set({ highlighted: value, dismissed: false, pointer })
      return value === $.model.highlighted
        ? next
        : next.emit(ComboboxEvents.Highlighted({ value, index: shown.findIndex((i) => i.value === value), reason }))
    }
    const pick = (value: string) => {
      const item = props.items.find((i) => i.value === value)
      if (item === undefined || item.disabled === true || props.readOnly === true) return $.model
      if (multiple) {
        const next = toggled(values, value, !values.includes(value), true)
        return $.emit(ComboboxEvents.Picked({ value: next, reason: "item-press" }))
          .emit(ComboboxEvents.RequestedInputValue({ inputValue: "", reason: "item-press" }))
      }
      return $.set({ highlighted: null, dismissed: false, pointer: false })
        .emit(ComboboxEvents.Picked({ value, reason: "item-press" }))
        .emit(ComboboxEvents.RequestedInputValue({ inputValue: item.label, reason: "item-press" }))
        .emit(ComboboxEvents.RequestedClose({ reason: "item-press" }))
    }
    return ComboboxMessage.match(message, {
      Typed: ({ text }) => {
        if (props.readOnly === true) return $.model
        const reason = text === "" ? "input-clear" : "input-change"
        const first = filterItems(props.items, text, props.filter ?? "contains", props.limit, props.locale)
          .find((i) => i.disabled !== true)
        const next = highlight(props.autoHighlight === true ? first?.value ?? null : null, "none")
          .emit(ComboboxEvents.RequestedInputValue({ inputValue: text, reason }))
        return props.open ? next : next.emit(ComboboxEvents.RequestedOpen({ reason }))
      },
      Keyed: ({ key }) => {
        if (key === "Backspace") {
          return multiple && props.readOnly !== true && props.inputValue === "" && values.length > 0
            ? $.emit(ComboboxEvents.Picked({ value: values.slice(0, -1), reason: "none" }))
            : $.model
        }
        if (key === "Enter") return props.open && $.model.highlighted !== null ? pick($.model.highlighted) : $.model
        const by = key === "ArrowDown" ? 1 : -1
        if (!props.open) {
          const target = moveHighlight(shown, null, by, true)
          return highlight(target?.value ?? null, "keyboard").emit(ComboboxEvents.RequestedOpen({ reason: "list-navigation" }))
        }
        const target = moveHighlight(shown, $.model.highlighted, by, props.loopFocus !== false)
        return target === undefined ? $.model : highlight(target.value, "keyboard")
      },
      PressedTrigger: () => {
        // The press that dismissed the open list lands here too.
        if ($.model.dismissed) return $.evolve({ dismissed: () => false })
        const reset = $.evolve({ pointer: () => false })
        return props.open
          ? reset.emit(ComboboxEvents.RequestedClose({ reason: "trigger-press" }))
          : reset.emit(ComboboxEvents.RequestedOpen({ reason: "trigger-press" }))
      },
      PressedItem: ({ value }) => pick(value),
      HoveredItem: ({ value }) => (props.highlightItemOnHover === false || !$.model.pointer ? $.model : highlight(value, "pointer")),
      MovedPointer: ({ value }) => (props.highlightItemOnHover === false || $.model.pointer ? $.model : highlight(value, "pointer", true)),
      Dismissed: ({ reason }) =>
        props.open
          ? $.set({ highlighted: null, dismissed: reason === "outside", pointer: false })
            .emit(ComboboxEvents.RequestedClose({ reason: reason === "escape" ? "escape-key" : "outside-press" }))
          : $.model,
      Blurred: () => ($.model.dismissed ? $.evolve({ dismissed: () => false }) : $.model),
      PressedClear: () =>
        $.emit(ComboboxEvents.Picked({ value: multiple ? [] : null, reason: "clear-press" }))
          .emit(ComboboxEvents.RequestedInputValue({ inputValue: "", reason: "clear-press" })),
      RemovedChip: ({ value }) => $.emit(ComboboxEvents.Picked({ value: values.filter((v) => v !== value), reason: "chip-remove-press" }))
    })
  },
  parts: (p, model) => {
    const props = p.props
    const shown = shownItems(props)
    const values = valuesOf(props.value)
    const disabled = props.disabled === true
    const base = props.id ?? p.id("combobox")
    let inputId = base
    const listId = `${base}-list`
    const labelId = `${base}-label`
    const itemId = (v: string) => `${listId}-${slug(v)}`
    const highlighted = props.open ? model.highlighted : null
    const isSelected = (v: string) => values.includes(v)
    const validity = Validity.choice(values.some((v) => v !== ""), {
      required: props.required === true,
      customValidity: props.customValidity,
      kind: "list"
    })
    const none = <B>(_: B) => undefined
    const item = p.part(layout, (b, value: string) => {
      const it = props.items.find((i) => i.value === value)
      const off = disabled || it?.disabled === true
      const el = b.style({ id: itemId(value), role: "option", selected: isSelected(value), checked: isSelected(value), disabled: off, ...(it === undefined ? {} : { label: it.label }) })
      if (off) return el
      const pressable = el.on("press", ComboboxMessage.PressedItem({ value }))
      if (props.highlightItemOnHover === false) return pressable
      const hovered = pressable.on("hover", (h) => (h.inside ? ComboboxMessage.HoveredItem({ value }) : undefined))
      // Hover highlights only after the pointer moves, not when the list opens or scrolls under it.
      return model.pointer ? hovered : hovered.on("pointermove", ComboboxMessage.MovedPointer({ value }))
    })
    const indicator = p.part(heading, (b) => b)
    const group = p.part(layout, (b, name: string) => b.style({ role: "group", labelledBy: `${listId}-group-${slug(name)}` }))
    const groupLabel = p.part(heading, (b, name: string) => b.style({ id: `${listId}-group-${slug(name)}` }))
    const clear = p.part(layout, (b) => b.style({ role: "button", label: "Clear", focusable: false }).on("press", ComboboxMessage.PressedClear()))
    const chip = p.part(layout, (b, _value: string) => b.style({ role: "listitem" }))
    const labelOf = (value: string) => props.items.find((i) => i.value === value)?.label ?? value
    const chipRemove = p.part(layout, (b, value: string) =>
      b.style({ role: "button", label: `Remove ${labelOf(value)}`, focusable: false }).on("press", ComboboxMessage.RemovedChip({ value })))
    const removesLast = props.multiple === true && props.readOnly !== true && props.inputValue === "" && values.length > 0
    return {
      open: props.open,
      mounted: props.open,
      inline: false,
      selected: props.multiple === true ? values : values[0] ?? null,
      selectedItems: values.flatMap((v) => props.items.filter((i) => i.value === v)),
      placeholder: values.length === 0,
      disabled,
      readOnly: props.readOnly === true,
      required: props.required === true,
      validity,
      multiple: props.multiple === true,
      side: props.side ?? "bottom",
      align: props.align ?? "start",
      highlighted,
      items: shown,
      groups: groupsOf(shown),
      listEmpty: shown.length === 0,
      label: p.part(heading, (b) => b.style({ id: labelId })),
      value: p.part(heading, (b) => b),
      inputGroup: p.part(layout, (b) => b.style({ disabled })),
      input: reading(
        p.part(["input"], (b, id: string) => {
          const el = b.style({
            id,
            role: "combobox",
            hasPopup: "listbox",
            expanded: props.open,
            controls: listId,
            labelledBy: labelId,
            disabled,
            ...formField(props.name, props.form, props.multiple === true ? values : values[0] ?? ""),
            ...constraintStyle(validity, props.required === true, !disabled && props.readOnly !== true),
            ...(highlighted === null ? {} : { activeDescendant: itemId(highlighted) }),
            ...(props.placeholder === undefined ? {} : { placeholder: props.placeholder })
          }).value(props.inputValue)
          return disabled ? el : el
            .on("input", (e) => ComboboxMessage.Typed({ text: e.value }))
            .on("blur", ComboboxMessage.Blurred())
            .on("keydown", (k) =>
              k.key === "ArrowDown" || k.key === "ArrowUp" || (k.key === "Enter" && props.open) ||
                (k.key === "Backspace" && removesLast && !chorded(k))
                ? ComboboxMessage.Keyed({ key: k.key })
                : undefined, { preventDefault: true })
        }),
        (b) => (inputId = ownId(b) ?? inputId)
      ),
      trigger: p.part(layout, (b) => {
        const el = b.style({ role: "button", label: "Show options", hasPopup: "listbox", expanded: props.open, controls: listId, disabled, focusable: false })
        return disabled ? el : el.on("press", ComboboxMessage.PressedTrigger())
      }),
      icon: p.part(heading, (b) => b),
      clear: <B extends View.PartTarget<LayoutTag>>(o: { readonly element: B; readonly keepMounted?: boolean | undefined }) =>
        o.keepMounted === true || values.length > 0 || props.inputValue !== "" ? clear(o.element) : undefined,
      chips: p.part(layout, (b) => b.style({ role: "list" })),
      chip: keyed(chip),
      chipRemove: keyed(chipRemove),
      backdrop: p.part(layout, (b) => b),
      positioner: p.part(layout, (b) =>
        b.style({
          layer: true,
          anchor: inputId,
          side: props.side ?? "bottom",
          anchorAlign: props.align ?? "start",
          anchorGap: props.sideOffset ?? 4,
          anchorFit: true,
          ...Motion.drops
        }).on("dismiss", (d) => ComboboxMessage.Dismissed({ reason: d.reason }))),
      popup: p.part(layout, (b) => b),
      arrow: none,
      list: p.part(layout, (b) =>
        b.style({ id: listId, role: "listbox", labelledBy: labelId, ...(props.multiple === true ? { multiselectable: true } : {}) })),
      row: p.part(layout, (b) => b.style({ role: "row" })),
      item: keyed(item),
      itemIndicator: <B extends View.PartTarget<HeadingTag>>(o: { readonly element: B; readonly value: string; readonly keepMounted?: boolean | undefined }) =>
        o.keepMounted === true || isSelected(o.value) ? indicator(o.element) : undefined,
      group: <B extends View.PartTarget<LayoutTag>>(o: { readonly element: B; readonly group: string }) => group(o.element, o.group),
      groupLabel: <B extends View.PartTarget<HeadingTag>>(o: { readonly element: B; readonly group: string }) => groupLabel(o.element, o.group),
      separator: p.part(layout, (b) => b.style({ role: "separator" })),
      empty: p.part(heading, (b) => b.style({ role: "status" }))
    }
  }
})
