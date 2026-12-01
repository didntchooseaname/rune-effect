import type { Rune } from "@effect/ui-rune"

/** A titled card that the gallery's sections sit in. */
export const card = <Msg>(h: Rune.H<Msg>, title: string) =>
  h.col.style({ gap: 10, pad: 14, radius: 10, fill: "card", border: "card-border", w: "full" }).children(
    h.text.style({ weight: "semibold", color: "text-secondary", size: 11 }).children(title)
  )

/** A small bordered button look. */
export const button = <Msg>(h: Rune.H<Msg>, id: string) =>
  h.row.style({ id, px: 12, py: 6, radius: 6, fill: "card", border: "card-border", hover: "hover", align: "center", gap: 6 })
