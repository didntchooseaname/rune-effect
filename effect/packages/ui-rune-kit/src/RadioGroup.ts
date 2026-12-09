import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { directionRead, logicalKey, rightToLeft } from "./internal/direction.ts"
import { constraintStyle, keyed, layout } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"

const itemSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({ value, disabled: Schema.optional(Schema.Boolean), readOnly: Schema.optional(Schema.Boolean) })

export const RadioGroupItem = itemSchema(Schema.String)
export type RadioGroupItem<V extends string = string> = {
  readonly value: V
  readonly disabled?: boolean | undefined
  readonly readOnly?: boolean | undefined
}

const propsSchema = <S extends Schema.Codec<string, string>>(value: S) =>
  Schema.Struct({
    value: Schema.NullOr(value),
    items: Schema.Array(itemSchema(value)),
    disabled: Schema.optional(Schema.Boolean),
    readOnly: Schema.optional(Schema.Boolean),
    required: Schema.optional(Schema.Boolean),
    invalid: Schema.optional(Schema.Boolean),
    customValidity: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    form: Schema.optional(Schema.String)
  })

export const RadioGroupProps = propsSchema(Schema.String)
export type RadioGroupProps = typeof RadioGroupProps.Type

const eventsSchema = <S extends Schema.Codec<string, string>>(value: S) => UiSchema.TaggedEnum({ Picked: { value } })

export const RadioGroupEvents = eventsSchema(Schema.String)
export type RadioGroupEvents = typeof RadioGroupEvents.Type

interface Resolved<V extends string> {
  readonly value: V | null
  readonly items: ReadonlyArray<RadioGroupItem<V>>
  readonly disabled?: boolean | undefined
  readonly readOnly?: boolean | undefined
}

const forward = new Set(["ArrowDown", "ArrowRight"])
const backward = new Set(["ArrowUp", "ArrowLeft"])

/**
 * A radio group whose values are typed by `options.value`. The picked value lives in the
 * consumer's Model: `Picked` asks for the radio the user pressed, or moved to with the arrow
 * keys, which also move focus and wrap at the ends (Left and Right swap under a right-to-left
 * `DirectionProvider`). With a `name`, a `Form` gets the picked value. Draw `radioGroup.radio({ element, value })`
 * for each item and `radioGroup.indicator({ element, value })`, which is `undefined` while its
 * radio is unchecked unless `keepMounted`. `required` and `invalid` set the root's accessibility
 * state. A required group with nothing picked fails its constraints: a `Form` with `validate` refuses to submit
 * and focuses its Tab stop. A group whose radios are all disabled checks nothing.
 */
export const makeRadioGroup = <V extends string>(options: { readonly value: Schema.Codec<V, string> }) => {
  const Events = eventsSchema(options.value)
  const Message = UiSchema.TaggedEnum({ PressedRadio: { value: options.value }, KeyedRadio: { value: options.value, key: Schema.String } })
  type Props = Resolved<V>
  const enabled = (props: Props, item: RadioGroupItem<V>) => props.disabled !== true && item.disabled !== true
  const picks = (props: Props, item: RadioGroupItem<V>) => enabled(props, item) && props.readOnly !== true && item.readOnly !== true
  const known = (props: Props, value: V) => {
    const item = props.items.find((i) => i.value === value)
    if (item === undefined) throw new Error(`RadioGroup: a radio for "${value}", which is not in items`)
    return item
  }
  /** The enabled item an arrow key moves to from `value`, wrapping at the ends. */
  const moved = (props: Props, value: V, key: string): RadioGroupItem<V> | undefined => {
    const step = forward.has(key) ? 1 : backward.has(key) ? -1 : 0
    const from = props.items.findIndex((i) => i.value === value)
    if (step === 0 || from < 0) return undefined
    for (let n = 1; n < props.items.length; n++) {
      const item = props.items[(from + step * n + props.items.length * n) % props.items.length]!
      if (enabled(props, item)) return item
    }
    return undefined
  }
  return Rune.component({
    name: "RadioGroup",
    props: propsSchema(options.value),
    model: Schema.Struct({}),
    message: Message,
    events: Events,
    reads: directionRead
  }).make({
    init: () => ({}),
    update: ($, m) => {
      const from = $.props.items.find((i) => i.value === m.value)
      const item = m._tag === "PressedRadio"
        ? from
        : from?.readOnly === true
        ? undefined
        : moved($.props, m.value, logicalKey(m.key, rightToLeft($.reads.provider)))
      return item === undefined || !picks($.props, item) || item.value === $.props.value
        ? $.model
        : $.emit(Events.Picked({ value: item.value }))
    },
    parts: (p) => {
      const disabled = p.props.disabled === true
      const readOnly = p.props.readOnly === true
      const required = p.props.required === true
      const invalid = p.props.invalid === true
      const validity = Validity.choice(p.props.value !== null, { required, customValidity: p.props.customValidity, kind: "radio" })
      const checks = !disabled && p.props.items.some((item) => enabled(p.props, item))
      const indicatorPart = p.part(layout, (b, checked: boolean) => (checked ? b : b.style({ opacity: 0 })))
      return {
        value: p.props.value,
        disabled,
        readOnly,
        required,
        invalid,
        validity,
        root: p.part(layout, (b) =>
          b.style({
            role: "radiogroup",
            focusGroup: true,
            disabled,
            ...(invalid ? { invalid } : {}),
            ...constraintStyle(validity, required, checks),
            ...(p.props.name === undefined ? {} : { name: p.props.name, formValue: p.props.value ?? undefined }),
            ...(p.props.form === undefined ? {} : { form: p.props.form })
          })),
        radio: keyed(p.part(layout, (b, value: V) => {
          const off = !enabled(p.props, known(p.props, value))
          const el = b.style({ role: "radio", checked: p.props.value === value, disabled: off, focusable: !off })
          return off
            ? el
            : el.on("press", Message.PressedRadio({ value }))
              .on("keydown", (k) => (k.ctrl || k.alt || k.meta ? undefined : Message.KeyedRadio({ value, key: k.key })))
        })),
        indicator: <B extends View.PartTarget<"view" | "row" | "col" | "scroll">>(
          o: { readonly element: B; readonly value: V; readonly keepMounted?: boolean | undefined }
        ): ReturnType<B["attr"]> | undefined => {
          known(p.props, o.value)
          const checked = p.props.value === o.value
          return checked || o.keepMounted === true ? indicatorPart(o.element as any, checked) as ReturnType<B["attr"]> : undefined
        }
      }
    }
  })
}

/** A radio group over string values. */
export const RadioGroup = makeRadioGroup({ value: Schema.String })
