import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { layout } from "./internal/parts.ts"

const Entries = Schema.Array(Schema.Tuple([Schema.String, Schema.String]))

export const FormProps = Schema.Struct({
  /**
   * Checks the controls' constraints before a submit, as a browser checks a form without
   * `novalidate`. Off by default, as the DOM kit's `Form` writes `novalidate`.
   */
  validate: Schema.optional(Schema.Boolean)
})
export type FormProps = typeof FormProps.Type

export const FormEvents = UiSchema.TaggedEnum({
  Submitted: { fields: Schema.Record(Schema.String, Schema.String), entries: Entries }
})
export type FormEvents = typeof FormEvents.Type

const FormMessage = UiSchema.TaggedEnum({
  SubmittedForm: {},
  Collected: { entries: Entries },
  Refused: { message: Schema.String }
})

const formRef = Rune.ref("form-root")

/** The first value of each name, as `Submitted`'s `fields`. */
const firstOfEach = (entries: ReadonlyArray<readonly [string, string]>): Record<string, string> => {
  const fields: Record<string, string> = {}
  for (const [name, value] of entries) if (!Object.hasOwn(fields, name)) fields[name] = value
  return fields
}

/**
 * Focuses the first control of the form `ref` names that is marked `invalid`, as `Form` does
 * after a submit. Run it from the `update` that records errors arriving later, such as a
 * server's, with the consumer's own ref on the root.
 */
export const FormFocusInvalid = RuneCommand.FocusInvalid

/**
 * A form: Enter in one of its inputs or a press on its submit part submits it, and emits
 * `Submitted` with the named controls, as the browser's `FormData` gathers them: every element
 * inside the root with a `name`, or naming the root's `id` with `form`, that isn't disabled, in
 * tree order. An input gives its value; the kit's controls give the `formValue` their `name`
 * prop sets. `fields` holds the first value of each name, `entries` every name and value.
 *
 * As the DOM kit's `Form`, it doesn't check the controls' constraints: validate in `update` and
 * mark what fails, such as a `Field` with `invalid`. Once the render that follows a submit is
 * committed, focus goes to the first control marked `invalid`.
 *
 * With `validate`, a submit first checks the constraints of its controls, as a browser does: a
 * required control with no value, an `Input`'s `pattern`, `minLength`, `maxLength` and `type`,
 * a `NumberField`'s range and step, a `customValidity`, and so on. While one fails, the form
 * emits nothing: it focuses the first that fails and announces why, and `refused` and `message`
 * say so until a submit goes through.
 *
 * Rune has no native submission, so draw the inputs that submit on Enter with `form.input` and
 * the button with `form.submit`.
 */
export const Form = Rune.component({
  name: "Form",
  props: FormProps,
  model: Schema.Struct({ message: Schema.NullOr(Schema.String) }),
  message: FormMessage,
  events: FormEvents
}).make({
  init: () => ({ message: null }),
  update: {
    SubmittedForm: ($) =>
      $.props.validate === true
        ? $.run(RuneCommand.reportValidity(formRef, ({ entries, invalid }) =>
          invalid.length === 0 ? FormMessage.Collected({ entries }) : FormMessage.Refused({ message: invalid[0]!.message })))
        : $.run(RuneCommand.formData(formRef, (entries) => FormMessage.Collected({ entries }))),
    Collected: ($, m) =>
      $.set({ message: null })
        .run(RuneCommand.focusInvalid(formRef))
        .emit(FormEvents.Submitted({ fields: firstOfEach(m.entries), entries: m.entries })),
    Refused: ($, m) => $.set({ message: m.message }).run(RuneCommand.announce(m.message))
  },
  parts: (p, model) => {
    const input = p.part(["input"], (b, name: string) => b.style({ name }).on("submit", FormMessage.SubmittedForm()))
    return {
      /** With `validate`, whether the last submit was refused because a control fails its constraints. */
      refused: model.message !== null,
      /** Why the last submit was refused: the first failing control's message, `""` otherwise. */
      message: model.message ?? "",
      root: p.part(layout, (b) => b.style({ role: "form" }).ref(formRef)),
      /** An input submitted under `name`, whose Enter submits the form. */
      input: <B extends View.PartTarget<"input">>(options: { readonly element: B; readonly name: string }): ReturnType<B["attr"]> =>
        input(options.element as any, options.name) as ReturnType<B["attr"]>,
      submit: p.part(layout, (b) => b.style({ role: "button", focusable: true }).on("press", FormMessage.SubmittedForm()))
    }
  }
})
