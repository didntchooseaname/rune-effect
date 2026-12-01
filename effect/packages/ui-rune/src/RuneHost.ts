import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"
import type * as Component from "effect/ui/Component"
import * as Renderer from "effect/ui/Renderer"
import type * as View from "effect/ui/View"
import { RuneNode } from "./internal/node.ts"
import { answer, events as eventIds, props as propIds, tags as tagIds } from "./internal/protocol.ts"
import { formEntries, formProps, type FormTree } from "./internal/formData.ts"
import { installed, type Transport } from "./internal/transport.ts"
import * as Rune from "./Rune.ts"
import * as RuneCommand from "./RuneCommand.ts"
import * as RuneSubscription from "./RuneSubscription.ts"

export type { Transport } from "./internal/transport.ts"

export const ROOT = 0

const answerOf = (handled: boolean, prevented: boolean) =>
  (handled ? answer.handled : 0) | (prevented ? answer.prevented : 0)

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

export const makeHost = (transport: Transport): {
  readonly host: Renderer.Host<RuneNode>
  readonly root: RuneNode
} => {
  let nextId = ROOT + 1
  const root = new RuneNode(ROOT, "view")
  const nodes = new Map<number, RuneNode>([[ROOT, root]])
  const removed = new Set<RuneNode>()
  const containers = new Set<RuneNode>()

  const add = (n: RuneNode) => {
    nodes.set(n.id, n)
    removed.add(n)
    return n
  }

  const unlink = (n: RuneNode) => {
    const parent = n.parent
    if (parent === undefined) return
    if (n.prev === undefined) parent.first = n.next
    else n.prev.next = n.next
    if (n.next === undefined) parent.last = n.prev
    else n.next.prev = n.prev
    n.parent = n.prev = n.next = undefined
  }

  const forget = (n: RuneNode) => {
    nodes.delete(n.id)
    for (let c = n.first; c !== undefined; c = c.next) forget(c)
  }

  transport.register((id, event, payload) => {
    const n = nodes.get(id)
    const events = n?.events
    if (events === undefined || !has(events.handlers, event)) return 0
    let prevented = events.options[event]?.preventDefault === "always"
    const handled = events.dispatch(event, events.handlers[event]!, payload, (options) => {
      if (options.preventDefault === true) prevented = true
    })
    return answerOf(handled, prevented)
  })

  const setProp = (n: RuneNode, name: string, value: unknown) => {
    if (formProps.has(name)) {
      if (value === undefined) delete n.fields?.[name]
      else (n.fields ??= {})[name] = value
    }
    const id = (propIds as Record<string, number>)[name]
    if (id !== undefined) transport.prop(n.id, id, value)
    else transport.propNamed(n.id, name, value)
  }

  const host: Renderer.Host<RuneNode> = {
    elements: [Rune.name],
    controlled: new Set(["value", "focused"]),
    runsMounts: true,
    hot: true,
    createElement(tag) {
      const id = (tagIds as Record<string, number>)[tag]
      if (id === undefined) throw new Error(`<${tag}> is not a Rune element`)
      const n = add(new RuneNode(nextId++, tag))
      transport.create(n.id, id)
      return n
    },
    createText(text) {
      const n = add(new RuneNode(nextId++, undefined, "text"))
      transport.createText(n.id, text)
      return n
    },
    createContainer() {
      const n = new RuneNode(nextId++, undefined, "container")
      nodes.set(n.id, n)
      containers.add(n)
      transport.createContainer(n.id)
      return n
    },
    setText(n, text) {
      transport.setText(n.id, text)
    },
    setAttr(n, name, value) {
      setProp(n, name, value)
    },
    setProp,
    insertBefore(parent, n, ref) {
      unlink(n)
      const prev = ref === undefined ? parent.last : ref.prev
      n.parent = parent
      n.prev = prev
      n.next = ref
      if (prev === undefined) parent.first = n
      else prev.next = n
      if (ref === undefined) parent.last = n
      else ref.prev = n
      removed.delete(n)
      transport.insert(parent.id, n.id, ref === undefined ? -1 : ref.id)
    },
    remove(n) {
      unlink(n)
      removed.add(n)
      transport.remove(n.id)
    },
    parentOf: (n) => n.parent,
    nextOf: (n) => n.next,
    setEvents(n, handlers, dispatch, options) {
      n.events = { handlers, dispatch, options }
      let mask = 0
      for (const name in handlers) {
        const id = (eventIds as Record<string, number>)[name]
        if (id !== undefined) mask |= 1 << id
      }
      transport.events(n.id, mask)
    },
    commit() {
      for (const n of removed) if (n.parent === undefined) forget(n)
      removed.clear()
      // The renderer makes a new container for each park and never reuses one, so an empty
      // container holds nothing it will ask for again.
      for (const n of containers) {
        if (n.first !== undefined) continue
        containers.delete(n)
        nodes.delete(n.id)
        transport.releaseContainer(n.id)
      }
      transport.commit()
    },
    head(head: { readonly title?: string | undefined } | undefined) {
      if (head?.title !== undefined) transport.title(head.title)
    }
  }
  return { host, root }
}

