import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"

export const Msg = UiSchema.TaggedEnum({
  Increment: {},
  Decrement: {},
  Reset: {},
  NameChanged: { value: Schema.String }
})
type Msg = typeof Msg.Type

const button = (h: Rune.H<Msg>, id: string, label: string, message: Msg) =>
  h.row
    .style({ id, px: 14, py: 8, radius: 8, fill: "card", hover: "hover", press: "press", border: "card-border", role: "button", label, focusable: true, pressScale: 0.96 })
    .on("press", message)
    .children(h.text.style({ weight: "medium" }).children(label))

export const Counter = Rune.component({
  name: "Counter",
  model: Schema.Struct({ count: Schema.Number, name: Schema.String }),
  message: Msg
}).make({
  init: () => ({ count: 0, name: "" }),
  update: {
    Increment: ($) => $.evolve({ count: (n) => n + 1 }),
    Decrement: ($) => $.evolve({ count: (n) => n - 1 }),
    Reset: ($) => $.evolve({ count: () => 0 }),
    NameChanged: ($, message) => $.evolve({ name: () => message.value })
  },
  view: (h, model) =>
    h.col.style({ w: "full", h: "full", center: true, gap: 16, fill: "bg" }).children(
      h.text.style({ id: "count", size: 40, weight: "semibold", role: "status" }).children(String(model.count)),
      h.row.style({ gap: 8 }).children(
        button(h, "dec", "−", Msg.Decrement()),
        button(h, "reset", "Reset", Msg.Reset()),
        button(h, "inc", "+", Msg.Increment())
      ),
      h.input
        .style({ id: "name", label: "Name", w: 220, px: 8, py: 6, radius: 6, border: "separator", fill: "card" })
        .placeholder("Your name")
        .value(model.name)
        .on("input", (p) => Msg.NameChanged({ value: p.value })),
      h.text.style({ id: "greeting", color: "text-secondary" }).children(
        model.name === "" ? "Type your name" : `Hello, ${model.name}!`
      )
    )
})
