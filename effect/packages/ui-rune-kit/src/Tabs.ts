import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { idOf, layout } from "./internal/parts.ts"

export const TabsProps = Schema.Struct({
  value: Schema.String,
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  id: Schema.optional(Schema.String)
})
export type TabsProps = typeof TabsProps.Type

export const TabsEvents = UiSchema.TaggedEnum({ ValueChanged: { value: Schema.String } })
export type TabsEvents = typeof TabsEvents.Type

const TabsMessage = UiSchema.TaggedEnum({ Selected: { value: Schema.String } })

/**
 * Tabs whose selected value lives in the consumer's Model. `tabs.tab(builder, value)` and
 * `tabs.panel(builder, value)`; render only the selected panel. Arrow keys move between tabs.
 */
export const Tabs = Rune.component({
  name: "Tabs",
  props: TabsProps,
  model: Schema.Struct({}),
  message: TabsMessage,
  events: TabsEvents
}).make({
  init: () => ({}),
  update: {
    Selected: ($, m) => (m.value === $.props.value ? $.model : $.emit(TabsEvents.ValueChanged({ value: m.value })))
  },
  parts: (p) => {
    const tabId = (v: string) => idOf(p)("tab", v)
    const panelId = (v: string) => idOf(p)("panel", v)
    const orientation = p.props.orientation ?? "horizontal"
    return {
      value: p.props.value,
      root: p.part(layout, (b) => b),
      list: p.part(layout, (b) => b.style({ role: "tablist", focusGroup: true, orientation })),
      tab: p.part(layout, (b, value: string) =>
        b.style({ id: tabId(value), role: "tab", selected: p.props.value === value, controls: panelId(value), focusable: true })
          .on("press", TabsMessage.Selected({ value }))),
      panel: p.part(layout, (b, value: string) =>
        b.style({ id: panelId(value), role: "tabpanel", labelledBy: tabId(value), enter: "fade" }))
    }
  }
})
