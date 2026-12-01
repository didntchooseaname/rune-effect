import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import type * as View from "effect/ui/View"
import { layout, targets } from "./internal/parts.ts"

export const NavigationLinksProps = Schema.Struct({
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"]))
})
export type NavigationLinksProps = typeof NavigationLinksProps.Type

/**
 * A navigation landmark with a list of links, where the link to the page being shown is the
 * current one. Draw the root with `navigationLinks.root`, the list inside it, an item around
 * each link, and each link with `navigationLinks.link({ element, active })`. Every link stays a
 * Tab stop, and the arrow keys move focus between the links of a list by where they sit, so
 * they follow a right-to-left layout and stop at the ends. Following a link is the consumer's:
 * no part handles a press. Name the root with a `label` when the window has several.
 */
export const NavigationLinks = Rune.component({
  name: "NavigationLinks",
  props: NavigationLinksProps,
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  parts: (p) => {
    const orientation = p.props.orientation ?? "horizontal"
    const linkPart = p.part(targets, (b, active: boolean) =>
      b.style({ role: "link", focusable: true, current: active ? "page" : undefined }))
    return {
      orientation,
      root: p.part(layout, (b) => b.style({ role: "navigation" })),
      list: p.part(layout, (b) => b.style({ role: "list", orientation, directionalFocus: true })),
      item: p.part(layout, (b) => b.style({ role: "listitem" })),
      link: <B extends View.PartTarget<typeof targets[number]>>(options: {
        readonly element: B
        readonly active?: boolean | undefined
      }): ReturnType<B["attr"]> => linkPart(options.element as any, options.active === true) as ReturnType<B["attr"]>
    }
  }
})
