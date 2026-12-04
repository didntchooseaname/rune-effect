import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Component from "effect/ui/Component"
import type * as Renderer from "effect/ui/Renderer"
import type * as View from "effect/ui/View"
import { props as propIds, tags as tagIds } from "../internal/protocol.ts"
import type { CallName } from "../internal/protocol.ts"
import { type Op, recording, type Rect } from "../internal/transport.ts"

/** A host service answer that fails with `reason` (`unsupported` is `Unsupported`). */
export { failure } from "../internal/transport.ts"
import type * as Rune from "../Rune.ts"
import * as RuneHost from "../RuneHost.ts"

interface Mirror {
  tag: string | undefined
  text: string | undefined
  props: Map<string, unknown>
  children: Array<number>
  parent: number | undefined
}

const tagNames = Object.fromEntries(Object.entries(tagIds).map(([k, v]) => [v, k]))
const propNames = Object.fromEntries(Object.entries(propIds).map(([k, v]) => [v, k]))

export interface Harness<Model, Msg> {
  readonly root: Renderer.Root<Model, Msg, any>
  readonly ops: ReadonlyArray<Op>
  /** Node id of the element whose `id` style prop is `id`. */
  readonly find: (id: string) => number | undefined
  /** Text content of the element with this `id`. */
  readonly text: (id: string) => string | undefined
  readonly prop: (id: string, name: string) => unknown
  readonly press: (id: string) => Effect.Effect<void>
  readonly input: (id: string, value: string) => Effect.Effect<void>
  readonly submit: (id: string, value: string) => Effect.Effect<void>
  /** A key no element handled; returns the answer bits. */
  readonly key: (payload: Partial<Rune.KeyPayload> & { readonly key: string }) => Effect.Effect<number>
  readonly emit: (event: string, payload: object) => Effect.Effect<number>
  /** Sends an element event (as Rune would) to the node with this node id. */
  readonly emitTo: (node: number, event: string, payload?: object) => Effect.Effect<number>
  readonly setRect: (id: string, rect: Rect) => void
  /** Answers host service `name` with a value, or `failure(...)`; unanswered ones are unsupported. */
  readonly answer: (name: CallName, f: (args: any) => unknown) => void
  /** The service calls the app made, as `[name, args]`. */
  readonly serviceCalls: () => ReadonlyArray<readonly [CallName, unknown]>
  /** Answers `RuneContent` calls, by op, node id and args; a throw rejects the call. */
  readonly answerContent: (answer: (op: string, node: number, args: unknown) => unknown) => void
  readonly settle: Effect.Effect<void>
}

declare const setTimeout: (f: () => void, ms: number) => unknown

const turn = Effect.promise(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))

/**
 * Waits two event loop turns, which runs the flushes, Commands and Subscriptions an event
 * started. It never reads the Clock, so it works under `TestClock`.
 */
export const settle: Effect.Effect<void> = Effect.andThen(turn, turn)

/** Mounts a Rune component on an in-memory transport, for tests without a window. */
export const mount = <Name extends string, Props, Model, Msg, Events, R, V extends View.Elements>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, never>
): Effect.Effect<Harness<Model, Msg>, never, Exclude<R, Rune.Host> | Scope.Scope> =>
  Effect.gen(function*() {
    const rec = recording()
    const root = yield* RuneHost.mountEffect(component, props, { transport: rec.transport })
    yield* settle
    const tree = (): Map<number, Mirror> => {
      const nodes = new Map<number, Mirror>([[0, { tag: "view", text: undefined, props: new Map(), children: [], parent: undefined }]])
      const detach = (id: number) => {
        const n = nodes.get(id)
        const p = n?.parent === undefined ? undefined : nodes.get(n.parent)
        if (p !== undefined) p.children = p.children.filter((c) => c !== id)
        if (n !== undefined) n.parent = undefined
      }
      for (const [op, ...a] of rec.ops) {
        const id = a[0] as number
        if (op === "create") nodes.set(id, { tag: tagNames[a[1] as number], text: undefined, props: new Map(), children: [], parent: undefined })
        else if (op === "createText") nodes.set(id, { tag: undefined, text: a[1] as string, props: new Map(), children: [], parent: undefined })
        else if (op === "setText") nodes.get(id)!.text = a[1] as string
        else if (op === "prop" || op === "live") nodes.get(id)?.props.set(propNames[a[1] as number]!, a[2])
        else if (op === "propNamed") nodes.get(id)?.props.set(a[1] as string, a[2])
        else if (op === "remove") detach(id)
        else if (op === "insert") {
          const [parent, child, before] = a as [number, number, number]
          detach(child)
          const p = nodes.get(parent)!
          const at = before === -1 ? -1 : p.children.indexOf(before)
          if (at === -1) p.children.push(child)
          else p.children.splice(at, 0, child)
          nodes.get(child)!.parent = parent
        }
      }
      return nodes
    }
    const reachable = (nodes: Map<number, Mirror>, id: number): boolean => {
      for (let n = nodes.get(id); n !== undefined; n = n.parent === undefined ? undefined : nodes.get(n.parent)) {
        if (n.parent === undefined) return n === nodes.get(0)
      }
      return false
    }
    const find = (key: string) => {
      const nodes = tree()
      for (const [id, n] of nodes) if (n.props.get("id") === key && reachable(nodes, id)) return id
      return undefined
    }
    const textOf = (nodes: Map<number, Mirror>, id: number): string => {
      const n = nodes.get(id)!
      return n.text ?? n.children.map((c) => textOf(nodes, c)).join("")
    }
    const send = (key: string, event: string, payload: object = {}) =>
      Effect.andThen(
        Effect.sync(() => {
          const id = find(key)
          if (id === undefined) throw new Error(`no element with id "${key}"`)
          rec.send(id, event, payload)
        }),
        settle
      )
    const harness: Harness<Model, Msg> = {
      root,
      ops: rec.ops,
      find,
      text: (key) => {
        const id = find(key)
        return id === undefined ? undefined : textOf(tree(), id)
      },
      prop: (key, name) => {
        const id = find(key)
        return id === undefined ? undefined : tree().get(id)!.props.get(name)
      },
      press: (key) => send(key, "press"),
      input: (key, value) => send(key, "input", { value }),
      submit: (key, value) => send(key, "submit", { value }),
      key: (payload) =>
        Effect.tap(
          Effect.sync(() =>
            rec.emit("keydown", {
              shift: false,
              ctrl: false,
              alt: false,
              meta: false,
              mod: false,
              repeat: false,
              editable: false,
              ...payload
            })
          ),
          () => settle
        ),
      emit: (event, payload) => Effect.tap(Effect.sync(() => rec.emit(event, payload)), () => settle),
      emitTo: (node, event, payload = {}) => Effect.tap(Effect.sync(() => rec.send(node, event, payload)), () => settle),
      setRect: (key, rect) => {
        const id = find(key)
        if (id !== undefined) rec.setRect(id, rect)
      },
      answer: rec.answer,
      serviceCalls: () =>
        rec.ops.filter((op) => op[0] === "call").map((op) => [op[1] as CallName, op[2]] as const),
      answerContent: rec.setContent,
      settle
    }
    return harness
  })