const makeGlobalEvents = (transport: Transport): RuneSubscription.GlobalEvents => {
  const listeners = new Map<string, Set<(payload: any, preventDefault: () => void) => void>>()
  const last = new Map<string, any>()
  transport.listen((event, payload) => {
    if (event !== "keydown") last.set(event, { ...(payload as object), defaultPrevented: false })
    let prevented = false
    const preventDefault = () => {
      prevented = true
    }
    for (const f of [...(listeners.get(event) ?? [])]) {
      f({ ...(payload as object), defaultPrevented: prevented }, preventDefault)
    }
    return answerOf(false, prevented)
  })
  return {
    listen(event, listener) {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
      return () => void set.delete(listener)
    },
    last: (event) => last.get(event)
  }
}

const runeTree: FormTree<RuneNode> = {
  parent: (n) => n.parent,
  *children(n) {
    for (let c = n.first; c !== undefined; c = c.next) yield c
  },
  tag: (n) => n.tag,
  prop: (n, name) => n.fields?.[name]
}

const makeContext = (transport: Transport): {
  readonly context: Context.Context<Renderer.Renderer | Rune.Host>
  readonly root: RuneNode
} => {
  const { host, root } = makeHost(transport)
  const context = Context.make(Renderer.Renderer, { host }).pipe(
    Context.add(Rune.Host, {
      quit: () => transport.quit(),
      setTitle: (title) => transport.title(title),
      focus: (node) => transport.focus(node.id),
      blur: () => transport.blur(),
      scrollIntoView: (node) => transport.scrollIntoView(node.id),
      measure: (node) => transport.measure(node.id),
      writeClipboard: (text) => transport.copy(text),
      readClipboard: () => transport.paste(),
      openUrl: (url) => transport.openUrl(url),
      announce: (text, assertive) => transport.announce(text, assertive),
      scrollTo: (node, x, y, smooth) => transport.scrollTo(node.id, x, y, smooth),
      formData: (node) => formEntries(runeTree, node)
    }),
    Context.add(RuneSubscription.GlobalEvents, makeGlobalEvents(transport)),
    Context.add(RuneCommand.ReadClipboard, RuneCommand.readClipboardBody)
  )
  return { context, root }
}

const defaultTransport = (): Transport => {
  const t = installed()
  if (t === undefined) {
    throw new Error("@effect/ui-rune: no Rune transport; run the bundle inside rune-effect or pass one")
  }
  return t
}

export interface MountOptions<V extends View.Elements, RF, Events> {
  readonly transport?: Transport | undefined
  readonly key?: string | undefined
  readonly fallback?: ((failure: any, h: View.WithTags<never, {}, V>) => View.Content<never, RF>) | undefined
  readonly query?: Renderer.QueryOptions | undefined
  readonly onEmit?: ((event: Events) => void) | undefined
}

export const layer = (transport?: Transport | undefined): Layer.Layer<Renderer.Renderer | Rune.Host> =>
  Layer.effectContext(Effect.sync(() => makeContext(transport ?? defaultTransport()).context))

/** Mounts `component` for the life of the current Scope and returns its root. */
export const mountEffect = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
  RP = never
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, RP>,
  options?: MountOptions<V, RF, Events> | undefined
): Effect.Effect<Renderer.Root<Model, Msg, Props>, never, Exclude<R | RF | RP, Rune.Host> | Scope.Scope> =>
  Effect.suspend(() => {
    const { context, root } = makeContext(options?.transport ?? defaultTransport())
    const { transport: _, ...mountOptions } = options ?? {}
    return Effect.provideContext(
      Renderer.mount(component as any, props as any, root, { head: true, ...mountOptions } as any),
      context
    )
  }) as any

/** A Layer that keeps `component` mounted while it is alive. */
export const mount = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
  RP = never
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, RP>,
  options?: MountOptions<V, RF, Events> | undefined
): Layer.Layer<never, never, Exclude<R | RF | RP, Rune.Host>> =>
  Layer.effectDiscard(mountEffect(component, props, options)) as any

export const run = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
  RP = never
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, RP>,
  options?: MountOptions<V, RF, Events> | undefined
): Effect.Effect<never, never, Exclude<R | RF | RP, Rune.Host>> =>
  Effect.scoped(Effect.andThen(mountEffect(component, props, options), Effect.never)) as any
