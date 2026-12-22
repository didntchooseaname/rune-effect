import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import type * as AsyncResult from "effect/reactivity/AsyncResult"
import type * as Scope from "effect/Scope"
import type * as Component from "effect/ui/Component"
import * as Renderer from "effect/ui/Renderer"
import type * as View from "effect/ui/View"
import { RuneNode } from "./internal/node.ts"
import { answer, calls, events as eventIds, liveProps, props as propIds, tags as tagIds } from "./internal/protocol.ts"
import { formEntries, formInvalid, formProps, type FormTree, localProps } from "./internal/formData.ts"
import { type Fanout, type Session, sessionOf } from "./internal/session.ts"
import { provideServices } from "./internal/services.ts"
import { installed, type Transport } from "./internal/transport.ts"
import * as Rune from "./Rune.ts"
import * as RuneCommand from "./RuneCommand.ts"
import * as RuneSubscription from "./RuneSubscription.ts"

export type { Transport } from "./internal/transport.ts"

export const ROOT = 0

const answerOf = (handled: boolean, prevented: boolean) =>
  (handled ? answer.handled : 0) | (prevented ? answer.prevented : 0)

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

const dispatchTo = (n: RuneNode, event: string, payload: unknown): number => {
  const events = n.events
  if (events === undefined || !has(events.handlers, event)) return 0
  let prevented = events.options[event]?.preventDefault === "always"
  const handled = events.dispatch(event, events.handlers[event]!, payload, (options) => {
    if (options.preventDefault === true) prevented = true
  })
  return answerOf(handled, prevented)
}

const session = (transport: Transport): Session => sessionOf(transport, dispatchTo)

/** Forgets the nodes events reach at `n` and under it. */
const forget = (n: RuneNode, nodes: Session["nodes"]): void => {
  if (n.events !== undefined) nodes.delete(n.id)
  for (let c = n.first; c !== undefined; c = c.next) forget(c, nodes)
}

// What `setProp` does with a prop, found in one lookup: its id in the low bits, and flags over them.
const ID = 0xffff
const FIRST_FLAG = 1 << 16
const LIVE = FIRST_FLAG
const FORM = 1 << 17
const LOCAL = 1 << 18
const HIDDEN = 1 << 19

const propWire: Record<string, number | undefined> = Object.create(null)
for (const name of new Set([...Object.keys(propIds), ...localProps])) {
  const id = (propIds as Record<string, number>)[name] ?? 0
  propWire[name] = id |
    (liveProps.has(id) ? LIVE : 0) |
    (formProps.has(name) ? FORM : 0) |
    (localProps.has(name) ? LOCAL : 0) |
    (name === "hidden" ? HIDDEN : 0)
}

/**
 * What an event adds to its element's handler mask. Powers of two to add rather than bits to set, as
 * ids pass 31 and numbers stay exact to 2^53; ids from 53 go in a second word, marked by the sign.
 */
const eventBits: Record<string, number | undefined> = Object.create(null)
for (const [name, id] of Object.entries(eventIds)) eventBits[name] = id < 53 ? 2 ** id : -(2 ** (id - 53))

/** A host drawing into `root`: the main window's root, or a `window` node of its own. */
export const makeHost = (transport: Transport, top?: RuneNode | undefined): {
  readonly host: Renderer.Host<RuneNode>
  readonly root: RuneNode
} => {
  const { newId, nodes } = session(transport)
  const root = top ?? nodes.get(ROOT) ?? new RuneNode(ROOT, "view")
  nodes.set(root.id, root)
  // What the next commit forgets if it is off the tree by then: nodes taken out, and new ones that
  // got handlers before their place.
  let loose: Array<RuneNode> = []

  const unlink = (n: RuneNode) => {
    const parent = n.parent
    if (parent === undefined) return
    if (n.prev === undefined) parent.first = n.next
    else n.prev.next = n.next
    if (n.next === undefined) parent.last = n.prev
    else n.next.prev = n.prev
    n.parent = n.prev = n.next = undefined
  }

  const setProp = (n: RuneNode, name: string, value: unknown) => {
    const wire = propWire[name]
    if (wire === undefined) {
      transport.propNamed(n.id, name, value)
      return
    }
    if (wire >= FIRST_FLAG) {
      if (wire & HIDDEN) n.hidden = value === true
      if (wire & FORM) {
        if (value !== undefined) (n.fields ??= {})[name] = value
        else if (n.fields !== undefined) delete n.fields[name]
      }
      if (wire & LOCAL) return
      if (wire & LIVE) {
        transport.live(n.id, wire & ID, value)
        return
      }
    }
    transport.prop(n.id, wire & ID, value)
  }

  const host: Renderer.Host<RuneNode> = {
    elements: [Rune.name],
    controlled: new Set(["value", "focused"]),
    runsMounts: true,
    hot: true,
    createElement(tag) {
      const id = (tagIds as Record<string, number>)[tag]
      if (id === undefined) throw new Error(`<${tag}> is not a Rune element`)
      const n = new RuneNode(newId(), tag)
      transport.create(n.id, id)
      return n
    },
    createText(text) {
      const n = new RuneNode(newId(), undefined)
      transport.createText(n.id, text)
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
      transport.insert(parent.id, n.id, ref === undefined ? -1 : ref.id)
    },
    remove(n) {
      unlink(n)
      loose.push(n)
      transport.remove(n.id)
    },
    parentOf: (n) => n.parent,
    visible(n) {
      for (let at: RuneNode | undefined = n; at !== undefined; at = at.parent) {
        if (at.hidden) return false
        if (at === root) return true
      }
      return false
    },
    nextOf: (n) => n.next,
    setEvents(n, handlers, dispatch, options) {
      if (n.events === undefined) {
        nodes.set(n.id, n)
        if (n.parent === undefined) loose.push(n)
      }
      n.events = { handlers, dispatch, options }
      let low = 0
      let high = 0
      for (const name in handlers) {
        const bit = eventBits[name]
        if (bit === undefined) continue
        if (bit > 0) low += bit
        else high -= bit
      }
      // A view makes its handlers anew each time it is built; the events they answer rarely change.
      if (low === n.low && high === n.high) return
      n.low = low
      n.high = high
      if (high === 0) transport.events(n.id, low)
      else transport.events(n.id, low, high)
    },
    commit() {
      if (loose.length > 0) {
        for (const n of loose) {
          let top = n
          while (top.parent !== undefined) top = top.parent
          if (top !== root) forget(top, nodes)
        }
        loose = []
      }
      transport.commit()
    },
    head(head: { readonly title?: string | undefined } | undefined) {
      if (head?.title !== undefined) transport.title(head.title)
    }
  }
  return { host, root }
}

