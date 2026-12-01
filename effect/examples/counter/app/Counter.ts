import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneCommand, RuneSubscription } from "@effect/ui-rune"

export const Msg = UiSchema.TaggedEnum({
  Increment: {},
  Decrement: {},
  Reset: {},
  NameChanged: { value: Schema.String },
  EditName: {},
  Measured: { width: Schema.Number },
  Resized: { width: Schema.Number, height: Schema.Number }
})

const name = Rune.ref("name")
type Msg = typeof Msg.Type

const button = (h: Rune.H<Msg>, id: string, label: string, message: Msg) =>
  h.row
    .style({ id, px: 14, py: 8, radius: 8, fill: "card", hover: "hover", press: "press", border: "card-border", role: "button", label, focusable: true, pressScale: 0.96 })
    .on("press", message)
    .children(h.text.style({ weight: "medium" }).children(label))

export const Counter = Rune.component({
  name: "Counter",
  model: Schema.Struct({
    count: Schema.Number,
    name: Schema.String,
    field: Schema.Number,
    window: Schema.String
  }),
  message: Msg
}).make({
  init: () => ({ count: 0, name: "", field: 0, window: "" }),
  update: {
    Increment: ($) => $.evolve({ count: (n) => n + 1 }),
    Decrement: ($) => $.evolve({ count: (n) => n - 1 }),
    Reset: ($) => $.evolve({ count: () => 0 }),
    NameChanged: ($, message) => $.evolve({ name: () => message.value }),
    EditName: ($) =>
      $.run(
        RuneCommand.focus(name, () => Msg.Measured({ width: $.model.field })),
        RuneCommand.measure(name, (rect) => Msg.Measured({ width: Option.match(rect, { onNone: () => 0, onSome: (r) => r.width }) }))
      ),
    Measured: ($, message) => $.evolve({ field: () => message.width }),
    Resized: ($, message) => $.evolve({ window: () => `${message.width}x${message.height}` })
  },
  subscriptions: () => [
    RuneSubscription.shortcuts([
      { key: "Escape", message: Msg.Reset() },
      { key: "=", message: Msg.Increment() },
      { key: "-", message: Msg.Decrement() }
    ]),
    RuneSubscription.onResize((p) => Msg.Resized({ width: p.width, height: p.height }))
  ],
  view: (h, model) =>
    h.col.style({ w: "full", h: "full", center: true, gap: 16, fill: "bg" }).children(
      h.text.style({ id: "count", size: 40, weight: "semibold", role: "status" }).children(String(model.count)),
      h.row.style({ gap: 8 }).children(
        button(h, "dec", "−", Msg.Decrement()),
        button(h, "reset", "Reset", Msg.Reset()),
        button(h, "inc", "+", Msg.Increment()),
        button(h, "edit", "Edit name", Msg.EditName())
      ),
      h.input
        .style({ id: "name", label: "Name", w: 220, px: 8, py: 6, radius: 6, border: "separator", fill: "card" })
        .ref(name)
        .placeholder("Your name")
        .value(model.name)
        .on("input", (p) => Msg.NameChanged({ value: p.value })),
      h.text.style({ id: "greeting", color: "text-secondary" }).children(
        model.name === "" ? "Type your name" : `Hello, ${model.name}!`
      ),
      h.text.style({ id: "info", size: 11, color: "text-secondary" }).children(
        `window ${model.window}, field ${model.field}`
      )
    )
})
