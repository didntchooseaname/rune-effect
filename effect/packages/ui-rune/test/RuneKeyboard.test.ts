import { describe, expect, it } from "@effect/vitest"
import type { Rune } from "../src/index.ts"
import { RuneKeyboard } from "../src/index.ts"

const press = (key: string, details: Partial<Rune.KeyPayload> = {}): Rune.KeyPayload => ({
  key,
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
  mod: false,
  repeat: false,
  editable: false,
  ...details
})

const keys = RuneKeyboard.shortcuts([
  { key: "s", mod: true, message: "save" },
  { key: "s", mod: true, whileTyping: true, shift: true, message: "save as" },
  { key: "j", message: "next" },
  { key: "ArrowDown", repeat: true, message: "down" },
  { key: "Tab", ctrl: true, message: "next tab" }
])

describe("RuneKeyboard.shortcuts", () => {
  it("matches the platform modifier and the first fitting row", () => {
    expect(keys(press("S", { mod: true, meta: true }))).toBe("save")
    expect(keys(press("s", { mod: true, ctrl: true }))).toBe("save")
    expect(keys(press("s"))).toBeUndefined()
    expect(keys(press("j", { ctrl: true, mod: true }))).toBeUndefined()
    expect(keys(press("Tab", { ctrl: true }))).toBe("next tab")
    expect(keys(press("Tab", { ctrl: true, mod: true }))).toBe("next tab")
  })

  it("skips rows while typing unless they say whileTyping", () => {
    expect(keys(press("j", { editable: true }))).toBeUndefined()
    expect(keys(press("s", { mod: true, meta: true, editable: true }))).toBeUndefined()
    expect(keys(press("s", { mod: true, meta: true, shift: true, editable: true }))).toBe("save as")
  })

  it("skips a held key's repeats unless the row says repeat", () => {
    expect(keys(press("j", { repeat: true }))).toBeUndefined()
    expect(keys(press("ArrowDown", { repeat: true }))).toBe("down")
  })

  it("ignores a key an earlier listener prevented", () => {
    expect(keys({ ...press("j"), defaultPrevented: true })).toBeUndefined()
  })
})
