import { describe, expect, it } from "vitest"
import { parseKeys } from "../src/internal/keys.ts"
import { utf8Decoder } from "../src/internal/stdin.ts"

const names = (s: string) => parseKeys(s).map((k) => `${k.ctrl ? "C-" : ""}${k.meta ? "M-" : ""}${k.shift ? "S-" : ""}${k.name}`)

describe("terminal keys", () => {
  it("names printable keys and control characters as Node's readline does", () => {
    expect(names("aZ1 ")).toEqual(["a", "S-z", "1", "space"])
    expect(names("\r\n\t\x7f\x03\x04")).toEqual(["return", "enter", "tab", "backspace", "C-c", "C-d"])
    expect(parseKeys("é")[0]).toMatchObject({ input: "é", name: "" })
  })

  it("decodes escape sequences with their modifiers", () => {
    expect(names("\x1b[A\x1b[B\x1bOC\x1b[D")).toEqual(["up", "down", "right", "left"])
    expect(names("\x1b[3~\x1b[5~\x1b[15~\x1bOP")).toEqual(["delete", "pageup", "f5", "f1"])
    expect(names("\x1b[1;5C\x1b[1;2A\x1b[Z")).toEqual(["C-right", "S-up", "S-tab"])
    expect(parseKeys("\x1b[A")[0]!.input).toBeUndefined()
  })

  it("reads a lone escape and escape-prefixed keys as meta", () => {
    expect(names("\x1b")).toEqual(["escape"])
    expect(names("\x1bb\x1b\x7f")).toEqual(["M-b", "M-backspace"])
  })
})

describe("chunked UTF-8", () => {
  it("holds back a character split across chunks", () => {
    const decode = utf8Decoder()
    const bytes = new TextEncoder().encode("a€b😀")
    const parts = [bytes.subarray(0, 2), bytes.subarray(2, 5), bytes.subarray(5, 7), bytes.subarray(7)]
    expect(parts.map(decode)).toEqual(["a", "€b", "", "😀"])
  })
})
