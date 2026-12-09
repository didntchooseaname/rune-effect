import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import {
  allowedIn,
  allowsEdit,
  allowsText,
  formatNumber,
  highest,
  lowest,
  parseNumber,
  rounded,
  typingOf,
  validated
} from "./internal/number.ts"
import { constraintStyle, formField, layout, type LayoutTag, ownId, reading, targets } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"

/**
 * How a `NumberField` writes its number: the options of `Intl.NumberFormat`, such as
 * `{ style: "currency", currency: "EUR" }`. The input shows the value in this format and reads
 * what is typed by it.
 */
export const NumberFieldFormat = Schema.Struct({
  localeMatcher: Schema.optional(Schema.Literals(["lookup", "best fit"])),
  numberingSystem: Schema.optional(Schema.String),
  style: Schema.optional(Schema.Literals(["decimal", "percent", "currency", "unit"])),
  currency: Schema.optional(Schema.String),
  currencyDisplay: Schema.optional(Schema.Literals(["code", "symbol", "narrowSymbol", "name"])),
  currencySign: Schema.optional(Schema.Literals(["standard", "accounting"])),
  unit: Schema.optional(Schema.String),
  unitDisplay: Schema.optional(Schema.Literals(["short", "long", "narrow"])),
  notation: Schema.optional(Schema.Literals(["standard", "scientific", "engineering", "compact"])),
  compactDisplay: Schema.optional(Schema.Literals(["short", "long"])),
  signDisplay: Schema.optional(Schema.Literals(["auto", "never", "always", "exceptZero", "negative"])),
  useGrouping: Schema.optional(Schema.Union([Schema.Boolean, Schema.Literals(["always", "auto", "min2", "true", "false"])])),
  minimumIntegerDigits: Schema.optional(Schema.Number),
  minimumFractionDigits: Schema.optional(Schema.Number),
  maximumFractionDigits: Schema.optional(Schema.Number),
  minimumSignificantDigits: Schema.optional(Schema.Number),
  maximumSignificantDigits: Schema.optional(Schema.Number),
  roundingPriority: Schema.optional(Schema.Literals(["auto", "morePrecision", "lessPrecision"])),
  roundingIncrement: Schema.optional(Schema.Number),
  roundingMode: Schema.optional(
    Schema.Literals(["ceil", "floor", "expand", "trunc", "halfCeil", "halfFloor", "halfExpand", "halfTrunc", "halfEven"])
  ),
  trailingZeroDisplay: Schema.optional(Schema.Literals(["auto", "stripIfInteger"]))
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
  locale: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  customValidity: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String)
})
export type NumberFieldProps = typeof NumberFieldProps.Type

export const NumberFieldChangeReason = Schema.Literals([
  "input-change",
  "input-clear",
  "input-paste",
  "input-blur",
  "keyboard",
  "increment-press",
  "decrement-press",
  "wheel",
  "scrub",
  "none"
])
export type NumberFieldChangeReason = typeof NumberFieldChangeReason.Type

export const NumberFieldCommitReason = Schema.Literals([
  "input-blur",
  "input-clear",
  "keyboard",
  "increment-press",
  "decrement-press",
  "wheel",
  "scrub"
])
export type NumberFieldCommitReason = typeof NumberFieldCommitReason.Type

const Direction = Schema.Literals([-1, 1])

export const NumberFieldEvents = UiSchema.TaggedEnum({
  Committed: { value: Schema.NullOr(Schema.Number), reason: NumberFieldCommitReason },
  Updated: { value: Schema.NullOr(Schema.Number), reason: NumberFieldChangeReason, direction: Schema.optional(Direction) }
})
export type NumberFieldEvents = typeof NumberFieldEvents.Type

