import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"

export const DirectionProviderDirection = Schema.Literals(["ltr", "rtl"])
export type DirectionProviderDirection = typeof DirectionProviderDirection.Type

export const DirectionProviderProps = Schema.Struct({
  direction: Schema.optional(DirectionProviderDirection)
})
export type DirectionProviderProps = typeof DirectionProviderProps.Type

/**
 * Tells the components inside it which way the text runs, so the keys they handle themselves
 * (a one-time code's slots, a radio group's picks, a submenu's arrows) follow the reading
 * direction. It draws nothing and sets no `dir`: lay the region out with
 * `dir: directionProvider.direction` on the element the `view` returns, and Rune mirrors rows,
 * alignment, anchored popups, sliders and focus groups under it. A component with no provider
 * above it reads left to right.
 */
export const DirectionProvider = Rune.component({
  name: "DirectionProvider",
  props: DirectionProviderProps,
  model: Schema.Struct({}),
  message: Schema.Never,
  shares: {
    value: ({ props }) => ({ direction: props.direction ?? "ltr" }),
    schema: Schema.Struct({ direction: DirectionProviderDirection })
  }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => ({ direction: p.props.direction ?? "ltr" })
})
