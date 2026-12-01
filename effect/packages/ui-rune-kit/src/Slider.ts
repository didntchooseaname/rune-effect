import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { clamp, idOf, layout, percent, snap } from "./internal/parts.ts"

export const SliderProps = Schema.Struct({
  value: Schema.Number,
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  step: Schema.optional(Schema.Number),
  largeStep: Schema.optional(Schema.Number),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  label: Schema.optional(Schema.String),
  id: Schema.optional(Schema.String)
})
export type SliderProps = typeof SliderProps.Type

export const SliderEvents = UiSchema.TaggedEnum({
  ValueChanged: { value: Schema.Number },
  ValueCommitted: { value: Schema.Number }
})
export type SliderEvents = typeof SliderEvents.Type

const SliderMessage = UiSchema.TaggedEnum({
  Stepped: { delta: Schema.Number },
  SetValue: { value: Schema.Number },
  Dragged: { phase: Schema.String, x: Schema.Number, y: Schema.Number, width: Schema.Number, height: Schema.Number }
})

const resolve = (props: SliderProps) => {
  const min = props.min ?? 0
  const max = props.max ?? 100
  const step = props.step !== undefined && props.step > 0 ? props.step : 1
  return { min, max, step, value: clamp(props.value, min, max), vertical: props.orientation === "vertical" }
}

/**
 * A slider whose value lives in the consumer's Model. Arrow keys step it, assistive technology
 * sets it, and dragging on the track moves it. Emits `ValueChanged` while it moves and
 * `ValueCommitted` when a drag ends.
 */
export const Slider = Rune.component({
  name: "Slider",
  props: SliderProps,
  model: Schema.Struct({}),
  message: SliderMessage,
  events: SliderEvents
}).make({
  init: () => ({}),
  update: {
    Stepped: ($, m) => {
      if ($.props.disabled === true) return $.model
      const r = resolve($.props)
      const by = Math.abs(m.delta) > 1 ? ($.props.largeStep ?? r.step * 10) * Math.sign(m.delta) : r.step * m.delta
      const value = snap(r.value + by, r.min, r.max, r.step)
      return value === r.value ? $.model : $.emit(SliderEvents.ValueChanged({ value }))
    },
    SetValue: ($, m) => {
      if ($.props.disabled === true) return $.model
      const r = resolve($.props)
      return $.emit(SliderEvents.ValueChanged({ value: snap(m.value, r.min, r.max, r.step) }))
    },
    Dragged: ($, m) => {
      if ($.props.disabled === true) return $.model
      const r = resolve($.props)
      const t = r.vertical ? 1 - m.y / Math.max(1, m.height) : m.x / Math.max(1, m.width)
      const value = snap(r.min + clamp(t, 0, 1) * (r.max - r.min), r.min, r.max, r.step)
      if (m.phase === "up") return $.emit(SliderEvents.ValueCommitted({ value }))
      return value === r.value ? $.model : $.emit(SliderEvents.ValueChanged({ value }))
    }
  },
  parts: (p) => {
    const r = resolve(p.props)
    const disabled = p.props.disabled === true
    const pct = percent(r.value, r.min, r.max)
    return {
      value: r.value,
      percentage: pct,
      disabled,
      root: p.part(layout, (b) => b.style({ disabled })),
      track: p.part(layout, (b) =>
        b.style({ id: idOf(p)("track") }).on("drag", (d) => SliderMessage.Dragged({ phase: d.phase, x: d.x, y: d.y, width: d.width, height: d.height }))),
      indicator: p.part(layout, (b) => b.style(r.vertical ? { h: `${pct}%` } : { w: `${pct}%` })),
      thumb: p.part(layout, (b) =>
        b.style({
          id: idOf(p)("thumb"),
          role: "slider",
          range: [r.value, r.min, r.max],
          step: r.step,
          orientation: r.vertical ? "vertical" : "horizontal",
          disabled,
          focusable: !disabled,
          ...(p.props.label === undefined ? {} : { label: p.props.label })
        })
          .on("step", (s) => SliderMessage.Stepped({ delta: s.delta }))
          .on("setvalue", (s) => SliderMessage.SetValue({ value: s.value })))
    }
  }
})
