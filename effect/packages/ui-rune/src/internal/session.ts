import { RuneNode } from "./node.ts"
import { answer } from "./protocol.ts"
import type { Transport } from "./transport.ts"

export type Listener = (payload: any, preventDefault: () => void) => void

/** Window-level events by name, fanned out to listeners; state events remember their last payload. */
export class Fanout {
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly lastOf = new Map<string, any>()
  private readonly remembers: (event: string) => boolean
  constructor(remembers: (event: string) => boolean) {
    this.remembers = remembers
  }

  listen(event: string, listener: Listener): () => void {
    const set = this.listeners.get(event) ?? new Set()
    set.add(listener)
    this.listeners.set(event, set)
    return () => void set.delete(listener)
  }

  last(event: string): any {
    return this.lastOf.get(event)
  }

  /** Sends `payload` to `event`'s listeners; returns the answer bits. */
  fire(event: string, payload: unknown): number {
    if (this.remembers(event)) this.lastOf.set(event, { ...(payload as object), defaultPrevented: false })
    let prevented = false
    const preventDefault = () => {
      prevented = true
    }
    for (const f of [...(this.listeners.get(event) ?? [])]) {
      f({ ...(payload as object), defaultPrevented: prevented }, preventDefault)
    }
    return prevented ? answer.prevented : 0
  }
}

/** Events that carry a state, so a listener that starts late hears the current one. */
const stateEvents: ReadonlySet<string> = new Set([
  "resize",
  "appearance",
  "reducedmotion",
  "keyboard",
  "system",
  "displays",
  "edrheadroom"
])

/**
 * What every root mounted on one transport shares: node ids, the nodes events reach, and the
 * window-level events. The main window's root is node 0; a window of its own gets a `window`
 * node.
 */
export interface Session {
  readonly transport: Transport
  readonly nodes: Map<number, RuneNode>
  readonly events: Fanout
  readonly newId: () => number
}

const sessions = new WeakMap<Transport, Session>()

export type Dispatch = (node: RuneNode, event: string, payload: unknown) => number

export const sessionOf = (transport: Transport, dispatch: Dispatch): Session => {
  const known = sessions.get(transport)
  if (known !== undefined) return known
  let next = 1
  const session: Session = {
    transport,
    nodes: new Map(),
    events: new Fanout((event) => stateEvents.has(event)),
    newId: () => next++
  }
  transport.register((id, event, payload) => {
    const node = session.nodes.get(id)
    return node === undefined ? 0 : dispatch(node, event, payload)
  })
  transport.listen((event, payload) => session.events.fire(event, payload))
  sessions.set(transport, session)
  return session
}
