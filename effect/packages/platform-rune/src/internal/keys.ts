// Raw terminal input to key presses, with the names Node's `readline.emitKeypressEvents` uses.

export interface Keypress {
  /** The text typed, when the key types any. */
  readonly input: string | undefined
  readonly name: string
  readonly ctrl: boolean
  readonly meta: boolean
  readonly shift: boolean
}

const csi: Record<string, string> = {
  A: "up",
  B: "down",
  C: "right",
  D: "left",
  E: "clear",
  F: "end",
  H: "home",
  P: "f1",
  Q: "f2",
  R: "f3",
  S: "f4",
  Z: "tab"
}

const tilde: Record<string, string> = {
  "1": "home",
  "2": "insert",
  "3": "delete",
  "4": "end",
  "5": "pageup",
  "6": "pagedown",
  "7": "home",
  "8": "end",
  "11": "f1",
  "12": "f2",
  "13": "f3",
  "14": "f4",
  "15": "f5",
  "17": "f6",
  "18": "f7",
  "19": "f8",
  "20": "f9",
  "21": "f10",
  "23": "f11",
  "24": "f12"
}

const key = (name: string, input: string | undefined, mods: Partial<Omit<Keypress, "name" | "input">> = {}): Keypress => ({
  input,
  name,
  ctrl: mods.ctrl ?? false,
  meta: mods.meta ?? false,
  shift: mods.shift ?? false
})

/** One typed character; `meta` when an escape came before it. */
const single = (ch: string, meta: boolean): Keypress => {
  const input = meta ? undefined : ch
  switch (ch) {
    case "\r":
      return key("return", input, { meta })
    case "\n":
      return key("enter", input, { meta })
    case "\t":
      return key("tab", input, { meta })
    case "\b":
    case "\x7f":
      return key("backspace", input, { meta })
    case "\x1b":
      return key("escape", input, { meta })
    case " ":
      return key("space", input, { meta })
  }
  const code = ch.charCodeAt(0)
  if (ch.length === 1 && code <= 0x1a) {
    return key(String.fromCharCode(code + 0x60), input, { ctrl: true, meta })
  }
  if (/^[a-z0-9]$/.test(ch)) return key(ch, input, { meta })
  if (/^[A-Z]$/.test(ch)) return key(ch.toLowerCase(), input, { shift: true, meta })
  return key("", input, { meta })
}

/** `ESC [ params final` or `ESC O final` at `i`; returns the key and the length read. */
const sequence = (s: string, i: number): readonly [Keypress, number] | undefined => {
  const match = /^\x1b(?:\[([\d;]*)([A-Za-z~])|O([A-Z]))/.exec(s.slice(i))
  if (match === null) return undefined
  const [all, params = "", final, ss3] = match
  const parts = params.split(";")
  const name = ss3 !== undefined ? csi[ss3] : final === "~" ? tilde[parts[0]!] : csi[final!]
  // xterm modifiers: 1 + (shift 1 | alt 2 | ctrl 4).
  const modifier = Math.max(0, Number(parts[1] ?? 1) - 1)
  return [
    key(name ?? "undefined", undefined, {
      shift: (modifier & 1) !== 0 || final === "Z",
      meta: (modifier & 2) !== 0,
      ctrl: (modifier & 4) !== 0
    }),
    all.length
  ]
}

export const parseKeys = (s: string): Array<Keypress> => {
  const keys: Array<Keypress> = []
  const chars = Array.from(s)
  let i = 0
  let offset = 0
  while (i < chars.length) {
    const ch = chars[i]!
    if (ch === "\x1b" && i + 1 < chars.length) {
      const seq = sequence(s, offset)
      if (seq !== undefined) {
        keys.push(seq[0])
        // Escape sequences are ASCII, so their length in code points is their length.
        i += seq[1]
        offset += seq[1]
        continue
      }
      // ESC then a key: that key with meta.
      const next = chars[i + 1]!
      keys.push(single(next, true))
      i += 2
      offset += 1 + next.length
      continue
    }
    keys.push(single(ch, false))
    i += 1
    offset += ch.length
  }
  return keys
}