const NumberFieldMessage = UiSchema.TaggedEnum({
  Typed: { text: Schema.String },
  Left: {},
  Keyed: { key: Schema.String, shift: Schema.Boolean, alt: Schema.Boolean },
  Stepped: { delta: Schema.Number },
  Pressed: { direction: Direction },
  Scrubbed: { phase: Schema.String, distance: Schema.Number, sensitivity: Schema.Number }
})

const NumberFieldModel = Schema.Struct({
  text: Schema.NullOr(Schema.String),
  pending: Schema.Boolean,
  scrubFrom: Schema.NullOr(Schema.Number)
})
type NumberFieldModel = typeof NumberFieldModel.Type

const settingsOf = (props: NumberFieldProps) => ({
  value: props.value,
  min: props.min,
  max: props.max,
  format: props.format,
  locale: props.locale,
  snapOnStep: props.snapOnStep === true,
  step: props.step === undefined || props.step === "any" ? 1 : props.step,
  smallStep: props.smallStep ?? 0.1,
  largeStep: props.largeStep ?? 10,
  allowOutOfRange: props.allowOutOfRange === true,
  disabled: props.disabled === true,
  readOnly: props.readOnly === true,
  locked: props.disabled === true || props.readOnly === true
})
type Settings = ReturnType<typeof settingsOf>

interface Modifiers {
  readonly shift: boolean
  readonly alt: boolean
}

interface Change {
  readonly model: NumberFieldModel
  readonly events: ReadonlyArray<NumberFieldEvents>
  readonly value: number | null
  readonly fired: boolean
}

const parse = (s: Settings, text: string) => parseNumber(text, s.locale, s.format)
const typingFor = (s: Settings) => typingOf(s.locale, s.format, lowest(s) < 0 || s.allowOutOfRange)
const textOf = (s: Settings, model: NumberFieldModel) => model.text ?? formatNumber(s.value, s.locale, s.format)
const atBound = (s: Settings, direction: -1 | 1) =>
  s.value !== null && (direction === 1 ? s.value >= highest(s) : s.value <= lowest(s))
const reasonOf = (direction: -1 | 1) => (direction === 1 ? "increment-press" : "decrement-press")
const enteredBy = (reason: NumberFieldChangeReason) => reason.startsWith("input-") || reason === "none"
const amountOf = (s: Settings, { alt, shift }: Modifiers) => (alt ? s.smallStep : shift ? s.largeStep : s.step)

const settled = (
  s: Settings,
  asked: number | null,
  entered: boolean,
  options: { readonly step?: number | undefined; readonly small?: boolean | undefined } = {}
) => asked === null ? null : validated(asked, s, { step: options.step, small: options.small === true, clamp: !s.allowOutOfRange || !entered })

const setValue = (
  model: NumberFieldModel,
  s: Settings,
  asked: number | null,
  reason: NumberFieldChangeReason,
  options: { readonly step?: number; readonly small?: boolean; readonly typed?: boolean } = {}
): Change => {
  const entered = enteredBy(reason)
  const value = settled(s, asked, entered, options)
  const fired = value !== s.value || (entered && (asked !== s.value || options.typed === true))
  const direction = options.step === undefined ? undefined : options.step < 0 ? -1 as const : 1 as const
  return {
    model: { ...model, pending: model.pending || fired },
    events: fired ? [NumberFieldEvents.Updated(direction === undefined ? { value, reason } : { value, reason, direction })] : [],
    value,
    fired
  }
}

const stepBy = (
  model: NumberFieldModel,
  s: Settings,
  amount: number,
  modifiers: Modifiers,
  reason: NumberFieldChangeReason,
  from: number | null = s.value
): Change => {
  if (from === null) return setValue(model, s, 0, reason)
  const size = amountOf(s, modifiers)
  return setValue(model, s, from + amount * size, reason, { step: size * Math.sign(amount), small: modifiers.alt })
}

const shown = (model: NumberFieldModel, s: Settings) => (model.text === null ? null : parse(s, model.text)) ?? s.value

