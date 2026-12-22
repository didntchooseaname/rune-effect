import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { heading, layout, ownId, reading, toggled } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const AccordionOrientation = Schema.Literals(["vertical", "horizontal"])
export type AccordionOrientation = typeof AccordionOrientation.Type

export const AccordionProps = Schema.Struct({
  value: Schema.Array(Schema.String),
  multiple: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(AccordionOrientation),
  keepMounted: Schema.optional(Schema.Boolean)
})
export type AccordionProps = typeof AccordionProps.Type

export const AccordionToggleReason = Schema.Literals(["trigger-press"])

export const AccordionEvents = UiSchema.TaggedEnum({
  Toggled: { value: Schema.Array(Schema.String), reason: AccordionToggleReason }
})
export type AccordionEvents = typeof AccordionEvents.Type

const AccordionMessage = UiSchema.TaggedEnum({
  ToggledItem: { item: Schema.String, open: Schema.Boolean, reason: AccordionToggleReason }
})

const AccordionShared = Schema.Struct({
  value: Schema.Array(Schema.String),
  disabled: Schema.Boolean,
  orientation: AccordionOrientation,
  keepMounted: Schema.Boolean
})

const resolved = (props: AccordionProps) => ({
  value: props.value,
  disabled: props.disabled === true,
  orientation: props.orientation ?? "vertical",
  keepMounted: props.keepMounted === true
})

/**
 * A set of panels, each under a heading with a trigger that shows and hides it. The consumer
 * owns the open values and stores what `Toggled` reports. Draw one `AccordionItem` per item
 * inside the accordion's `view`.
 */
export const Accordion = Rune.component({
  name: "Accordion",
  props: AccordionProps,
  model: Schema.Struct({}),
  message: AccordionMessage,
  events: AccordionEvents,
  shares: { value: ({ props }) => resolved(props), schema: AccordionShared, receives: ["ToggledItem"] }
}).make({
  init: () => ({}),
  update: {
    ToggledItem: ($, m) =>
      $.props.disabled === true
        ? $.model
        : $.emit(AccordionEvents.Toggled({ value: toggled($.props.value, m.item, m.open, $.props.multiple === true), reason: m.reason }))
  },
  parts: (p) => {
    const r = resolved(p.props)
    return {
      ...r,
      multiple: p.props.multiple === true,
      root: p.part(layout, (b) => b.style({ disabled: r.disabled }))
    }
  }
})

export const AccordionItemProps = Schema.Struct({
  value: Schema.String,
  index: Schema.optional(Schema.Number),
  disabled: Schema.optional(Schema.Boolean),
  keepMounted: Schema.optional(Schema.Boolean)
})
export type AccordionItemProps = typeof AccordionItemProps.Type

export const AccordionItemEvents = UiSchema.TaggedEnum({
  Toggled: { open: Schema.Boolean, reason: AccordionToggleReason }
})
export type AccordionItemEvents = typeof AccordionItemEvents.Type

const AccordionItemMessage = UiSchema.TaggedEnum({ PressedTrigger: {} })

/**
 * One item of an `Accordion`. `item.panel(builder)` is `undefined` while the item is closed,
 * unless `keepMounted` (the item's, else the accordion's) keeps it drawn and `hidden`; the
 * panel is a region named by the trigger.
 */
export const AccordionItem = Rune.component({
  name: "AccordionItem",
  props: AccordionItemProps,
  model: Schema.Struct({}),
  message: AccordionItemMessage,
  events: AccordionItemEvents,
  reads: { accordion: Accordion }
}).make({
  init: () => ({}),
  update: {
    PressedTrigger: ($) => {
      if ($.props.disabled === true || $.reads.accordion.disabled) return $.model
      const open = !$.reads.accordion.value.includes($.props.value)
      return $.send(Accordion, { _tag: "ToggledItem", item: $.props.value, open, reason: "trigger-press" })
        .emit(AccordionItemEvents.Toggled({ open, reason: "trigger-press" }))
    }
  },
  parts: (p) => {
    const accordion = p.reads.accordion
    const open = accordion.value.includes(p.props.value)
    const disabled = p.props.disabled === true || accordion.disabled
    let triggerId = p.id("trigger")
    const panel = reading(
      p.part(layout, (b, id: string) =>
        b.style({ id, role: "region", labelledBy: triggerId, hidden: !open, ...Motion.drops })),
      (b) => ownId(b) ?? `${triggerId}-panel`
    )
    const keepMounted = p.props.keepMounted ?? accordion.keepMounted
    return {
      value: p.props.value,
      index: p.props.index,
      open,
      disabled,
      orientation: accordion.orientation,
      root: p.part(layout, (b) => b.style({ disabled })),
      header: reading(
        p.part(heading, (b, level: number) => b.style({ role: "heading", level })),
        (b) => (b as { readonly elementProps: { readonly level?: number } }).elementProps.level ?? 3
      ),
      trigger: reading(
        p.part(layout, (b, id: string) =>
          b.style({ id, role: "button", expanded: open, disabled, focusable: !disabled, ...(open ? { controls: `${id}-panel` } : {}) })
            .on("press", AccordionItemMessage.PressedTrigger())),
        (b) => (triggerId = ownId(b) ?? triggerId)
      ),
      panel: <B extends Parameters<typeof panel>[0]>(b: B) => (open || keepMounted ? panel(b) : undefined)
    }
  }
})
