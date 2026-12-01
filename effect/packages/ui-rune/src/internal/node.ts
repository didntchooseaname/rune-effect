import type * as Renderer from "effect/ui/Renderer"

export class RuneNode {
  readonly id: number
  readonly tag: string | undefined
  readonly kind: "element" | "text" | "container"
  parent: RuneNode | undefined = undefined
  prev: RuneNode | undefined = undefined
  next: RuneNode | undefined = undefined
  first: RuneNode | undefined = undefined
  last: RuneNode | undefined = undefined
  events: Renderer.Events | undefined = undefined
  /** The props a form reads (`formProps`), kept for `Rune.Host.formData`. */
  fields: Record<string, unknown> | undefined = undefined
  constructor(id: number, tag: string | undefined, kind: "element" | "text" | "container" = "element") {
    this.id = id
    this.tag = tag
    this.kind = kind
  }
}
