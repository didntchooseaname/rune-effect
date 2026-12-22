import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { type TextFilter, textFilter } from "./internal/filter.ts"
import { FilterMode, filterItems, groupsOf, moveHighlight, PopupAlign, PopupSide, slug } from "./internal/listbox.ts"
import { constraintStyle, formField, heading, type HeadingTag, keyed, layout, type LayoutTag, ownId, reading } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"
import * as Motion from "./Motion.ts"

export const AutocompleteFilterMode = FilterMode
export type AutocompleteFilterMode = FilterMode

export const AutocompleteItem = Schema.Struct({
  value: Schema.String,
  label: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  group: Schema.optional(Schema.String)
})
export type AutocompleteItem = typeof AutocompleteItem.Type

export const AutocompleteChangeReason = Schema.Literals([
  "trigger-press",
  "outside-press",
  "item-press",
  "escape-key",
  "list-navigation",
  "input-change",
  "input-clear",
  "clear-press",
  "none"
])
export type AutocompleteChangeReason = typeof AutocompleteChangeReason.Type

export const AutocompleteHighlightReason = Schema.Literals(["keyboard", "pointer", "none"])
export type AutocompleteHighlightReason = typeof AutocompleteHighlightReason.Type

export const AutocompleteProps = Schema.Struct({
  side: Schema.optional(PopupSide),
  align: Schema.optional(PopupAlign),
  sideOffset: Schema.optional(Schema.Number),
  open: Schema.Boolean,
  value: Schema.String,
  items: Schema.Array(AutocompleteItem),
  mode: Schema.optional(Schema.Literals(["list", "both", "inline", "none"])),
  filter: Schema.optional(FilterMode),
  filteredItems: Schema.optional(Schema.Array(AutocompleteItem)),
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
export type AutocompleteProps = typeof AutocompleteProps.Type

export const AutocompleteEvents = UiSchema.TaggedEnum({
  Highlighted: { value: Schema.NullOr(Schema.String), index: Schema.Number, reason: AutocompleteHighlightReason },
  RequestedClose: { reason: AutocompleteChangeReason },
  RequestedOpen: { reason: AutocompleteChangeReason },
  Updated: { value: Schema.String, reason: AutocompleteChangeReason }
})
export type AutocompleteEvents = typeof AutocompleteEvents.Type

const AutocompleteMessage = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Keyed: { key: Schema.String },
  PressedTrigger: {},
  PressedItem: { value: Schema.String },
  HoveredItem: { value: Schema.String },
  MovedPointer: { value: Schema.String },
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  Blurred: {},
  PressedClear: {}
})

const labeled = (items: ReadonlyArray<AutocompleteItem>) => items.map((i) => ({ ...i, label: i.label ?? i.value }))

const shownItems = (props: AutocompleteProps) => {
  if (props.filteredItems !== undefined) return labeled(props.filteredItems)
  const filtering = props.mode === undefined || props.mode === "list" || props.mode === "both"
  return filterItems(labeled(props.items), filtering ? props.value : "", props.filter ?? "contains", props.limit, props.locale)
}

/**
 * The matchers an `Autocomplete` filters with, for a consumer's own filter. Each takes an item's
 * text and the query, and ignores case, accents and punctuation. An empty query matches
 * everything.
 */
export interface AutocompleteFilter extends TextFilter {}

/** The `AutocompleteFilter` for a locale, the runtime's when left out. It's cached. */
export const makeAutocompleteFilter = (locale?: string | undefined): AutocompleteFilter => textFilter(locale)

/**
 * A text input that suggests completions. The input's text is the value: typing emits
 * `Updated`, and picking a suggestion emits `Updated` with it and closes the list. The pointer
 * highlights suggestions once it moves over the list. The input is the form control: a required
 * autocomplete with no text fails its constraints, and a `Form` with `validate` refuses to submit and focuses it.
 */
