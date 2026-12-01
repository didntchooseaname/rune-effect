import { Schema } from "effect"
import { Rune } from "@effect/ui-rune"

export const Pickers = Rune.component({ name: "Pickers", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.col.style({ gap: 14 })
})
