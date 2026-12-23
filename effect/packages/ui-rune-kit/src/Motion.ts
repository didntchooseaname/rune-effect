/**
 * How the kit moves, by name, for an app's own views to move with it.
 *
 * What moves or resizes is `spatial`: a spring that may pass its place by a little. Colour and
 * opacity are `effects`, which never do. All are springs, because one that is sent elsewhere goes on
 * from where it is, as fast as it was, where a curve would start over. What leaves is faster than
 * what comes. Reduced motion needs nothing here: Rune then lands every change at once.
 *
 * Any part's look can be changed by styling it: the builder's own `enter`, `exit` or `spring` wins.
 */
import type { Rune } from "@effect/ui-rune"

/** What moves or resizes: `fast` for a knob or a mark, `normal` for a panel. */
export const spatial = { fast: "spring:0.22:0.2", normal: "spring:0.32:0.1" } as const

/** Colour and opacity. */
export const effects = { fast: "spring:0.12:0", normal: "spring:0.2:0" } as const

/** What drops from the control that opened it: menus of choices, popovers, calendars. */
export const drops: Rune.Style = { enter: `fade slide-down:4 ${effects.normal}`, exit: `fade ${effects.fast}` }

/** What appears by its trigger without coming from it: tooltips, menus, previews. */
export const appears: Rune.Style = { enter: `fade scale:0.97 ${effects.normal}`, exit: `fade ${effects.fast}` }

/** What takes the middle of the window. */
export const rises: Rune.Style = { enter: `fade scale:0.96 ${spatial.fast}`, exit: `fade scale:0.98 ${effects.fast}` }

/** What only fades: a backdrop, or content in the place of other content. */
export const fades: Rune.Style = { enter: `fade ${effects.normal}`, exit: `fade ${effects.fast}` }

/** What holds one thing at a time, such as a page: the last one is gone at once, as two in one place can't be read. */
export const alone: Rune.Style = { childExit: "none", childExitOpacityMotion: "instant" }

/** What comes there: legible in its first frame, so nothing waits on it. */
export const answers: Rune.Style = { enter: `fade:0.4 ${effects.normal}`, exit: "none" }

/**
 * A mark that slides to its next place, behind what it marks. Draw it in the marked element alone:
 * the one that comes starts from where the last one with the same `id` was.
 */
export const slides = (id: string): Rune.Style => ({ matched: id, matchedInPlace: true, motion: { matched: spatial.normal } })

/** What answers the pointer: lit under it, pressed in a little. */
export const feedback: Rune.Style = { hover: "hover", pressScale: 0.97 }
