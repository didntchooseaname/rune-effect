import * as View from "effect/ui/View"

/**
 * Cheap copies of Rune's builders. Every chain call makes one: `h.row.key(k).style(s)` makes two.
 *
 * Effect's builders hold every field they may have, a dozen, and its copy stores them all after
 * walking them once to count them. A browser's engine hardly notices; in QuickJS, where each store
 * grows the object, that was most of what building a view cost. Rune's hold only what was set:
 * the rest reads through to the defaults on their prototype. Effect's own functions copy such a
 * builder as they do one with fields they don't know, whole.
 */

type Fields = { -readonly [K in keyof View.ElementBuilder<any, any, any, any>]?: any }

const blank = new View.ElementBuilder("") as unknown as Fields
/** Effect's one empty record, which it compares by identity. */
const noFields = blank.elementProps

/** Where a builder says that a part of a headless component runs on it: a symbol of Effect's own. */
const part = Object.getOwnPropertySymbols(blank)[0]

/** A copy of `builder`, of its class, to change before anything else sees it. */
const copy = <B extends object>(builder: B): B & Fields => Object.assign(Object.create(Object.getPrototypeOf(builder)), builder)

/** `builder`, fresh from its constructor, holding its tag alone. */
export const lean = <B extends View.ElementBuilder<any, any, any, any>>(builder: B): B =>
  Object.assign(Object.create(Object.getPrototypeOf(builder)), { tag: builder.tag })

const withEntry = (record: Readonly<Record<string, unknown>>, name: string, value: unknown) =>
  record === noFields ? { [name]: value } : { ...record, [name]: value }

/**
 * Makes `type`'s builders quick to chain: their defaults go on its prototype, with `key`, `prop`
 * and `on` as Effect's, on the cheaper copy.
 */
export const quicken = (type: { readonly prototype: View.ElementBuilder<any, any, any, any> }): void => {
  const { on } = type.prototype
  const members: Record<string | symbol, unknown> = {
    ...blank,
    key(this: Fields, key: string) {
      const out = copy(this)
      out.elementKey = key
      return out
    },
    prop(this: Fields, name: string, value: unknown) {
      const out = copy(this)
      out.elementProps = withEntry(this.elementProps, name, value)
      return out
    },
    on(this: Fields, event: string, handler: unknown, options?: View.EventOptions | undefined) {
      // Options, and a part running on the element, go where Effect keeps them.
      if (options !== undefined || this.eventOptions !== noFields || (part !== undefined && (this as any)[part] !== undefined)) {
        return on.call(this as any, event, handler as any, options)
      }
      const out = copy(this)
      out.handlers = withEntry(this.handlers, event, handler)
      return out
    }
  }
  for (const name of Reflect.ownKeys(members)) {
    // Not enumerable: a walk over a builder sees what it holds.
    Object.defineProperty(type.prototype, name, { value: members[name], writable: true, configurable: true })
  }
}

/** `builder` with `options` over its props. An option set to `undefined` takes the prop away. */
export const withProps = <B extends object>(builder: B, options: Readonly<Record<string, unknown>>): B => {
  const props = (builder as Fields).elementProps
  const next: Record<string, unknown> = props === noFields ? { ...options } : { ...props, ...options }
  if (Object.values(options).includes(undefined)) {
    for (const key in options) if (options[key] === undefined) delete next[key]
  }
  const out = copy(builder)
  out.elementProps = next
  return out
}

/** `builder` with `inputs` after the children it holds. */
export const withChildren = <B extends object>(builder: B, inputs: ReadonlyArray<View.Input<any, any>>): B => {
  const content = (builder as Fields).content
  const out = copy(builder)
  out.content = View.children(content === undefined ? inputs : [...content, ...inputs])
  return out
}

const maybeText = (node: View.Node<any, any>): boolean => node._tag === "Text" || node._tag === "Outlet"

/** `withChildren` for an element that takes no text of its own. */
export const withElements = <B extends View.ElementBuilder<any, any, any, any>>(
  builder: B,
  inputs: ReadonlyArray<View.Input<any, any>>,
  vocabulary: Pick<View.Vocabulary, "name" | "textParents">
): B => {
  const out = withChildren(builder, inputs)
  // Text, which is refused, and the slots that watch for some are Effect's to handle.
  return (out.content as ReadonlyArray<View.Node<any, any>>).some(maybeText) ? View.withNoTextContent(builder, inputs, vocabulary) : out
}
