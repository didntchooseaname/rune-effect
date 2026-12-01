import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { clamp, idOf, layout, percent, snap, text } from "./internal/parts.ts"

export const SliderProps = Schema.Struct({
  value: Schema.Number,
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  step: Schema.optional(Schema.Number),
  largeStep: Schema.optional(Schema.Number),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  id: Schema.optional(Schema.String)
})
export type SliderProps = typeof SliderProps.Type

export const SliderEvents = UiSchema.TaggedEnum({
  Committed: { value: Schema.Number },
  Moved: { value: Schema.Number }
})
export type SliderEvents = typeof SliderEvents.Type

const SliderMessage = UiSchema.TaggedEnum({
  SteppedThumb: { delta: Schema.Number },
  RequestedThumbValue: { value: Schema.Number },
  DraggedControl: { phase: Schema.String, x: Schema.Number, y: Schema.Number, width: Schema.Number, height: Schema.Number }
})

const resolve = (props: SliderProps) => {
  const min = props.min ?? 0
  const max = props.max ?? 100
  const step = props.step !== undefined && props.step > 0 ? props.step : 1
  return { min, max, step, value: clamp(props.value, min, max), vertical: props.orientation === "vertical" }
}

/**
 * A slider whose value lives in the consumer's Model. Arrow keys step it, assistive technology
 * sets it, and dragging on the control moves it. `Moved` reports each value the user moves
 * to; `Committed` reports the value once a drag ends and after each key. Name the slider by a
 * `label` on the thumb.
 */
export const Slider = Rune.component({
  name: "Slider",
  props: SliderProps,
  model: Schema.Struct({ dragging: Schema.Boolean }),
  message: SliderMessage,
  events: SliderEvents
}).make({
  init: () => ({ dragging: false }),
  update: {
    SteppedThumb: ($, m) => {
      if ($.props.disabled === true) return $.model
      const r = resolve($.props)
      const by = Math.abs(m.delta) > 1 ? ($.props.largeStep ?? r.step * 10) * Math.sign(m.delta) : r.step * m.delta
      const value = snap(r.value + by, r.min, r.max, r.step)
      return value === r.value ? $.model : $.emit(SliderEvents.Moved({ value })).emit(SliderEvents.Committed({ value }))
    },
    RequestedThumbValue: ($, m) => {
      if ($.props.disabled === true) return $.model
      const r = resolve($.props)
      const value = snap(m.value, r.min, r.max, r.step)
      return $.emit(SliderEvents.Moved({ value })).emit(SliderEvents.Committed({ value }))
    },
    DraggedControl: ($, m) => {
      if ($.props.disabled === true) return $.model
      const r = resolve($.props)
      const t = r.vertical ? 1 - m.y / Math.max(1, m.height) : m.x / Math.max(1, m.width)
      const value = snap(r.min + clamp(t, 0, 1) * (r.max - r.min), r.min, r.max, r.step)
      const dragging = $.set({ dragging: m.phase !== "up" })
      const moved = value === r.value ? dragging : dragging.emit(SliderEvents.Moved({ value }))
      return m.phase === "up" ? moved.emit(SliderEvents.Committed({ value })) : moved
    }
  },
  parts: (p, model) => {
    const r = resolve(p.props)
    const disabled = p.props.disabled === true
    const orientation = r.vertical ? "vertical" : "horizontal"
    const pct = percent(r.value, r.min, r.max)
    return {
      values: [r.value],
      dragging: model.dragging && !disabled,
      disabled,
      orientation,
      percentage: pct,
      root: p.part(layout, (b) => b.style({ role: "group", disabled })),
      value: p.part(text, (b) => b),
      control: p.part(layout, (b) =>
        b.style({ id: idOf(p)("control") }).on(
          "drag",
          (d) => SliderMessage.DraggedControl({ phase: d.phase, x: d.x, y: d.y, width: d.width, height: d.height })
        )),
      track: p.part(layout, (b) => b.style({ id: idOf(p)("track") })),
      indicator: p.part(layout, (b) => b.style(r.vertical ? { h: `${pct}%` } : { w: `${pct}%` })),
      thumb: p.part(layout, (b) =>
        b.style({
          id: idOf(p)("thumb"),
          role: "slider",
          range: [r.value, r.min, r.max],
          step: r.step,
          orientation,
          disabled,
          focusable: !disabled
        })
          .on("step", (s) => SliderMessage.SteppedThumb({ delta: s.delta }))
          .on("setvalue", (s) => SliderMessage.RequestedThumbValue({ value: s.value })))
    }
  }
})
