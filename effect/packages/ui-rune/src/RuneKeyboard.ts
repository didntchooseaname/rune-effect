import type * as Rune from "./Rune.ts"

/**
 * One row of a shortcut table.
 *
 * `mod` is the platform shortcut modifier (Command on macOS, Ctrl elsewhere) and takes precedence
 * over `ctrl` and `meta`, which otherwise default to `false`, as `alt` does. `shift` is ignored
 * unless set. `whileTyping` defaults to `false`: the row doesn't match while a text field has
 * focus. `repeat` defaults to `false`: the row doesn't match the auto-repeat of a held key.
 */
export interface Shortcut<Msg> {
  readonly key: string
  readonly message: Msg
  readonly mod?: boolean | undefined
  readonly shift?: boolean | undefined
  readonly ctrl?: boolean | undefined
  readonly alt?: boolean | undefined
  readonly meta?: boolean | undefined
  readonly whileTyping?: boolean | undefined
  readonly repeat?: boolean | undefined
}

type Press = Rune.KeyPayload & { readonly defaultPrevented?: boolean }

const normal = (key: string) => key.length === 1 ? key.toLowerCase() : key

/** Whether `payload` presses `row`'s key with its modifiers, within its guards. */
export const matches = (row: Omit<Shortcut<unknown>, "message">, payload: Rune.KeyPayload): boolean =>
  normal(row.key) === normal(payload.key) &&
  (row.mod === true
    ? payload.mod
    : payload.ctrl === (row.ctrl ?? false) && payload.meta === (row.meta ?? false)) &&
  payload.alt === (row.alt ?? false) &&
  (row.shift === undefined || payload.shift === row.shift) &&
  (payload.editable !== true || row.whileTyping === true) &&
  (payload.repeat !== true || row.repeat === true)

/**
 * Turns a table of shortcuts into a key handler: the first row that matches gives its message.
 * A key whose default an earlier listener prevented matches nothing.
 */
export const shortcuts = <const Rows extends ReadonlyArray<Shortcut<unknown>>>(table: Rows) =>
(payload: Press): Rows[number]["message"] | undefined => {
  if (payload.defaultPrevented) return undefined
  for (const row of table) {
    if (matches(row, payload)) return row.message as Rows[number]["message"]
  }
  return undefined
}
