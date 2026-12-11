import { type CallName, calls } from "./protocol.ts"

export interface Transport {
  create(id: number, tag: number): void
  createText(id: number, text: string): void
  setText(id: number, text: string): void
  prop(id: number, prop: number, value: unknown): void
  /** Sets a live prop (`liveProps`): once bound it moves without a rebuild. */
  live(id: number, prop: number, value: unknown): void
  propNamed(id: number, name: string, value: unknown): void
  /**
   * `mask` is the sum of `2 ** id` over the element's event ids under 53, `high` the sum of
   * `2 ** (id - 53)` over the rest, sent only when there are any.
   */
  events(id: number, mask: number, high?: number): void
  insert(parent: number, id: number, before: number): void
  remove(id: number): void
  commit(): void
  register(dispatch: (id: number, event: string, payload: unknown) => number): void
  quit(): void
  title(title: string): void
  focus(id: number): void
  blur(): void
  scrollIntoView(id: number): void
  measure(id: number): Promise<Rect | undefined>
  copy(text: string): void
  /** The clipboard's text, `""` when it holds none; rejects when it can't be read. */
  paste(): Promise<string>
  openUrl(url: string): void
  announce(text: string, assertive: boolean): void
  listen(listener: (event: string, payload: unknown) => number): void
  scrollTo(id: number, x: number, y: number, smooth: boolean): void
  /** Asks the element to scroll, take focus or select: `action` names it, `arg` holds its options. */
  act(id: number, action: string, arg: unknown): void
  /**
   * Scrolls the virtual list `id` to item `index` (its end for -1), placed by `align` (`start`,
   * `center`, `end` or `nearest`), whether or not that item is drawn; `offset` shifts the span
   * `align` places, in points (0 when left out).
   */
  scrollToItem(id: number, index: number, align: string, smooth: boolean, offset?: number): void
  /** Asks a host service (`calls` in the protocol); answers `{ ok }` or `{ error, message }`. */
  call(op: number, args: unknown): Promise<unknown>
  /** A content call (`RuneContent`) about node `id`, or none with -1; rejects with why it failed. */
  content(op: string, id: number, args: unknown): Promise<unknown>
}

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const installed = (): Transport | undefined => (globalThis as { __rune?: Transport }).__rune

/** Makes `transport` the one `installed` returns, as rune-effect's QuickJS host does natively. */
export const install = (transport: Transport): void => {
  ;(globalThis as { __rune?: Transport }).__rune = transport
}

export type Op = readonly [name: keyof Transport, ...args: ReadonlyArray<unknown>]

/** A service answer that fails; plain values succeed. */
export const failure = (error: "unsupported" | "denied" | "failed", message: string) => ({ "~failure": { error, message } })

/** The wire form of a fake answer. */
export const answerOf = (answer: unknown): unknown => {
  const failed = (answer as { readonly "~failure"?: unknown } | undefined)?.["~failure"]
  return failed === undefined ? { ok: answer } : failed
}

const callNames = Object.fromEntries(Object.entries(calls).map(([k, v]) => [v, k])) as Record<number, CallName>

export const recording = () => {
  const ops: Array<Op> = []
  let dispatch: ((id: number, event: string, payload: unknown) => number) | undefined
  let global: ((event: string, payload: unknown) => number) | undefined
  const rects = new Map<number, Rect>()
  let clipboard = ""
  let clipboardFailure: string | undefined
  const answers = new Map<CallName, (args: any) => unknown>()
  let contentAnswer: (op: string, id: number, args: unknown) => unknown = () => undefined
  const record = (name: keyof Transport) => (...args: ReadonlyArray<unknown>) => {
    ops.push([name, ...args])
  }
  const transport: Transport = {
    create: record("create"),
    createText: record("createText"),
    setText: record("setText"),
    prop: record("prop"),
    live: record("live"),
    propNamed: record("propNamed"),
    events: record("events"),
    insert: record("insert"),
    remove: record("remove"),
    commit: record("commit"),
    register(f) {
      dispatch = f
    },
    quit: record("quit"),
    title: record("title"),
    focus: record("focus"),
    blur: record("blur"),
    scrollIntoView: record("scrollIntoView"),
    measure(id) {
      ops.push(["measure", id])
      return Promise.resolve(rects.get(id))
    },
    copy(text) {
      ops.push(["copy", text])
      clipboard = text
    },
    paste() {
      ops.push(["paste"])
      return clipboardFailure === undefined ? Promise.resolve(clipboard) : Promise.reject(new Error(clipboardFailure))
    },
    openUrl: record("openUrl"),
    announce: record("announce"),
    listen(f) {
      global = f
    },
    scrollTo: record("scrollTo"),
    act: record("act"),
    scrollToItem: record("scrollToItem"),
    call(op, args) {
      const name = callNames[op]!
      ops.push(["call", name, args])
      const answer = answers.get(name)
      if (answer === undefined) return Promise.resolve({ error: "unsupported", message: `no answer for ${name}` })
      try {
        return Promise.resolve(answerOf(answer(args)))
      } catch (e) {
        return Promise.resolve({ error: "failed", message: e instanceof Error ? e.message : String(e) })
      }
    },
    content(op, id, args) {
      ops.push(["content", op, id, args])
      try {
        return Promise.resolve(contentAnswer(op, id, args))
      } catch (error) {
        return Promise.reject(error)
      }
    }
  }
  return {
    transport,
    ops,
    send: (id: number, event: string, payload: unknown = {}): number => dispatch?.(id, event, payload) ?? 0,
    emit: (event: string, payload: unknown = {}): number => global?.(event, payload) ?? 0,
    setRect: (id: number, rect: Rect) => void rects.set(id, rect),
    /** Answers the service call `name` (a value, or `failure(...)`); unanswered calls are unsupported. */
    answer: (name: CallName, f: (args: any) => unknown) => void answers.set(name, f),
    /** Sets what the clipboard holds, or with `{ failure }` makes reading it fail. */
    setClipboard: (content: string | { readonly failure: string }) => {
      if (typeof content === "string") {
        clipboard = content
        clipboardFailure = undefined
      } else clipboardFailure = content.failure
    },
    /** Answers content calls; a throw rejects the call. */
    setContent: (f: (op: string, id: number, args: unknown) => unknown) => {
      contentAnswer = f
    }
  }
}
