import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { clamp, formField, layout, type LayoutTag, ownId, reading, targets } from "./internal/parts.ts"

/** The formatting options the embedded engine can honor without `Intl`. */
export const NumberFieldFormat = Schema.Struct({
  minimumFractionDigits: Schema.optional(Schema.Number),
  maximumFractionDigits: Schema.optional(Schema.Number)
})
export type NumberFieldFormat = typeof NumberFieldFormat.Type

export const NumberFieldProps = Schema.Struct({
  value: Schema.NullOr(Schema.Number),
  min: Schema.optional(Schema.Number),
  max: Schema.optional(Schema.Number),
  step: Schema.optional(Schema.Union([Schema.Number, Schema.Literal("any")])),
  smallStep: Schema.optional(Schema.Number),
  largeStep: Schema.optional(Schema.Number),
  snapOnStep: Schema.optional(Schema.Boolean),
  allowOutOfRange: Schema.optional(Schema.Boolean),
  format: Schema.optional(NumberFieldFormat),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String)
})
export type NumberFieldProps = typeof NumberFieldProps.Type

export const NumberFieldChangeReason = Schema.Literals([
  "input-change",
  "input-clear",
  "input-blur",
  "keyboard",
  "increment-press",
  "decrement-press",
  "scrub",
  "none"
])
export type NumberFieldChangeReason = typeof NumberFieldChangeReason.Type

export const NumberFieldCommitReason = Schema.Literals(["input-blur", "input-clear", "keyboard", "increment-press", "decrement-press", "scrub"])
export type NumberFieldCommitReason = typeof NumberFieldCommitReason.Type

export const NumberFieldEvents = UiSchema.TaggedEnum({
  Committed: { value: Schema.NullOr(Schema.Number), reason: NumberFieldCommitReason },
  Updated: { value: Schema.NullOr(Schema.Number), reason: NumberFieldChangeReason, direction: Schema.optional(Schema.Literals([-1, 1])) }
})
export type NumberFieldEvents = typeof NumberFieldEvents.Type

const NumberFieldMessage = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Left: {},
  Keyed: { key: Schema.String, shift: Schema.Boolean, alt: Schema.Boolean },
  Stepped: { delta: Schema.Number },
  Pressed: { direction: Schema.Literals([-1, 1]) },
  Scrubbed: { phase: Schema.String, distance: Schema.Number, sensitivity: Schema.Number }
})

const NumberFieldModel = Schema.Struct({ draft: Schema.NullOr(Schema.String), scrubFrom: Schema.NullOr(Schema.Number) })

const decimals = (n: number) => {
  const s = String(n)
  const e = s.indexOf("e-")
  if (e >= 0) return Number(s.slice(e + 2))
  const dot = s.indexOf(".")
  return dot < 0 ? 0 : s.length - dot - 1
}

const resolve = (props: NumberFieldProps) => {
  const step = typeof props.step === "number" && props.step > 0 ? props.step : 1
  const min = props.min ?? -Infinity
  const max = props.max ?? Infinity
  return { step, min, max, disabled: props.disabled === true, readOnly: props.readOnly === true }
}

/** `value` as the input shows it: the format's fraction digits, or as JavaScript prints it. */
export const formatNumber = (value: number | null, format: NumberFieldFormat | undefined): string => {
  if (value === null) return ""
  const most = format?.maximumFractionDigits
  const least = format?.minimumFractionDigits ?? 0
  let s = most === undefined ? String(value) : String(Number(value.toFixed(most)))
  if (decimals(Number(s)) < least) s = Number(s).toFixed(least)
  return s
}

/** What the user typed, as a number, `null` for empty text, `undefined` for anything else. */
export const parseNumber = (text: string): number | null | undefined => {
  const t = text.trim().replace(",", ".")
  if (t === "") return null
  if (t === "-" || t === "." || t === "-.") return undefined
  const n = Number(t)
  return Number.isFinite(n) ? n : undefined
}

