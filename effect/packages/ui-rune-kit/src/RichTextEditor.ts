import { Rune, RuneContent } from "@effect/ui-rune"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { idOf, keyed, targets } from "./internal/parts.ts"

export const RichTextEditorProps = Schema.Struct({
  /** HTML, controlled. */
  value: Schema.String,
  placeholder: Schema.optional(Schema.String),
  readOnly: Schema.optional(Schema.Boolean),
  spellcheck: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type RichTextEditorProps = typeof RichTextEditorProps.Type

export const RichTextEditorEvents = UiSchema.TaggedEnum({
  Changed: { value: Schema.String, text: Schema.String }
})
export type RichTextEditorEvents = typeof RichTextEditorEvents.Type

const Selection = Schema.Struct({ marks: Schema.Array(Schema.String), block: Schema.String, link: Schema.NullOr(Schema.String) })

const FormatAction = Schema.Literals([
  "bold",
  "italic",
  "underline",
  "strike",
  "code",
  "link",
  "color",
  "paragraph",
  "bullet",
  "numbered",
  "quote",
  "codeBlock",
  "rule",
  "indent",
  "outdent",
  "undo",
  "redo",
  "heading1",
  "heading2",
  "heading3",
  "heading4",
  "heading5",
  "heading6"
])

const RichTextEditorMessage = UiSchema.TaggedEnum({
  Typed: { value: Schema.String, text: Schema.String },
  Moved: { marks: Schema.Array(Schema.String), block: Schema.String, link: Schema.NullOr(Schema.String) },
  PressedAction: { action: FormatAction, value: Schema.UndefinedOr(Schema.String) },
  Formatted: { found: Schema.Boolean }
})

const editorRef = Rune.ref("rich-text-editor")

/** An action a toolbar button runs, and the value a link or colour takes. */
export interface RichTextAction {
  readonly action: RuneContent.FormatAction
  readonly value?: string | undefined
}

const isOn = (selection: typeof Selection.Type, action: RuneContent.FormatAction): boolean =>
  selection.marks.includes(action) || selection.block === action

/**
 * A `richText` element with toolbar buttons: `button({ element, value: { action } })` runs a
 * format action on the editor and is pressed while the selection has that mark or block. The
 * value is HTML; `Changed` reports it, as the editor's `input` does.
 */
export const RichTextEditor = Rune.component({
  name: "RichTextEditor",
  props: RichTextEditorProps,
  model: Selection,
  message: RichTextEditorMessage,
  events: RichTextEditorEvents
}).make({
  init: () => ({ marks: [], block: "paragraph", link: null }),
  update: {
    Typed: ($, m) => $.emit(RichTextEditorEvents.Changed(m)),
    Moved: ($, m) => $.set(m),
    PressedAction: ($, m) =>
      $.props.readOnly === true
        ? $.model
        : $.run(
          RuneContent.format(editorRef, m.action, (s) =>
            Option.match(s, {
              onNone: () => RichTextEditorMessage.Formatted({ found: false }),
              onSome: (s) => RichTextEditorMessage.Moved({ marks: s.marks, block: s.block, link: s.link ?? null })
            }), m.value)
        ),
    Formatted: ($) => $.model
  },
  parts: (p, selection) => {
    const id = idOf(p)
    return {
      ...selection,
      isOn: (action: RuneContent.FormatAction) => isOn(selection, action),
      editor: p.part(["richText"], (b) =>
        b.style({
          id: id("editor"),
          value: p.props.value,
          placeholder: p.props.placeholder,
          readOnly: p.props.readOnly,
          spellcheck: p.props.spellcheck
        })
          .ref(editorRef)
          .on("input", (i) => RichTextEditorMessage.Typed(i))
          .on("select", (s) => RichTextEditorMessage.Moved({ marks: s.marks, block: s.block, link: s.link ?? null }))),
      toolbar: p.part(["view", "row", "col"], (b) => b.style({ role: "toolbar", label: "Formatting", orientation: "horizontal", focusGroup: true })),
      button: keyed(p.part(targets, (b, { action, value }: RichTextAction) =>
        b.style({
          id: id("action", action),
          role: "button",
          label: action,
          focusable: true,
          checked: isOn(selection, action),
          disabled: p.props.readOnly === true
        }).on("press", RichTextEditorMessage.PressedAction({ action, value })))
      )
    }
  }
})
