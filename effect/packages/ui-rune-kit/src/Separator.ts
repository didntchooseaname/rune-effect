import type { Rune } from "@effect/ui-rune"

export interface SeparatorProps {
  readonly orientation?: "horizontal" | "vertical" | undefined
}

/** A hairline between groups of content. */
export const Separator = <Msg>(
  h: Rune.H<Msg>,
  options?: {
    readonly element?: ReturnType<Rune.H<Msg>["view"]["style"]> | undefined
    readonly props?: SeparatorProps | undefined
  }
) => {
  const vertical = options?.props?.orientation === "vertical"
  return (options?.element ?? h.view).style({
    role: "separator",
    orientation: vertical ? "vertical" : "horizontal",
    fill: "separator",
    ...(vertical ? { w: 1, h: "full" } : { h: 1, w: "full" })
  })
}
