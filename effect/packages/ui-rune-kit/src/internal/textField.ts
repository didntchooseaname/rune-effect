import * as Equal from "effect/Equal"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import { CalendarLocale, formatControls, type Locale, toAsciiDigits } from "./calendar.ts"

export const PropsFields = {
  locale: Schema.optional(CalendarLocale),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String)
}

export const Model = Schema.Struct({ draft: Schema.NullOr(Schema.String) })
export type Model = typeof Model.Type

export const Message = UiSchema.TaggedEnum({
  UpdatedInput: { value: Schema.String },
  BlurredInput: {},
  PressedEnter: {}
})
export type Message = typeof Message.Type

export const idle: Model = { draft: null }

interface Props {
  readonly locale?: Locale
  readonly disabled?: boolean | undefined
  readonly readOnly?: boolean | undefined
}

/** What a message does to a field: nothing, a new draft, or a commit of `value`. */
export type Outcome<A> =
  | { readonly _tag: "Kept" }
  | { readonly _tag: "Drafted"; readonly model: Model }
  | { readonly _tag: "Committed"; readonly value: A | null }

const kept = { _tag: "Kept" } as const
const drafted = (model: Model) => ({ _tag: "Drafted", model }) as const

/**
 * `parse` gets trimmed, non-empty text with ASCII digits and returns `null` for text that isn't
 * a value. Enter keeps text that doesn't parse; leaving the field drops it.
 */
export const step = <A>(
  props: Props,
  model: Model,
  message: Message,
  parse: (text: string) => A | null,
  current: A | null
): Outcome<A> => {
  const locked = props.disabled === true || props.readOnly === true
  const commit = (keepInvalid: boolean): Outcome<A> => {
    if (model.draft === null) return kept
    const text = toAsciiDigits(model.draft.replace(formatControls, ""), props.locale).trim()
    const value = text === "" ? null : parse(text)
    if (value === null && text !== "") return keepInvalid ? kept : drafted(idle)
    return Equal.equals(value, current) ? drafted(idle) : { _tag: "Committed", value }
  }
  return Message.match(message, {
    UpdatedInput: ({ value }) => (locked ? kept : drafted({ draft: value })),
    BlurredInput: () => (locked ? (model.draft === null ? kept : drafted(idle)) : commit(false)),
    PressedEnter: () => (locked ? kept : commit(true))
  })
}

// A disabled input may not report blur, so its draft is dropped here.
const lostFocus = Subscription.make("lostFocus", Stream.make(Message.BlurredInput()))

export const subscriptions = ({ model, props }: { readonly model: Model; readonly props: Props }) => [
  model.draft !== null && props.disabled === true && lostFocus
]
