import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import { idOf, layout, text } from "./internal/parts.ts"
import { resolveRange } from "./Progress.ts"

export const MeterProps = Schema.Struct({
  value: Schema.Number,
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  valueText: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String)
})
export type MeterProps = typeof MeterProps.Type

/** A measurement within a known range, such as disk usage. */
export const Meter = Rune.component({
  name: "Meter",
  props: MeterProps,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => {
    const r = resolveRange(p.props)
    const labelId = idOf(p)("label")
    return {
      percentage: r.percentage ?? 0,
      valueText: r.valueText ?? "",
      root: p.part(layout, (b) =>
        b.style({ role: "meter", labelledBy: labelId, ...(r.value === null ? {} : { range: [r.value, r.min, r.max] as const }) })),
      label: p.part(text, (b) => b.style({ id: labelId })),
      value: p.part(text, (b) => b),
      track: p.part(layout, (b) => b),
      indicator: p.part(layout, (b) => b.style({ w: `${r.percentage ?? 0}%`, h: "full", layout: true }))
    }
  }
})
