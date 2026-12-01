import type * as Arr from "effect/Array"
import * as Channel from "effect/Channel"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import { flow } from "effect/Function"
import * as Latch from "effect/Latch"
import * as Layer from "effect/Layer"
import * as Socket from "effect/socket/Socket"
import { natives, type Pairs, type WsEvent } from "./internal/native.ts"

export type NetOptions = (
  | { readonly host?: string | undefined; readonly port: number }
  | { readonly path: string }
) & { readonly openTimeout?: Duration.Input | undefined }

const socketError = (reason: Socket.SocketErrorReason) => new Socket.SocketError({ reason })

const encoder = new TextEncoder()

/**
 * A TCP (or Unix domain) socket. Each acquisition of `reader` opens a connection; writes wait
 * for the current one.
 */
export const makeNet = (options: NetOptions): Effect.Effect<Socket.Socket> =>
  Effect.sync(() => {
    natives()
    const target = "path" in options ? { path: options.path } : { host: options.host, port: options.port }
    let current: number | undefined
    const latch = Latch.makeUnsafe(false)

    const reader: Socket.Socket["reader"] = Effect.gen(function*() {
      const n = natives()
      const { id, ready } = yield* Effect.acquireRelease(
        Effect.try({
          try: () => n.net.connect(target),
          catch: (cause) => socketError(new Socket.SocketOpenError({ kind: "Unknown", cause }))
        }),
        ({ id }) =>
          Effect.sync(() => {
            n.stream.close(id)
            if (current === id) {
              current = undefined
              latch.closeUnsafe()
            }
          })
      )
      const open = Effect.tryPromise({
        try: () => ready,
        catch: (cause) => socketError(new Socket.SocketOpenError({ kind: "Unknown", cause }))
      })
      yield* options.openTimeout === undefined ? open : open.pipe(Effect.timeoutOrElse({
        duration: options.openTimeout,
        orElse: () =>
          Effect.fail(socketError(
            new Socket.SocketOpenError({ kind: "Timeout", cause: new Error("Connection timed out") })
          ))
      }))
      current = id
      latch.openUnsafe()
      const pull = Effect.flatMap(
        Effect.tryPromise({
          try: () => n.stream.read(id),
          catch: (cause) => socketError(new Socket.SocketReadError({ cause }))
        }),
        (chunk): Effect.Effect<Arr.NonEmptyReadonlyArray<Uint8Array>, Socket.SocketError> =>
          chunk === undefined
            ? Effect.fail(socketError(new Socket.SocketCloseError({ code: 1000 })))
            : Effect.succeed([chunk])
      )
      return { pull, upgrade: Socket.SocketUpgradeError.unsupported }
    })

    const write = (chunk: Uint8Array | string | Socket.CloseEvent): Effect.Effect<void, Socket.SocketError> =>
      Effect.suspend(() => {
        const id = current
        if (id === undefined) return latch.whenOpen(write(chunk))
        if (Socket.isCloseEvent(chunk)) {
          natives().stream.close(id)
          return Effect.void
        }
        const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk
        return Effect.tryPromise({
          try: () => natives().stream.write(id, bytes),
          catch: (cause) => socketError(new Socket.SocketWriteError({ cause }))
        })
      })

    const writer: Socket.Socket["writer"] = Effect.acquireRelease(
      Effect.succeed({
        write,
        writeAll: (chunks: Arr.NonEmptyReadonlyArray<Uint8Array | string>) =>
          Effect.forEach(chunks, write, { discard: true })
      }),
      () =>
        Effect.sync(() => {
          if (current !== undefined) natives().stream.end(current)
        })
    )
    return Socket.make({ reader, writer })
  })

export const makeNetChannel = <IE = never>(options: NetOptions): Channel.Channel<
  Arr.NonEmptyReadonlyArray<Uint8Array>,
  Socket.SocketError | IE,
  void,
  Arr.NonEmptyReadonlyArray<Uint8Array | string | Socket.CloseEvent>,
  IE
> => Channel.unwrap(Effect.map(makeNet(options), Socket.toChannelWith<IE>()))

export const layerNet: (options: NetOptions) => Layer.Layer<Socket.Socket> = flow(makeNet, Layer.effect(Socket.Socket))

type Listener = (event: Socket.WebSocketEvent) => void

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer
    ? bytes.buffer
    : bytes.slice().buffer

const CONNECTING = 0
const OPEN = 1
const CLOSING = 2
const CLOSED = 3

/** A WHATWG-style WebSocket client over the host natives. */
export class WebSocket implements Socket.WebSocketLike {
  static readonly CONNECTING = CONNECTING
  static readonly OPEN = OPEN
  static readonly CLOSING = CLOSING
  static readonly CLOSED = CLOSED

