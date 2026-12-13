import { describe, expect, it } from "@effect/vitest"
import type { Rune } from "@effect/ui-rune"
import { Input } from "../src/Input.ts"
import { Switch } from "../src/Switch.ts"

interface Builder {
  readonly elementProps: Readonly<Record<string, unknown>>
  readonly handlers: Readonly<Record<string, unknown>>
  style(options: Rune.Style): Builder
  on(event: string, handler: unknown): Builder
  value(value: string): Builder
}

const builder = (handlers: Readonly<Record<string, unknown>>): Builder => {
  const self: Builder = {
    elementProps: {},
    handlers,
    style: () => self,
    on: () => self,
    value: () => self
  }
  return self
}

describe("kit handler conflicts", () => {
  it("refuses an Input whose element already handles input", () => {
    expect(() =>
      Input({} as Rune.H<never>, {
        element: builder({ input: true }) as unknown as Rune.H<never>["input"],
        props: { value: "" },
        onUpdate: () => undefined
      })
    ).toThrow(/already handles input/)
  })

  it("refuses a Switch whose root already handles press", () => {
    expect(() =>
      Switch({} as Rune.H<never>, {
        props: { checked: false },
        onToggle: () => undefined,
        view: (parts) => parts.root(builder({ press: true }) as unknown as Rune.H<never>["row"])
      })
    ).toThrow(/already handles press/)
  })
})