export const Autocomplete = Rune.component({
  name: "Autocomplete",
  props: AutocompleteProps,
  // `pointer`: the pointer has moved over the list since it opened or the keyboard last moved the highlight.
  model: Schema.Struct({ highlighted: Schema.NullOr(Schema.String), dismissed: Schema.Boolean, pointer: Schema.Boolean }),
  message: AutocompleteMessage,
  events: AutocompleteEvents
}).make({
  init: () => ({ highlighted: null, dismissed: false, pointer: false }),
  update: ($, message) => {
    const props = $.props
    if (props.disabled === true) return $.model
    const shown = shownItems(props)
    const highlight = (value: string | null, reason: AutocompleteHighlightReason, pointer = reason === "pointer" && $.model.pointer) => {
      const next = $.set({ highlighted: value, dismissed: false, pointer })
      return value === $.model.highlighted
        ? next
        : next.emit(AutocompleteEvents.Highlighted({ value, index: shown.findIndex((i) => i.value === value), reason }))
    }
    const pick = (value: string) => {
      const item = props.items.find((i) => i.value === value)
      if (item === undefined || item.disabled === true || props.readOnly === true) return $.model
      return $.set({ highlighted: null, dismissed: false, pointer: false })
        .emit(AutocompleteEvents.Updated({ value: item.value, reason: "item-press" }))
        .emit(AutocompleteEvents.RequestedClose({ reason: "item-press" }))
    }
    return AutocompleteMessage.match(message, {
      Typed: ({ text }) => {
        if (props.readOnly === true) return $.model
        const reason = text === "" ? "input-clear" : "input-change"
        const first = filterItems(labeled(props.items), text, props.filter ?? "contains", props.limit, props.locale)
          .find((i) => i.disabled !== true)
        const next = highlight(props.autoHighlight === true ? first?.value ?? null : null, "none")
          .emit(AutocompleteEvents.Updated({ value: text, reason }))
        return props.open || text === "" ? next : next.emit(AutocompleteEvents.RequestedOpen({ reason }))
      },
      Keyed: ({ key }) => {
        if (key === "Enter") return props.open && $.model.highlighted !== null ? pick($.model.highlighted) : $.model
        const by = key === "ArrowDown" ? 1 : -1
        if (!props.open) {
          return highlight(moveHighlight(shown, null, by, true)?.value ?? null, "keyboard")
            .emit(AutocompleteEvents.RequestedOpen({ reason: "list-navigation" }))
        }
        const target = moveHighlight(shown, $.model.highlighted, by, props.loopFocus !== false)
        return target === undefined ? $.model : highlight(target.value, "keyboard")
      },
      PressedTrigger: () => {
        if ($.model.dismissed) return $.evolve({ dismissed: () => false })
        const reset = $.evolve({ pointer: () => false })
        return props.open
          ? reset.emit(AutocompleteEvents.RequestedClose({ reason: "trigger-press" }))
          : reset.emit(AutocompleteEvents.RequestedOpen({ reason: "trigger-press" }))
      },
      PressedItem: ({ value }) => pick(value),
      HoveredItem: ({ value }) => (props.highlightItemOnHover === false || !$.model.pointer ? $.model : highlight(value, "pointer")),
      MovedPointer: ({ value }) => (props.highlightItemOnHover === false || $.model.pointer ? $.model : highlight(value, "pointer", true)),
      Dismissed: ({ reason }) =>
        props.open
          ? $.set({ highlighted: null, dismissed: reason === "outside", pointer: false })
            .emit(AutocompleteEvents.RequestedClose({ reason: reason === "escape" ? "escape-key" : "outside-press" }))
          : $.model,
      Blurred: () => ($.model.dismissed ? $.evolve({ dismissed: () => false }) : $.model),
      PressedClear: () => $.emit(AutocompleteEvents.Updated({ value: "", reason: "clear-press" }))
    })
  },
  parts: (p, model) => {
    const props = p.props
    const shown = shownItems(props)
    const disabled = props.disabled === true
    const base = props.id ?? p.id("autocomplete")
    let inputId = base
    const listId = `${base}-list`
    const labelId = `${base}-label`
    const itemId = (v: string) => `${listId}-${slug(v)}`
    const highlighted = props.open ? model.highlighted : null
    const validity = Validity.text(props.value, { required: props.required === true, customValidity: props.customValidity })
    const none = <B>(_: B) => undefined
    const item = p.part(layout, (b, value: string) => {
      const it = props.items.find((i) => i.value === value)
      const off = disabled || it?.disabled === true
      const el = b.style({ id: itemId(value), role: "option", selected: value === highlighted, disabled: off, label: it?.label ?? value })
      if (off) return el
      const pressable = el.on("press", AutocompleteMessage.PressedItem({ value }))
      if (props.highlightItemOnHover === false) return pressable
      const hovered = pressable.on("hover", (h) => (h.inside ? AutocompleteMessage.HoveredItem({ value }) : undefined))
      // Hover highlights only after the pointer moves, not when the list opens or scrolls under it.
      return model.pointer ? hovered : hovered.on("pointermove", AutocompleteMessage.MovedPointer({ value }))
    })
    const group = p.part(layout, (b, name: string) => b.style({ role: "group", labelledBy: `${listId}-group-${slug(name)}` }))
    const groupLabel = p.part(heading, (b, name: string) => b.style({ id: `${listId}-group-${slug(name)}` }))
    const clear = p.part(layout, (b) => b.style({ role: "button", label: "Clear", focusable: false }).on("press", AutocompleteMessage.PressedClear()))
    return {
      open: props.open,
      mounted: props.open,
      inline: false,
      disabled,
      readOnly: props.readOnly === true,
      required: props.required === true,
      validity,
      highlighted,
      items: shown,
      groups: groupsOf(shown),
      listEmpty: shown.length === 0,
      label: p.part(heading, (b) => b.style({ id: labelId })),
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
            ...formField(props.name, props.form, props.value),
            ...constraintStyle(validity, props.required === true, !disabled && props.readOnly !== true),
            ...(highlighted === null ? {} : { activeDescendant: itemId(highlighted) }),
            ...(props.placeholder === undefined ? {} : { placeholder: props.placeholder })
          }).value(props.value)
          return disabled ? el : el
            .on("input", (e) => AutocompleteMessage.Typed({ text: e.value }))
            .on("blur", AutocompleteMessage.Blurred())
            .on("keydown", (k) =>
              k.key === "ArrowDown" || k.key === "ArrowUp" || (k.key === "Enter" && props.open) ? AutocompleteMessage.Keyed({ key: k.key }) : undefined, { preventDefault: true })
        }),
        (b) => (inputId = ownId(b) ?? inputId)
      ),
      trigger: p.part(layout, (b) => {
        const el = b.style({ role: "button", label: "Show suggestions", hasPopup: "listbox", expanded: props.open, controls: listId, disabled, focusable: false })
        return disabled ? el : el.on("press", AutocompleteMessage.PressedTrigger())
      }),
      icon: p.part(heading, (b) => b),
      clear: <B extends View.PartTarget<LayoutTag>>(o: { readonly element: B; readonly keepMounted?: boolean | undefined }) =>
        o.keepMounted === true || props.value !== "" ? clear(o.element) : undefined,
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
        }).on("dismiss", (d) => AutocompleteMessage.Dismissed({ reason: d.reason }))),
      popup: p.part(layout, (b) => b),
      arrow: none,
      list: p.part(layout, (b) => b.style({ id: listId, role: "listbox", labelledBy: labelId })),
      row: p.part(layout, (b) => b.style({ role: "row" })),
      item: keyed(item),
      group: <B extends View.PartTarget<LayoutTag>>(o: { readonly element: B; readonly group: string }) => group(o.element, o.group),
      groupLabel: <B extends View.PartTarget<HeadingTag>>(o: { readonly element: B; readonly group: string }) => groupLabel(o.element, o.group),
      separator: p.part(layout, (b) => b.style({ role: "separator" })),
      empty: p.part(heading, (b) => b.style({ role: "status" }))
    }
  }
})
