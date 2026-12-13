/**
 * Locators and readers for the Rune vocabulary. Rune elements carry their style props, `id`,
 * `role` and `label` included, as props rather than attributes, so these read `props`. They work
 * on a Scene's view and on a Play's tree alike.
 */
import * as Locator from "effect/ui/testing/Locator"
import type * as Rune from "../Rune.ts"

const has = (o: object | undefined, k: string): boolean => o !== undefined && Object.hasOwn(o, k)

const prop = (node: Locator.Node, name: string): unknown => has(node.props, name) ? node.props![name] : undefined

const words = (s: string) => s.replace(/\s+/g, " ").trim()

const test = (expected: string | RegExp, actual: string) =>
  typeof expected === "string" ? actual === expected : expected.test(actual)

const describe = (expected: string | RegExp) => typeof expected === "string" ? JSON.stringify(expected) : String(expected)

/** The element's `id` style prop, which is also its Rune key. */
export const idOf = (node: Locator.Node): string | undefined => {
  const id = prop(node, "id")
  return id === undefined ? undefined : String(id)
}

/**
 * The element's role: its `role` style prop, or the one Rune gives it: `textbox` for an input
 * or a textarea, `img` for an image or an icon and `button` for an element with a `press` handler.
 */
export const roleOf = (node: Locator.Node): string | undefined => {
  const role = prop(node, "role")
  if (typeof role === "string") return role
  if (node.tag === "input" || node.tag === "textarea") return "textbox"
  if (node.tag === "image" || node.tag === "icon") return "img"
  const handlers = (node as { readonly handlers?: object }).handlers
  return has(handlers, "press") ? "button" : undefined
}

/**
 * The element's accessible name, as Rune computes it: its `label`, else the text of the elements
 * its `labelledBy` names, else, for anything but a field, its text, else its `help` unless that
 * shows only when truncated (an icon button's tooltip). Whitespace is collapsed.
 */
export const nameOf = (node: Locator.Node, root?: Locator.Node): string => {
  const label = prop(node, "label")
  if (typeof label === "string" || typeof label === "number") return words(String(label))
  const by = prop(node, "labelledBy")
  if (typeof by === "string" && root !== undefined) {
    const named = by.split(/\s+/).flatMap((id) => Locator.elements(root).filter((n) => idOf(n) === id))
    if (named.length > 0) return words(named.map(Locator.textOf).join(" "))
  }
  const text = node.tag === "input" || node.tag === "textarea" ? "" : words(Locator.textOf(node))
  if (text !== "") return text
  const help = prop(node, "help")
  return typeof help === "string" && prop(node, "helpWhenTruncated") !== true ? words(help) : ""
}

/** A field's value: what the view set, or what a step typed into it. */
export const valueOf = (node: Locator.Node): string => {
  const value = prop(node, "value")
  return value === undefined || value === null ? "" : String(value)
}

/** A boolean style prop, such as `disabled` or `checked`: `false` when it isn't set. */
export const flagOf = (node: Locator.Node, name: string): boolean => prop(node, name) === true

/** Whether the element is disabled, as `toBeDisabled` and `toBeEnabled` read it: its `disabled` style prop. */
export const isDisabled = (node: Locator.Node): boolean => flagOf(node, "disabled")

/** The element whose `id` style prop is `id`. */
export const id = (id: string): Locator.Locator =>
  Locator.make(`#${id}`, (root) => Locator.elements(root).filter((n) => idOf(n) === id))

/**
 * Elements with `role`, as `roleOf` reads it, and with `name` their accessible name, equal to it
 * or matching it, when given.
 */
export const role = (
  role: Rune.Role,
  options?: { readonly name?: string | RegExp | undefined }
): Locator.Locator => {
  const name = options?.name
  return Locator.make(
    `role ${JSON.stringify(role)}${name === undefined ? "" : ` named ${describe(name)}`}`,
    (root) =>
      Locator.elements(root).filter((n) =>
        roleOf(n) === role && (name === undefined || test(name, nameOf(n, root)))
      )
  )
}

/** Elements whose `label`, or the text of what labels them, is `label` or matches it. */
export const label = (label: string | RegExp): Locator.Locator =>
  Locator.make(`label ${describe(label)}`, (root) =>
    Locator.elements(root).filter((n) =>
      (has(n.props, "label") || has(n.props, "labelledBy")) && test(label, nameOf(n, root))
    ))

/** Inputs whose placeholder is `text` or matches it. */
export const placeholder = (text: string | RegExp): Locator.Locator =>
  Locator.make(`placeholder ${describe(text)}`, (root) =>
    Locator.elements(root).filter((n) => {
      const p = prop(n, "placeholder")
      return typeof p === "string" && test(text, p)
    }))
