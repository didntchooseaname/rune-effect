import type * as Rune from "./Rune.ts"

export interface Shortcut<Msg> {
  readonly key: string
  readonly message: Msg
  /** The platform shortcut modifier: Command on macOS, Ctrl elsewhere. */
  readonly mod?: boolean | undefined
  readonly shift?: boolean | undefined
  readonly alt?: boolean | undefined
}

export const shortcuts = <const Rows extends ReadonlyArray<Shortcut<unknown>>>(table: Rows) =>
(payload: Rune.KeyPayload & { readonly defaultPrevented?: boolean }): Rows[number]["message"] | undefined => {
  if (payload.defaultPrevented) return undefined
  const key = payload.key.length === 1 ? payload.key.toLowerCase() : payload.key
  for (const s of table) {
    const want = s.key.length === 1 ? s.key.toLowerCase() : s.key
    if (
      want === key &&
      payload.mod === (s.mod ?? false) &&
      payload.alt === (s.alt ?? false) &&
      (s.shift === undefined || payload.shift === s.shift)
    ) {
      return s.message as Rows[number]["message"]
    }
  }
  return undefined
}
