import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { idOf, keyed, layout } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const TabsOrientation = Schema.Literals(["horizontal", "vertical"])
export type TabsOrientation = typeof TabsOrientation.Type

export const TabsActivationDirection = Schema.Literals(["left", "right", "up", "down", "none"])
export type TabsActivationDirection = typeof TabsActivationDirection.Type

const tabSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({ value, disabled: Schema.optional(Schema.Boolean) })

export const TabsTab = tabSchema(Schema.String)
export type TabsTab<V extends string = string> = { readonly value: V; readonly disabled?: boolean | undefined }

const propsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({
    value: Schema.NullOr(value),
    tabs: Schema.Array(tabSchema(value)),
    orientation: Schema.optional(TabsOrientation),
    activateOnFocus: Schema.optional(Schema.Boolean),
    keepMounted: Schema.optional(Schema.Boolean),
    id: Schema.optional(Schema.String)
  })

export const TabsProps = propsSchema(Schema.String)
export type TabsProps = typeof TabsProps.Type

const eventsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  UiSchema.TaggedEnum({ Selected: { value, activationDirection: TabsActivationDirection } })

export const TabsEvents = eventsSchema(Schema.String)
export type TabsEvents = typeof TabsEvents.Type

interface Resolved<V extends string> {
  readonly value: V | null
  readonly tabs: ReadonlyArray<TabsTab<V>>
  readonly orientation?: TabsOrientation | undefined
}

/** Where `to` sits relative to the active tab, or `undefined` when it can't be activated. */
const requested = <V extends string>(props: Resolved<V>, to: V): TabsActivationDirection | undefined => {
  const after = props.tabs.findIndex((tab) => tab.value === to)
  if (after < 0 || props.tabs[after]!.disabled === true || to === props.value) return undefined
  const before = props.value === null ? -1 : props.tabs.findIndex((tab) => tab.value === props.value)
  if (before < 0) return "none"
  const later = after > before
  return props.orientation === "vertical" ? (later ? "down" : "up") : later ? "right" : "left"
}

/**
 * Tabs whose values are typed by `options.value`. The active value lives in the consumer's
 * Model: `Selected` asks for the tab the user activated, by a press or, with
 * `activateOnFocus`, by moving focus to it. Draw `tabs.tab({ element, value })` for each entry
 * of `tabs`, and `tabs.panel({ element, value })`, which is `undefined` while its tab isn't
 * active unless `keepMounted` (the panel's, else the tabs') keeps it drawn and `hidden`. Arrow
 * keys, Home and End move focus between the tabs; without `activateOnFocus`, Return or Space
 * activates the focused one.
 */
export const makeTabs = <V extends string>(options: { readonly value: Schema.Codec<V, string> }) => {
  const Events = eventsSchema(options.value)
  const Message = UiSchema.TaggedEnum({
    PressedTab: { value: options.value },
    FocusedTab: { value: options.value }
  })
  return Rune.component({
    name: "Tabs",
    props: propsSchema(options.value),
    model: Schema.Struct({ direction: TabsActivationDirection }),
    message: Message,
    events: Events
  }).make({
    init: () => ({ direction: "none" as const }),
    update: ($, m) => {
      if (m._tag === "FocusedTab" && $.props.activateOnFocus !== true) return $.model
      const activationDirection = requested($.props, m.value)
      return activationDirection === undefined
        ? $.model
        : $.set({ direction: activationDirection }).emit(Events.Selected({ value: m.value, activationDirection }))
    },
    parts: (p, model) => {
      const orientation = p.props.orientation ?? "horizontal"
      const tabId = (v: V) => idOf(p)("tab", v)
      const panelId = (v: V) => idOf(p)("panel", v)
      const known = (part: string, value: V) => {
        const tab = p.props.tabs.find((t) => t.value === value)
        if (tab === undefined) throw new Error(`Tabs: a ${part} for "${value}", which is not in tabs`)
        return tab
      }
      const panelPart = p.part(layout, (b, value: V, hidden: boolean) =>
        b.style({ id: panelId(value), role: "tabpanel", labelledBy: tabId(value), hidden, ...Motion.alone, ...Motion.answers }))
      return {
        value: p.props.value,
        orientation,
        activationDirection: model.direction,
        root: p.part(layout, (b) => b),
        // Rune presses a tab that roving focus reaches unless told not to: `FocusedTab` decides.
        list: p.part(layout, (b) => b.style({ role: "tablist", focusGroup: true, focusFollows: false, orientation })),
        tab: keyed(p.part(layout, (b, value: V) => {
          const off = known("tab", value).disabled === true
          const el = b.style({
            id: tabId(value),
            role: "tab",
            selected: p.props.value === value,
            disabled: off,
            controls: panelId(value),
            focusable: true
          })
          return off ? el : el.on("press", Message.PressedTab({ value })).on("focus", Message.FocusedTab({ value }))
        })),
        /**
         * The mark of the active tab. Draw it first in that tab alone, behind its label
         * (`tabs.value === value && tabs.indicator(h.view.style({ fill: "press" }))`): it slides
         * there from the tab that was active.
         */
        indicator: p.part(layout, (b) => b.style({ pin: { left: 0, top: 0, right: 0, bottom: 0 }, ...Motion.slides(idOf(p)("indicator")) })),
        panel: <B extends View.PartTarget<"view" | "row" | "col" | "scroll">>(
          o: { readonly element: B; readonly value: V; readonly keepMounted?: boolean | undefined }
        ): ReturnType<B["attr"]> | undefined => {
          known("panel", o.value)
          const active = p.props.value === o.value
          return active || (o.keepMounted ?? p.props.keepMounted) === true
            ? panelPart(o.element as any, o.value, !active) as ReturnType<B["attr"]>
            : undefined
        }
      }
    }
  })
}

/** Tabs over string values. */
export const Tabs = makeTabs({ value: Schema.String })