const stepped = (props: NumberFieldProps, from: number | null, by: number) => {
  const r = resolve(props)
  const base = from ?? (by > 0 ? (Number.isFinite(r.min) ? r.min - by : 0) : Number.isFinite(r.max) ? r.max - by : 0)
  let next = base + by
  if (props.snapOnStep === true) next = Math.round(next / Math.abs(by)) * Math.abs(by)
  const digits = Math.max(decimals(base), decimals(by))
  next = Number(next.toFixed(Math.min(digits, 12)))
  return clamp(next, r.min, r.max)
}

const committed = (props: NumberFieldProps, value: number | null) => {
  if (value === null || props.allowOutOfRange === true) return value
  const r = resolve(props)
  return clamp(value, r.min, r.max)
}

/**
 * A number input whose value lives in the consumer's Model. Typing emits `Updated`; leaving the
 * input, Enter, the arrow keys, the step buttons and the scrub area emit `Committed` too.
 * Without `Intl`, formatting covers fraction digits only.
 */
export const NumberField = Rune.component({
  name: "NumberField",
  props: NumberFieldProps,
  model: NumberFieldModel,
  message: NumberFieldMessage,
  events: NumberFieldEvents
}).make({
  init: () => ({ draft: null, scrubFrom: null }),
  update: (($, message) => {
    const r = resolve($.props)
    if (r.disabled || r.readOnly) return $.model
    const change = (value: number | null, reason: NumberFieldCommitReason, direction?: -1 | 1) =>
      $.set({ draft: null, scrubFrom: $.model.scrubFrom })
        .emit(NumberFieldEvents.Updated({ value, reason, ...(direction === undefined ? {} : { direction }) }))
        .emit(NumberFieldEvents.Committed({ value, reason }))
    const step = (by: number, reason: NumberFieldCommitReason) => {
      const from = parseNumber($.model.draft ?? "") ?? $.props.value
      return change(stepped($.props, from, by), reason, by > 0 ? 1 : -1)
    }
    return NumberFieldMessage.match(message, {
      Typed: ({ text }) => {
        const value = parseNumber(text)
        const next = $.set({ draft: text, scrubFrom: null })
        return value === undefined ? next : next.emit(NumberFieldEvents.Updated({ value, reason: value === null ? "input-clear" : "input-change" }))
      },
      Left: () => {
        if ($.model.draft === null) return $.model
        const typed = parseNumber($.model.draft)
        const value = committed($.props, typed === undefined ? $.props.value : typed)
        const reason = value === null ? "input-clear" : "input-blur"
        return value === $.props.value
          ? $.set({ draft: null, scrubFrom: null }).emit(NumberFieldEvents.Committed({ value, reason }))
          : change(value, reason)
      },
      Keyed: ({ alt, key, shift }) => {
        const by = shift ? $.props.largeStep ?? r.step * 10 : alt ? $.props.smallStep ?? r.step / 10 : r.step
        switch (key) {
          case "ArrowUp":
            return step(by, "keyboard")
          case "ArrowDown":
            return step(-by, "keyboard")
          case "PageUp":
            return step($.props.largeStep ?? r.step * 10, "keyboard")
          case "PageDown":
            return step(-($.props.largeStep ?? r.step * 10), "keyboard")
          case "Home":
            return Number.isFinite(r.min) ? change(r.min, "keyboard", -1) : $.model
          case "End":
            return Number.isFinite(r.max) ? change(r.max, "keyboard", 1) : $.model
          default:
            return $.model
        }
      },
      Stepped: ({ delta }) => step(delta * r.step, "keyboard"),
      Pressed: ({ direction }) => step(direction * r.step, direction > 0 ? "increment-press" : "decrement-press"),
      Scrubbed: ({ distance, phase, sensitivity }) => {
        if (phase === "down") return $.set({ draft: null, scrubFrom: $.props.value ?? 0 })
        const from = $.model.scrubFrom
        if (from === null) return $.model
        const value = committed($.props, stepped($.props, from, Math.trunc(distance / sensitivity) * r.step))
        if (phase === "up") return $.set({ draft: null, scrubFrom: null }).emit(NumberFieldEvents.Committed({ value, reason: "scrub" }))
        return value === $.props.value
          ? $.model
          : $.emit(NumberFieldEvents.Updated({ value, reason: "scrub", ...(value! > ($.props.value ?? 0) ? { direction: 1 as const } : { direction: -1 as const }) }))
      }
    })
  }),
  parts: (p, model) => {
    const r = resolve(p.props)
    const value = p.props.value
    const inputValue = model.draft ?? formatNumber(value, p.props.format)
    const interactive = !r.disabled && !r.readOnly
    let inputId = p.id("input")
    const button = (direction: -1 | 1) => {
      const part = p.part(layout, (b, off: boolean) => {
        const el = b.style({ role: "button", disabled: off, focusable: false, controls: inputId, label: direction > 0 ? "Increase" : "Decrease" })
        return off ? el : el.on("press", NumberFieldMessage.Pressed({ direction }))
      })
      return <B extends View.PartTarget<LayoutTag>>(options: { readonly element: B; readonly disabled?: boolean | undefined }) => {
        const atEnd = value !== null && (direction > 0 ? value >= r.max : value <= r.min)
        return part(options.element, options.disabled === true || !interactive || atEnd)
      }
    }
    const scrub = p.part(targets, (b, vertical: boolean, sensitivity: number) =>
      interactive
        ? b.style({ cursor: vertical ? "grab" : "move" }).on("drag", (d) =>
          NumberFieldMessage.Scrubbed({ phase: d.phase, distance: vertical ? -d.dy : d.dx, sensitivity }))
        : b)
    const scrubCursor = p.part(layout, (b) => b.style({ layer: true }))
    return {
      value,
      inputValue,
      disabled: r.disabled,
      readOnly: r.readOnly,
      required: p.props.required === true,
      scrubbing: model.scrubFrom !== null,
      root: p.part(layout, (b) => b.style({ disabled: r.disabled })),
      group: p.part(layout, (b) => b.style({ role: "group", disabled: r.disabled })),
      input: reading(
        p.part(["input"], (b, id: string) => {
          const el = b.style({
            id,
            role: "spinbutton",
            disabled: r.disabled,
            ...formField(p.props.name, p.props.form, value === null ? "" : String(value)),
            ...(value !== null && Number.isFinite(r.min) && Number.isFinite(r.max) ? { range: [value, r.min, r.max] as const, step: r.step } : {})
          }).value(inputValue)
          return interactive
            ? el.on("input", (e) => NumberFieldMessage.Typed({ text: e.value }))
              .on("blur", NumberFieldMessage.Left())
              .on("submit", NumberFieldMessage.Left())
              .on("step", (s) => NumberFieldMessage.Stepped({ delta: s.delta }))
              .on("keydown", (k) =>
                ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(k.key) ||
                  (k.key === "Home" && Number.isFinite(r.min)) || (k.key === "End" && Number.isFinite(r.max))
                  ? NumberFieldMessage.Keyed({ key: k.key, shift: k.shift, alt: k.alt })
                  : undefined, { preventDefault: true })
            : el
        }),
        (b) => (inputId = ownId(b) ?? inputId)
      ),
      decrement: button(-1),
      increment: button(1),
      scrubArea: <B extends View.PartTarget<typeof targets[number]>>(options: {
        readonly element: B
        readonly direction?: "horizontal" | "vertical" | undefined
        readonly pixelSensitivity?: number | undefined
      }) => scrub(options.element, options.direction === "vertical", Math.max(1, options.pixelSensitivity ?? 2)),
      scrubAreaCursor: <B extends Parameters<typeof scrubCursor>[0]>(b: B) => (model.scrubFrom !== null ? scrubCursor(b) : undefined)
    }
  }
})
