import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { clamp, idOf, layout, percent, snap, text } from "./internal/parts.ts"

export const SliderValue = Schema.Union([Schema.Number, Schema.Array(Schema.Number)])
export type SliderValue = typeof SliderValue.Type

export const SliderThumbCollisionBehavior = Schema.Literals(["push", "swap", "none"])
export type SliderThumbCollisionBehavior = typeof SliderThumbCollisionBehavior.Type

export const SliderProps = Schema.Struct({
  value: SliderValue,
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  step: Schema.optional(Schema.Number),
  largeStep: Schema.optional(Schema.Number),
  minStepsBetweenValues: Schema.optional(Schema.Number),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  thumbCollisionBehavior: Schema.optional(SliderThumbCollisionBehavior),
  disabled: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type SliderProps = typeof SliderProps.Type

export const SliderEvents = UiSchema.TaggedEnum({
  Committed: { value: SliderValue },
  Moved: { value: SliderValue }
})
export type SliderEvents = typeof SliderEvents.Type

/** Released, or dragging one thumb. */
const SliderDrag = Schema.Union([
  Schema.TaggedStruct("Released", {}),
  Schema.TaggedStruct("Dragging", { thumb: Schema.Number })
])
type SliderDrag = typeof SliderDrag.Type

const SliderModel = Schema.Struct({ drag: SliderDrag, focus: Schema.NullOr(Schema.Number) })

const SliderMessage = UiSchema.TaggedEnum({
  SteppedThumb: { index: Schema.Number, delta: Schema.Number },
  RequestedThumbValue: { index: Schema.Number, value: Schema.Number },
  FocusedThumb: { index: Schema.Number },
  BlurredThumb: {},
  DraggedControl: {
    phase: Schema.Literals(["down", "move", "up"]),
    x: Schema.Number,
    y: Schema.Number,
    width: Schema.Number,
    height: Schema.Number,
    rtl: Schema.Boolean
  }
})

const released: SliderDrag = { _tag: "Released" }

const resolve = (props: SliderProps) => {
  const min = props.min ?? 0
  const max = Math.max(min, props.max ?? 100)
  const step = props.step !== undefined && props.step > 0 ? props.step : 1
  // The last value a step from `min` lands on: a `max` between two steps can't be reached.
  const top = min + Math.floor((max - min) / step) * step
  const single = typeof props.value === "number"
  const raw: ReadonlyArray<number> = typeof props.value === "number" ? [props.value] : props.value
  const values = raw.map((v) => snap(v, min, top, step)).sort((a, b) => a - b)
  const gap = Math.max(0, Math.ceil(props.minStepsBetweenValues ?? 0)) * step
  return {
    min,
    max,
    top,
    step,
    largeStep: props.largeStep !== undefined && props.largeStep > 0 ? props.largeStep : 10,
    gap,
    single,
    values,
    vertical: props.orientation === "vertical",
    collision: props.thumbCollisionBehavior ?? "push",
    disabled: props.disabled === true
  }
}
type Resolved = ReturnType<typeof resolve>

/** The values reported for `values`: one number for a slider given one, an array otherwise. */
const reported = (r: Resolved, values: ReadonlyArray<number>): SliderValue => (r.single ? values[0]! : values)

/** How far thumb `i` can go: as far as its neighbours, `gap` apart, allow. */
const bounds = (r: Resolved, values: ReadonlyArray<number>, i: number) => ({
  lo: i > 0 ? values[i - 1]! + r.gap : r.min,
  hi: i < values.length - 1 ? values[i + 1]! - r.gap : r.top
})

/** Moves thumb `thumb` to `target` as a drag does, pushing, swapping past or stopping at its neighbours. */
const dragTo = (r: Resolved, values: ReadonlyArray<number>, thumb: number, target: number) => {
  const next = [...values]
  const n = values.length
  if (r.collision === "none") {
    const { hi, lo } = bounds(r, values, thumb)
    next[thumb] = clamp(target, lo, hi)
    return { values: next, thumb }
  }
  if (r.collision === "swap") {
    next.splice(thumb, 1)
    const at = next.findIndex((v) => v > target)
    const index = at < 0 ? next.length : at
    next.splice(index, 0, clamp(target, r.min, r.top))
    return { values: next, thumb: index }
  }
  next[thumb] = clamp(target, r.min + thumb * r.gap, r.top - (n - 1 - thumb) * r.gap)
  for (let j = thumb + 1; j < n; j++) next[j] = Math.max(next[j]!, next[j - 1]! + r.gap)
  for (let j = thumb - 1; j >= 0; j--) next[j] = Math.min(next[j]!, next[j + 1]! - r.gap)
  return { values: next, thumb }
}

/** The thumb a press at `target` drags: the nearest, and of thumbs stacked there the one that can move toward it. */
const nearest = (values: ReadonlyArray<number>, target: number) => {
  let best = 0
  for (let i = 1; i < values.length; i++) {
    const d = Math.abs(values[i]! - target)
    const b = Math.abs(values[best]! - target)
    if (d < b || (d === b && target > values[i]!)) best = i
  }
  return best
}

/**
 * A slider with one thumb or several, whose value lives in the consumer's Model: pass a number
 * for one thumb or an array for several, and store what `Moved` reports, which is a number or
 * an array in the same shape. Arrow keys step the focused thumb, Page Up and Down move it by
 * `largeStep`, Home and End send it as far as its neighbours allow, and assistive technology
 * sets it. A press on the control moves the nearest thumb there and drags it; a thumb dragged
 * into another pushes it, passes it with `thumbCollisionBehavior: "swap"`, or stops with
 * `"none"`. `Committed` reports the value once a drag ends and after each key. A horizontal
 * slider that lays out right to left has `min` at its right.
 *
 * Rune has no CSS variables: lay the parts out from `percentages`, `indicatorStart` and
 * `indicatorSize`. The indicator part gets its size along the track; draw a spacer of
 * `indicatorStart` before it for a range. Name each thumb with a `label` on its element.
 */
export const Slider = Rune.component({
  name: "Slider",
  props: SliderProps,
  model: SliderModel,
  message: SliderMessage,
  events: SliderEvents
}).make({
  init: () => ({ drag: released, focus: null }),
  update: ($, m) => {
    const r = resolve($.props)
    if (r.disabled && m._tag !== "BlurredThumb" && m._tag !== "FocusedThumb") return $.evolve({ drag: () => released })
    const moved = (values: ReadonlyArray<number>) => {
      const value = reported(r, values)
      return $.emit(SliderEvents.Moved({ value })).emit(SliderEvents.Committed({ value }))
    }
    switch (m._tag) {
      case "FocusedThumb":
        return $.evolve({ focus: () => m.index })
      case "BlurredThumb":
        return $.evolve({ focus: () => null })
      case "SteppedThumb": {
        const at = r.values[m.index]
        if (at === undefined) return $.model
        const { hi, lo } = bounds(r, r.values, m.index)
        const by = Math.abs(m.delta) === Infinity ? m.delta : Math.abs(m.delta) > 1 ? r.largeStep * Math.sign(m.delta) : r.step * m.delta
        const value = clamp(snap(clamp(at + by, r.min, r.top), r.min, r.top, r.step), lo, hi)
        if (value === at) return $.model
        const values = [...r.values]
        values[m.index] = value
        return moved(values)
      }
      case "RequestedThumbValue": {
        if (r.values[m.index] === undefined) return $.model
        const { hi, lo } = bounds(r, r.values, m.index)
        const values = [...r.values]
        values[m.index] = clamp(snap(m.value, r.min, r.top, r.step), lo, hi)
        return moved(values)
      }
      case "DraggedControl": {
        const along = r.vertical ? 1 - m.y / Math.max(1, m.height) : m.x / Math.max(1, m.width)
        const fraction = clamp(!r.vertical && m.rtl === true ? 1 - along : along, 0, 1)
        const target = snap(r.min + fraction * (r.max - r.min), r.min, r.top, r.step)
        const drag = $.model.drag
        const thumb = drag._tag === "Dragging" && m.phase !== "down" ? drag.thumb : nearest(r.values, target)
        if (r.values[thumb] === undefined) return $.model
        const next = dragTo(r, r.values, thumb, target)
        const changed = next.values.some((v, i) => v !== r.values[i])
        const value = reported(r, next.values)
        const step = $.evolve({
          drag: (): SliderDrag => (m.phase === "up" ? released : { _tag: "Dragging", thumb: next.thumb })
        })
        const emitted = changed ? step.emit(SliderEvents.Moved({ value })) : step
        return m.phase === "up" ? emitted.emit(SliderEvents.Committed({ value })) : emitted
      }
    }
  },
  parts: (p, model) => {
    const r = resolve(p.props)
    const orientation = r.vertical ? "vertical" : "horizontal"
    const percentages = r.values.map((v) => percent(v, r.min, r.max))
    const indicatorStart = r.single ? 0 : percentages[0] ?? 0
    const indicatorSize = (percentages[percentages.length - 1] ?? 0) - indicatorStart
    const thumbId = (index: number) => (r.single ? idOf(p)("thumb") : idOf(p)("thumb", String(index)))
    const thumbPart = p.part(layout, (b, index: number) => {
      const value = r.values[index]
      if (value === undefined) throw new Error(`Slider: a thumb for index ${index}, which has no value`)
      const el = b.style({
        id: thumbId(index),
        role: "slider",
        range: [value, r.min, r.max],
        step: r.step,
        orientation,
        disabled: r.disabled,
        focusable: !r.disabled,
        // A `name` the consumer sets on the thumb submits its value.
        formValue: String(value)
      })
      return r.disabled ? el : el
        .on("step", (s) => SliderMessage.SteppedThumb({ index, delta: s.delta }))
        .on("setvalue", (s) => SliderMessage.RequestedThumbValue({ index, value: s.value }))
        .on("focus", SliderMessage.FocusedThumb({ index }))
        .on("blur", SliderMessage.BlurredThumb())
    })
    return {
      values: r.values,
      dragging: model.drag._tag === "Dragging" && !r.disabled,
      disabled: r.disabled,
      orientation,
      activeThumbIndex: model.focus ?? -1,
      percentages,
      indicatorStart,
      indicatorSize,
      root: p.part(layout, (b) => b.style({ role: "group", disabled: r.disabled })),
      value: p.part(text, (b) => b),
      // Rune runs the drag and reports a move only once it points at another step.
      control: p.part(layout, (b) =>
        b.style({ id: idOf(p)("control"), gesture: { axis: r.vertical ? "y" : "x", steps: Math.max(1, (r.max - r.min) / r.step) } }).on(
          "drag",
          (d) => SliderMessage.DraggedControl({ phase: d.phase, x: d.x, y: d.y, width: d.width, height: d.height, rtl: d.rtl === true })
        )),
      track: p.part(layout, (b) => b.style({ id: idOf(p)("track") })),
      indicator: p.part(layout, (b) => b.style(r.vertical ? { h: `${indicatorSize}%` } : { w: `${indicatorSize}%` })),
      /** One thumb: `{ element, index }`, or the element alone for a slider with one value. */
      thumb: <B extends View.PartTarget<"view" | "row" | "col" | "scroll">>(
        options: B | { readonly element: B; readonly index?: number | undefined }
      ): ReturnType<B["attr"]> => {
        const o = "element" in options ? options : { element: options, index: undefined }
        if (o.index === undefined && !r.single) throw new Error("Slider: a thumb needs an index when value is an array")
        return thumbPart(o.element as any, o.index ?? 0) as ReturnType<B["attr"]>
      }
    }
  }
})
