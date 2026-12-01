import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { layout } from "./internal/parts.ts"

const Entries = Schema.Array(Schema.Tuple([Schema.String, Schema.String]))

export const FormEvents = UiSchema.TaggedEnum({
  Submitted: { fields: Schema.Record(Schema.String, Schema.String), entries: Entries }
})
export type FormEvents = typeof FormEvents.Type

const FormMessage = UiSchema.TaggedEnum({ Submit: { entries: Entries } })

const valueOf = (builder: object): string => {
  const value = (builder as { readonly elementProps?: { readonly value?: unknown } }).elementProps?.value
  return typeof value === "string" ? value : value === undefined ? "" : String(value)
}

/**
 * A form: Enter in one of its inputs or a press on its submit button emits `Submitted` with
 * the named inputs' values. Rune has no native form data, so name each input with
 * `form.input({ element, name })`.
 */
export const Form = Rune.component({
  name: "Form",
  model: Schema.Struct({}),
  message: FormMessage,
  events: FormEvents
}).make({
  init: () => ({}),
  update: {
    Submit: ($, m) => $.emit(FormEvents.Submitted({ fields: Object.fromEntries(m.entries), entries: m.entries }))
  },
  parts: (p) => {
    // Filled while the consumer's view draws the inputs; read when an event fires.
    const entries: Array<readonly [string, string]> = []
    const submit = () => FormMessage.Submit({ entries: [...entries] })
    const input = p.part(["input"], (b) => b.on("submit", submit))
    return {
      root: p.part(layout, (b) => b.style({ role: "form" })),
      input: <B extends View.PartTarget<"input">>(options: { readonly element: B; readonly name: string }): ReturnType<B["attr"]> => {
        entries.push([options.name, valueOf(options.element)])
        return input(options.element)
      },
      submit: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", submit))
    }
  }
})
