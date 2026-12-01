import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { layout } from "./internal/parts.ts"

const Entries = Schema.Array(Schema.Tuple([Schema.String, Schema.String]))

export const FormEvents = UiSchema.TaggedEnum({
  Submitted: { fields: Schema.Record(Schema.String, Schema.String), entries: Entries }
})
export type FormEvents = typeof FormEvents.Type

const FormMessage = UiSchema.TaggedEnum({
  Submit: {},
  Collected: { entries: Entries }
})

const formRef = Rune.ref("form-root")

/** The first value of each name, as `Submitted`'s `fields`. */
const firstOfEach = (entries: ReadonlyArray<readonly [string, string]>): Record<string, string> => {
  const fields: Record<string, string> = {}
  for (const [name, value] of entries) if (!Object.hasOwn(fields, name)) fields[name] = value
  return fields
}

/**
 * A form: Enter in one of its inputs or a press on its submit part emits `Submitted` with the
 * named controls, as the browser's `FormData` gathers them: every element inside the root with
 * a `name`, or naming the root's `id` with `form`, that isn't disabled, in tree order. An input
 * gives its value; the kit's controls give the `formValue` their `name` prop sets. `fields`
 * holds the first value of each name, `entries` every name and value. Rune has no native
 * submission, so draw the inputs that submit on Enter with `form.input` and the button with
 * `form.submit`.
 */
export const Form = Rune.component({
  name: "Form",
  model: Schema.Struct({}),
  message: FormMessage,
  events: FormEvents
}).make({
  init: () => ({}),
  update: {
    Submit: ($) => $.run(RuneCommand.formData(formRef, (entries) => FormMessage.Collected({ entries }))),
    Collected: ($, m) => $.emit(FormEvents.Submitted({ fields: firstOfEach(m.entries), entries: m.entries }))
  },
  parts: (p) => {
    const input = p.part(["input"], (b, name: string) => b.style({ name }).on("submit", FormMessage.Submit()))
    return {
      root: p.part(layout, (b) => b.style({ role: "form" }).ref(formRef)),
      /** An input submitted under `name`, whose Enter submits the form. */
      input: <B extends View.PartTarget<"input">>(options: { readonly element: B; readonly name: string }): ReturnType<B["attr"]> =>
        input(options.element as any, options.name) as ReturnType<B["attr"]>,
      submit: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", FormMessage.Submit()))
    }
  }
})
