import { Option, Schema } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Rune, RuneCommand, RuneSubscription } from "@effect/ui-rune"

// A button and a key do the same thing, so the message names what they share.
export const CounterMessage = UiSchema.TaggedEnum({
  RequestedIncrement: {},
  RequestedDecrement: {},
  RequestedReset: {},
  UpdatedName: { value: Schema.String },
  PressedEditName: {},
  CompletedMeasure: { width: Schema.Number },
  ResizedWindow: { width: Schema.Number, height: Schema.Number }
})
export type CounterMessage = typeof CounterMessage.Type

const name = Rune.ref("name")

const button = (h: Rune.H<CounterMessage>, id: string, label: string, message: CounterMessage) =>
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
  message: CounterMessage
}).make({
  init: () => ({ count: 0, name: "", field: 0, window: "" }),
  update: {
    RequestedIncrement: ($) => $.evolve({ count: (n) => n + 1 }),
    RequestedDecrement: ($) => $.evolve({ count: (n) => n - 1 }),
    RequestedReset: ($) => $.evolve({ count: 0 }),
    UpdatedName: ($, { value }) => $.evolve({ name: value }),
    PressedEditName: ($) =>
      $.run(
        RuneCommand.focus(name, () => Component.noop),
        RuneCommand.measure(name, (rect) =>
          CounterMessage.CompletedMeasure({ width: Option.match(rect, { onNone: () => 0, onSome: (r) => r.width }) }))
      ),
    CompletedMeasure: ($, { width }) => $.evolve({ field: width }),
    ResizedWindow: ($, { height, width }) => $.evolve({ window: `${width}x${height}` })
  },
  subscriptions: () => [
    RuneSubscription.shortcuts([
      { key: "Escape", message: CounterMessage.RequestedReset() },
      { key: "=", message: CounterMessage.RequestedIncrement() },
      { key: "-", message: CounterMessage.RequestedDecrement() }
    ]),
    RuneSubscription.onResize((p) => CounterMessage.ResizedWindow({ width: p.width, height: p.height }))
  ],
  view: (h, model) =>
    h.col.style({ w: "full", h: "full", center: true, gap: 16, fill: "bg" }).children(
      h.text.style({ id: "count", size: 40, weight: "semibold", role: "status" }).children(String(model.count)),
      h.row.style({ gap: 8 }).children(
        button(h, "dec", "−", CounterMessage.RequestedDecrement()),
        button(h, "reset", "Reset", CounterMessage.RequestedReset()),
        button(h, "inc", "+", CounterMessage.RequestedIncrement()),
        button(h, "edit", "Edit name", CounterMessage.PressedEditName())
      ),
      h.input
        .style({ id: "name", label: "Name", w: 220, px: 8, py: 6, radius: 6, border: "separator", fill: "card" })
        .ref(name)
        .placeholder("Your name")
        .value(model.name)
        .on("input", (p) => CounterMessage.UpdatedName({ value: p.value })),
      h.text.style({ id: "greeting", color: "text-secondary" }).children(
        model.name === "" ? "Type your name" : `Hello, ${model.name}!`
      ),
      h.text.style({ id: "info", size: 11, color: "text-secondary" }).children(
        `window ${model.window}, field ${model.field}`
      )
    )
})
