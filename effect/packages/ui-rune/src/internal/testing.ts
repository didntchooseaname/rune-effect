import type * as Locator from "effect/ui/testing/Locator"
import type * as Play from "effect/ui/testing/Play"
import type * as Rune from "../Rune.ts"
import * as RuneLocator from "../testing/RuneLocator.ts"

export type KeyDetails = Partial<Omit<Rune.KeyPayload, "key">>

export const keyPayload = (key: string, details: KeyDetails | undefined, editable: boolean): Rune.KeyPayload => ({
  key,
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
  mod: false,
  repeat: false,
  editable,
  ...details
})

export const single = (check: (node: Locator.Node, root: Locator.Node) => string | undefined): Play.Matcher =>
(nodes, root) => nodes.length === 1 ? check(nodes[0]!, root) : `${nodes.length} elements match`

const flag = (name: string, phrase: string) => (expected = true): Play.Matcher =>
  single((node) =>
    RuneLocator.flagOf(node, name) === expected ? undefined : `it is ${expected ? "not " : ""}${phrase}`
  )

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

const checkDisabled = (expected = true): Play.Matcher =>
  single((node) => {
    const disabled = RuneLocator.isDisabled(node)
    return disabled === expected ? undefined : `it is ${disabled ? "disabled" : "enabled"}`
  })

/** The checks a Rune Scene and Play add to `expect(locator)`. */
export const matchers = {
  toHaveValue: (expected: string): Play.Matcher =>
    single((node) => {
      const value = RuneLocator.valueOf(node)
      return value === expected ? undefined : `its value is ${JSON.stringify(value)}`
    }),
  /** Asserts that the element is disabled, or isn't with `false`. */
  toBeDisabled: checkDisabled,
  /** Asserts that the element is enabled. */
  toBeEnabled: (): Play.Matcher => checkDisabled(false),
  toBeChecked: flag("checked", "checked"),
  toBeSelected: flag("selected", "selected"),
  toBeExpanded: flag("expanded", "expanded"),
  toHaveProp: (name: string, expected: unknown): Play.Matcher =>
    single((node) => {
      const value = node.props?.[name]
      return same(value, expected) ? undefined : `its ${JSON.stringify(name)} is ${JSON.stringify(value)}`
    }),
  toHaveAccessibleName: (expected: string | RegExp): Play.Matcher =>
    single((node, root) => {
      const name = RuneLocator.nameOf(node, root)
      const pass = typeof expected === "string" ? name === expected : expected.test(name)
      return pass ? undefined : `its accessible name is ${JSON.stringify(name)}`
    })
}

/** The checks `matchers` makes, each returning `A`. */
export type Assertions<A> = {
  readonly [K in keyof typeof matchers]: (...args: Parameters<typeof matchers[K]>) => A
}