  readonly url: string
  readyState = CONNECTING
  protocol = ""
  readonly extensions = ""
  readonly bufferedAmount = 0
  binaryType: "arraybuffer" | "uint8array" = "arraybuffer"
  onopen: Listener | null = null
  onmessage: Listener | null = null
  onerror: Listener | null = null
  onclose: Listener | null = null
  readonly #id: number
  readonly #listeners = new Map<string, Array<{ readonly listener: Listener; readonly once: boolean }>>()

  constructor(url: string | URL, protocols?: string | ReadonlyArray<string>, headers?: Readonly<Record<string, string>>) {
    this.url = String(url)
    const list = protocols === undefined ? [] : typeof protocols === "string" ? [protocols] : [...protocols]
    const pairs: Pairs = Object.entries(headers ?? {})
    this.#id = natives().ws.connect(this.url, list, pairs)
    void this.#pump()
  }

  async #pump() {
    const ws = natives().ws
    for (;;) {
      let event: WsEvent | undefined
      try {
        event = await ws.next(this.#id)
      } catch (error) {
        this.#dispatch("error", { type: "error", data: error })
      }
      // The native socket ended without a close event: fail the connection as a browser does.
      event ??= { type: "close", code: 1006, reason: "", wasClean: false }
      switch (event.type) {
        case "open":
          if (this.readyState === CONNECTING) this.readyState = OPEN
          this.protocol = event.protocol
          this.#dispatch("open", { type: "open" })
          break
        case "message": {
          const data = typeof event.data === "string" || this.binaryType === "uint8array"
            ? event.data
            : toArrayBuffer(event.data)
          this.#dispatch("message", { type: "message", data })
          break
        }
        case "error":
          this.#dispatch("error", { type: "error", data: new Error(event.message) })
          break
        case "close":
          this.readyState = CLOSED
          ws.drop(this.#id)
          this.#dispatch("close", { type: "close", code: event.code, reason: event.reason })
          return
      }
    }
  }

  #dispatch(type: string, event: Socket.WebSocketEvent) {
    const handler = (this as unknown as Record<string, Listener | null>)[`on${type}`]
    const entries = this.#listeners.get(type) ?? []
    this.#listeners.set(type, entries.filter((e) => !e.once))
    for (const listener of [...(handler ? [handler] : []), ...entries.map((e) => e.listener)]) {
      try {
        listener.call(this, event)
      } catch (error) {
        console.error(error)
      }
    }
  }

  addEventListener(type: string, listener: Listener, options?: { readonly once?: boolean }): void {
    const entries = this.#listeners.get(type) ?? []
    if (!entries.some((e) => e.listener === listener)) entries.push({ listener, once: options?.once === true })
    this.#listeners.set(type, entries)
  }

  removeEventListener(type: string, listener: Listener): void {
    const entries = this.#listeners.get(type)
    if (entries !== undefined) this.#listeners.set(type, entries.filter((e) => e.listener !== listener))
  }

  send(data: string | ArrayBuffer | ArrayBufferView): void {
    if (this.readyState === CONNECTING) throw new Error("InvalidStateError: the WebSocket is still connecting")
    if (this.readyState !== OPEN) return
    const payload = typeof data === "string"
      ? data
      : data instanceof ArrayBuffer
      ? new Uint8Array(data)
      : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    natives().ws.send(this.#id, payload)
  }

  close(code?: number, reason?: string): void {
    if (this.readyState >= CLOSING) return
    this.readyState = CLOSING
    natives().ws.close(this.#id, code, reason)
  }
}

export const layerWebSocketConstructor: Layer.Layer<Socket.WebSocketConstructor> = Layer.succeed(
  Socket.WebSocketConstructor
)((url, options) => {
  if (options === undefined || typeof options === "string" || Array.isArray(options)) {
    return new WebSocket(url, options)
  }
  const { headers, protocols } = options as Socket.WebSocketClientOptions
  return new WebSocket(url, protocols, headers)
})

export const layerWebSocket: (
  url: string | Effect.Effect<string>,
  options?: {
    readonly openTimeout?: Duration.Input | undefined
    readonly protocols?: string | Array<string> | undefined
    readonly headers?: Readonly<Record<string, string>> | undefined
    readonly highWaterMark?: number | undefined
  } | undefined
) => Layer.Layer<Socket.Socket> = flow(
  Socket.makeWebSocket,
  Layer.effect(Socket.Socket),
  Layer.provide(layerWebSocketConstructor)
)
