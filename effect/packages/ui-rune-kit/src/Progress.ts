import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import { clamp, idOf, layout, percent, text } from "./internal/parts.ts"

export const ProgressProps = Schema.Struct({
  value: Schema.NullOr(Schema.Number),
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  valueText: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String)
})
export type ProgressProps = typeof ProgressProps.Type
export type ProgressStatus = "indeterminate" | "progressing" | "complete"

export const resolveRange = (props: {
  readonly value: number | null
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly valueText?: string | undefined
}) => {
  const min = props.min ?? 0
  const max = props.max ?? 100
  const value = props.value !== null && Number.isFinite(props.value) ? clamp(props.value, min, max) : null
  const percentage = value === null ? null : percent(value, min, max)
  const valueText = props.valueText ?? (percentage === null ? undefined : `${Math.round(percentage)}%`)
  const status: ProgressStatus = value === null ? "indeterminate" : value >= max ? "complete" : "progressing"
  return { min, max, value, percentage, valueText, status }
}

/** A progress bar whose value lives in the consumer's Model. `null` is indeterminate. */
export const Progress = Rune.component({
  name: "Progress",
  props: ProgressProps,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => {
    const r = resolveRange(p.props)
    const labelId = idOf(p)("label")
    return {
      status: r.status,
      percentage: r.percentage,
      valueText: r.valueText,
      root: p.part(layout, (b) =>
        b.style({ role: "progressbar", labelledBy: labelId, ...(r.value === null ? {} : { range: [r.value, r.min, r.max] as const }) })),
      label: p.part(text, (b) => b.style({ id: labelId })),
      value: p.part(text, (b) => b),
      track: p.part(layout, (b) => b),
      indicator: p.part(layout, (b) => (r.percentage === null ? b : b.style({ w: `${r.percentage}%`, h: "full", layout: true })))
    }
  }
})