/**
 * The window-level events a root hears: all of them in the main window's root, and in a window
 * of its own those of that window and of the app.
 */
const globalEvents = (events: Fanout, window: string | undefined): RuneSubscription.GlobalEvents => {
  const mine = (payload: any) => window === undefined || payload?.window === undefined || payload.window === window
  return {
    listen: (event, listener) =>
      events.listen(event, (payload, preventDefault) => {
        if (mine(payload)) listener(payload, preventDefault)
      }),
    last: (event) => {
      const payload = events.last(event)
      return payload !== undefined && mine(payload) ? payload : undefined
    }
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

const makeContext = (transport: Transport, window?: { readonly key: string; readonly node: RuneNode } | undefined): {
  readonly context: Context.Context<Renderer.Renderer | Rune.Host>
  readonly root: RuneNode
} => {
  const { host, root } = makeHost(transport, window?.node)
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
      scrollToItem: (node, index, align, smooth, offset) =>
        offset === undefined || offset === 0
          ? transport.scrollToItem(node.id, index, align, smooth)
          : transport.scrollToItem(node.id, index, align, smooth, offset),
      formData: (node) => formEntries(runeTree, node),
      formInvalid: (node, marked) => formInvalid(runeTree, node, marked),
      act: (node, act) =>
        transport.act(
          node.id,
          act._tag,
          act._tag === "scrollPage" ? act.pages : act._tag === "selectText" ? [act.start, act.end] : act
        ),
      call: (op, args) => transport.call((calls as Record<string, number>)[op] ?? -1, args),
      window: window?.key ?? "main",
      content: (op, node, args) => transport.content(op, node?.id ?? -1, args)
    }),
    Context.add(RuneSubscription.GlobalEvents, globalEvents(session(transport).events, window?.key)),
    Context.add(RuneCommand.ReadClipboard, RuneCommand.readClipboardBody),
    provideServices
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
  readonly fallback?:
    | ((
      failure: AsyncResult.Failure<never, unknown>,
      h: View.WithTags<never, {}, V>
    ) => View.Content<never, RF>)
    | undefined
  readonly query?: Renderer.QueryOptions | undefined
  readonly onEmit?: ((event: Events) => void) | undefined
  readonly head?: boolean | undefined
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

export interface WindowMountOptions<V extends View.Elements, RF, Events> extends MountOptions<V, RF, Events> {
  /** The window's key (`main` names the app's first window) and options. */
  readonly window: Rune.WindowOptions & { readonly key: string }
}

/**
 * Opens a window of its own and mounts `component` in it for the life of the current Scope:
 * closing the Scope closes the window. Its `window` events (`RuneWindow.onEvent`) and keys reach
 * this root's Subscriptions.
 */
export const mountWindowEffect = <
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
  options: WindowMountOptions<V, RF, Events>
): Effect.Effect<Renderer.Root<Model, Msg, Props>, never, Exclude<R | RF | RP, Rune.Host> | Scope.Scope> =>
  Effect.suspend(() => {
    const transport = options.transport ?? defaultTransport()
    const { events, newId, nodes } = session(transport)
    const { key, ...windowOptions } = options.window
    const node = new RuneNode(newId(), "window")
    nodes.set(node.id, node)
    transport.create(node.id, tagIds.window)
    transport.prop(node.id, propIds.id, key)
    transport.prop(node.id, propIds.window, windowOptions)
    node.events = {
      handlers: { window: true },
      options: {},
      dispatch: (_event: string, _handler: unknown, payload: unknown, onMessage?: (options: { preventDefault?: boolean | "always" }) => void) => {
        const bits = events.fire("window", payload)
        if (bits & answer.prevented) onMessage?.({ preventDefault: true })
        return true
      }
    } as unknown as RuneNode["events"]
    transport.events(node.id, 1 << eventIds.window)
    transport.insert(ROOT, node.id, -1)
    transport.commit()
    const { context, root } = makeContext(transport, { key, node })
    const { transport: _, window: __, ...mountOptions } = options
    return Effect.provideContext(
      Effect.tap(
        Renderer.mount(component as any, props as any, root, mountOptions as any),
        () =>
          Effect.addFinalizer(() =>
            Effect.sync(() => {
              forget(node, nodes)
              transport.remove(node.id)
              transport.commit()
            })
          )
      ),
      context
    )
  }) as any

/** A Layer that keeps `component` mounted in a window of its own while it is alive. */
export const mountWindow = <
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
  options: WindowMountOptions<V, RF, Events>
): Layer.Layer<never, never, Exclude<R | RF | RP, Rune.Host>> =>
  Layer.effectDiscard(mountWindowEffect(component, props, options)) as any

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
