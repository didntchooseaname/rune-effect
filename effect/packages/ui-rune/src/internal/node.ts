import type * as Renderer from "effect/ui/Renderer"

/**
 * An element or a text the host made. It holds what was given to it; the rest are defaults on the
 * prototype, as most nodes never have most of these and each field costs its place in QuickJS.
 */
export class RuneNode {
  declare parent: RuneNode | undefined
  declare prev: RuneNode | undefined
  declare next: RuneNode | undefined
  declare first: RuneNode | undefined
  declare last: RuneNode | undefined
  declare events: Renderer.Events | undefined
  /** The two words of the handler mask Rune last heard (`Transport.events`). */
  declare low: number
  declare high: number
  /** The props a form reads (`formProps`), kept for `Rune.Host.formData`. */
  declare fields: Record<string, unknown> | undefined
  declare hidden: boolean
  readonly id: number
  /** The element's tag, or `undefined` for a text. */
  readonly tag: string | undefined
  constructor(id: number, tag: string | undefined) {
    this.id = id
    this.tag = tag
  }
}

Object.assign(RuneNode.prototype, {
  parent: undefined,
  prev: undefined,
  next: undefined,
  first: undefined,
  last: undefined,
  events: undefined,
  low: 0,
  high: 0,
  fields: undefined,
  hidden: false
})
