import { Schema } from "effect"
import { Rune } from "@effect/ui-rune"

export const Menus = Rune.component({ name: "Menus", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => h.col.style({ gap: 14 })
})