const press = (
  model: NumberFieldModel,
  s: Settings,
  direction: number,
  modifiers: Modifiers,
  reason: NumberFieldChangeReason,
  from = shown(model, s)
) => stepBy({ ...model, text: null }, s, direction, modifiers, reason, from)

const plain = { shift: false, alt: false }

/**
 * A number input whose value lives in the consumer's Model. The input shows the value in the
 * `locale` and the `format`, and reads what is typed by them: the locale's digits and
 * separators, the currency, the percent sign and the unit. Only what the format can show may
 * be typed, and a second sign or decimal separator is refused. Typing emits `Updated`; leaving
 * the input, Enter, the arrow keys, the step buttons and the scrub area emit `Committed` too.
 * The value is checked as a number input checks it: `required`, `min` and `max`, `step` (1
 * unless set, `"any"` for every fraction) and text that isn't a number. A `Form` with `validate` refuses to
 * submit while one fails and focuses the input.
 */
export const NumberField = Rune.component({
  name: "NumberField",
  props: NumberFieldProps,
  model: NumberFieldModel,
  message: NumberFieldMessage,
  events: NumberFieldEvents
}).make({
  init: () => ({ text: null, pending: false, scrubFrom: null }),
  update: (($, message) => {
    const s = settingsOf($.props)
    if (s.locked) return $.model
    const apply = (change: Change) => change.events.reduce((next, event) => next.emit(event), $.set(change.model))
    const commit = (change: Change, reason: NumberFieldCommitReason) =>
      apply({ ...change, model: { ...change.model, pending: false } }).emit(
        NumberFieldEvents.Committed({ value: change.value, reason })
      )
    const settle = (change: Change, reason: NumberFieldCommitReason) => (change.fired ? commit(change, reason) : $.set(change.model))
    return NumberFieldMessage.match(message, {
      Typed: ({ text: value }) => {
        if (value.trim() === "") {
          return apply(setValue({ ...$.model, text: value }, s, null, "input-clear", { typed: true }))
        }
        const typing = typingFor(s)
        const before = textOf(s, $.model)
        // Text that arrives several characters at once is a paste.
        const pasted = Array.from(value).length - Array.from(before).length > 1
        let text = value
        // A character the format can't show is refused. A paste keeps what can be typed of it,
        // when that reads as a number.
        if (!allowsText(text, typing)) {
          if (!pasted) return $.model
          text = allowedIn(text, typing)
          if (parse(s, text) === null) return $.model
        }
        if (!allowsEdit(before, text, typing)) return $.model
        const typed = { ...$.model, text }
        const parsed = parse(s, text)
        return parsed === null
          ? $.set(typed)
          : apply(setValue(typed, s, parsed, pasted ? "input-paste" : "input-change", { typed: true }))
      },
      Left: () => {
        const typed = $.model.text !== null
        const text = textOf(s, $.model)
        const synced = typed ? { ...$.model, text: null } : $.model
        const empty = text.trim() === ""
        const read = empty ? null : typed ? parse(s, text) : s.value
        if (read === null && !empty) return $.set(synced)
        const reason = empty ? "input-clear" : "input-blur"
        const value = read === null ? null : rounded(read, s.format)
        const change: Change = value === s.value
          ? { model: synced, events: [], value, fired: false }
          : setValue(synced, s, value, reason)
        // The parent was asked for the typed value as it was typed. One that didn't store it
        // is asked once more, with no commit of a value it may decline again.
        const declined = typed && change.fired && s.value !== settled(s, read, true)
        if (declined) return apply({ ...change, model: { ...change.model, pending: false } })
        return typed || $.model.pending || change.fired ? commit(change, reason) : $.set(change.model)
      },
      Keyed: ({ alt, key, shift }) => {
        switch (key) {
          case "ArrowUp":
          case "ArrowDown":
            return settle(press($.model, s, key === "ArrowUp" ? 1 : -1, { shift, alt }, "keyboard"), "keyboard")
          case "PageUp":
          case "PageDown":
            return settle(press($.model, s, key === "PageUp" ? 1 : -1, { shift: true, alt: false }, "keyboard"), "keyboard")
          case "Home":
          case "End": {
            const bound = key === "Home" ? s.min : s.max
            return bound === undefined ? $.model : settle(setValue({ ...$.model, text: null }, s, bound, "keyboard"), "keyboard")
          }
          default:
            return $.model
        }
      },
      Stepped: ({ delta }) =>
        delta === 0 ? $.model : settle(press($.model, s, Math.sign(delta), { shift: Math.abs(delta) > 1, alt: false }, "keyboard"), "keyboard"),
      Pressed: ({ direction }) => {
        if (atBound(s, direction)) return $.model
        const from = shown($.model, s)
        const change = press($.model, s, direction, plain, reasonOf(direction), from)
        return change.value === from ? apply(change) : commit(change, reasonOf(direction))
      },
      Scrubbed: ({ distance, phase, sensitivity }) => {
        if (phase === "down") return $.set({ ...$.model, text: null, scrubFrom: s.value ?? 0 })
        const from = $.model.scrubFrom
        if (from === null) return $.model
        const change = stepBy({ ...$.model, scrubFrom: phase === "up" ? null : from }, s, Math.trunc(distance / sensitivity), plain, "scrub", from)
        return phase === "up" ? commit(change, "scrub") : apply(change)
      }
    })
  }),
  parts: (p, model) => {
    const s = settingsOf(p.props)
    const value = s.value
    const inputValue = textOf(s, model)
    const interactive = !s.locked
    const required = p.props.required === true
    const badInput = model.text !== null && model.text.trim() !== "" && parse(s, model.text) === null
    const validity = Validity.number(value, {
      required,
      min: s.min,
      max: s.max,
      step: p.props.step ?? 1,
      customValidity: p.props.customValidity,
      format: (n) => formatNumber(n, s.locale, s.format)
    }, badInput)
    let inputId = p.id("input")
    const button = (direction: -1 | 1) => {
      const part = p.part(layout, (b, off: boolean) => {
        const el = b.style({ role: "button", disabled: off, focusable: false, controls: inputId, label: direction > 0 ? "Increase" : "Decrease" })
        return off ? el : el.on("press", NumberFieldMessage.Pressed({ direction }))
      })
      return <B extends View.PartTarget<LayoutTag>>(options: { readonly element: B; readonly disabled?: boolean | undefined }) =>
        part(options.element, options.disabled === true || !interactive || atBound(s, direction))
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
      disabled: s.disabled,
      readOnly: s.readOnly,
      required,
      validity,
      scrubbing: model.scrubFrom !== null,
      root: p.part(layout, (b) => b.style({ disabled: s.disabled })),
      group: p.part(layout, (b) => b.style({ role: "group", disabled: s.disabled })),
      input: reading(
        p.part(["input"], (b, id: string) => {
          const el = b.style({
            id,
            role: "spinbutton",
            disabled: s.disabled,
            ...(s.readOnly ? { readOnly: true } : {}),
            ...formField(p.props.name, p.props.form, value === null ? "" : String(value)),
            ...constraintStyle(validity, required, !s.locked),
            ...(value !== null && s.min !== undefined && s.max !== undefined ? { range: [value, s.min, s.max] as const, step: s.step } : {})
          }).value(inputValue)
          return interactive
            ? el.on("input", (e) => NumberFieldMessage.Typed({ text: e.value }))
              .on("blur", NumberFieldMessage.Left())
              .on("submit", NumberFieldMessage.Left())
              .on("step", (step) => NumberFieldMessage.Stepped({ delta: step.delta }))
              .on("keydown", (k) =>
                ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(k.key) ||
                  (!k.alt && ((k.key === "Home" && s.min !== undefined) || (k.key === "End" && s.max !== undefined)))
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
