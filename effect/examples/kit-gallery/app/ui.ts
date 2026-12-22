import type { Rune } from "@effect/ui-rune"
import { Motion } from "@effect/ui-rune-kit"

/** A titled card that the gallery's sections sit in. */
export const card = <Msg>(h: Rune.H<Msg>, title: string) =>
  h.col.style({ gap: 12, pad: 16, radius: 12, fill: "card", border: "card-border", w: "full" }).children(
    h.text.style({ weight: "semibold", color: "text-secondary", size: 11 }).children(title)
  )

const pressable: Rune.Style = { px: 12, py: 6, radius: 8, align: "center", gap: 6, ...Motion.feedback }

/** A small bordered button look. */
export const button = <Msg>(h: Rune.H<Msg>, id: string) => h.row.style({ ...pressable, id, fill: "card", border: "card-border" })

/** The button of the main action. */
export const primary = <Msg>(h: Rune.H<Msg>, id: string) =>
  h.row.style({ ...pressable, id, fill: "accent", hover: undefined, hoverBrightness: 1.1 })

/** What a menu, a list of choices or a card floats in. */
export const popup: Rune.Style = { pad: 4, gap: 2, radius: 10, fill: "card", border: "card-border" }

/** One choice of a menu or a list; `on` when the keyboard is there. */
export const choice = <Msg>(h: Rune.H<Msg>, on = false) =>
  h.row.style({ px: 8, py: 6, radius: 6, gap: 8, align: "center", hover: "hover", ...(on ? { fill: "press" } : {}) })

const stroke = (path: string) =>
  `<svg viewBox="0 0 24 24"><path d="${path}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`

const icons = {
  left: stroke("M15 5l-7 7 7 7"),
  right: stroke("M9 5l7 7-7 7"),
  down: stroke("M5 9l7 7 7-7"),
  check: stroke("M5 12.5l4.5 4.5L19 7"),
  close: stroke("M6 6l12 12M18 6L6 18")
}

/** A mark beside a label that says what it does. */
export const icon = <Msg>(h: Rune.H<Msg>, name: keyof typeof icons, color: Rune.Color = "text-secondary") =>
  h.icon.style({ src: icons[name], size: 12, color })

/** The arrow of what opens and closes under it. */
export const chevron = <Msg>(h: Rune.H<Msg>, open: boolean) => icon(h, "right").style({ rotate: open ? 90 : 0 })
