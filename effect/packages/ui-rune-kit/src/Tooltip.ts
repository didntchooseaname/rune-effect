import type { Rune } from "@effect/ui-rune"

/**
 * A tooltip on `element`: Rune shows `text` after a hover or keyboard-focus delay, positions it,
 * and exposes it as the element's description.
 */
export const Tooltip = <B extends { style(options: Rune.Style): any }>(element: B, text: string | undefined): B =>
  element.style({ help: text })
