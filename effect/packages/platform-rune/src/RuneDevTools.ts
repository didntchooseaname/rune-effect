import * as Layer from "effect/Layer"
import * as MessageLog from "effect/ui/MessageLog"
import * as RuneSocket from "./RuneSocket.ts"

declare const process: { readonly env: { readonly NODE_ENV?: string | undefined } }

export interface Options {
  /** The `effect-ui-devtools` server, `http://127.0.0.1:4774` by default. */
  readonly server?: string | undefined
  /** Entries kept for a server that connects later (1,000 by default). */
  readonly size?: number | undefined
  readonly maxEntryBytes?: number | undefined
}

const logUrl = (server: string) => `${server.replace(/^http/, "ws").replace(/\/+$/, "")}/log`

/**
 * Streams the app's message log to an `effect-ui-devtools` server as a native, read-only
 * session. A missing server is retried with backoff.
 */
export const layer = (options?: Options): Layer.Layer<never> =>
  MessageLog.socket(logUrl(options?.server ?? "http://127.0.0.1:4774"), {
    host: "native",
    buffer: options?.size,
    maxEntryBytes: options?.maxEntryBytes
  }).pipe(Layer.provide(RuneSocket.layerWebSocketConstructor))

/** `layer` in development bundles, nothing in production ones (the bundler drops it). */
export const layerDev = (options?: Options): Layer.Layer<never> =>
  process.env.NODE_ENV === "production" ? Layer.empty : layer(options)
