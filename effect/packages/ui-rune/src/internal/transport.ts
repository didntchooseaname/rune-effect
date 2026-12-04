export interface Transport {
  create(id: number, tag: number): void
  createText(id: number, text: string): void
  setText(id: number, text: string): void
  prop(id: number, prop: number, value: unknown): void
  propNamed(id: number, name: string, value: unknown): void
  events(id: number, mask: number): void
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

export const recording = () => {
  const ops: Array<Op> = []
  let dispatch: ((id: number, event: string, payload: unknown) => number) | undefined
  let global: ((event: string, payload: unknown) => number) | undefined
  const rects = new Map<number, Rect>()
  let clipboard = ""
  let clipboardFailure: string | undefined
  let answer: (op: string, id: number, args: unknown) => unknown = () => undefined
  const record = (name: keyof Transport) => (...args: ReadonlyArray<unknown>) => {
    ops.push([name, ...args])
  }
  const transport: Transport = {
    create: record("create"),
    createText: record("createText"),
    setText: record("setText"),
    prop: record("prop"),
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
    content(op, id, args) {
      ops.push(["content", op, id, args])
      try {
        return Promise.resolve(answer(op, id, args))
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
    /** Sets what the clipboard holds, or with `{ failure }` makes reading it fail. */
    setClipboard: (content: string | { readonly failure: string }) => {
      if (typeof content === "string") {
        clipboard = content
        clipboardFailure = undefined
      } else clipboardFailure = content.failure
    },
    /** Answers content calls; a throw rejects the call. */
    setContent: (f: (op: string, id: number, args: unknown) => unknown) => {
      answer = f
    }
  }
}
