import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import type * as FileSystem from "effect/FileSystem"
import * as Cookies from "effect/http/Cookies"
import * as Etag from "effect/http/Etag"
import type { HttpClient } from "effect/http/HttpClient"
import * as HttpEffect from "effect/http/HttpEffect"
import type * as Middleware from "effect/http/HttpMiddleware"
import type * as HttpPlatform from "effect/http/HttpPlatform"
import * as HttpServer from "effect/http/HttpServer"
import { HttpServerError, ResponseError, ServeError } from "effect/http/HttpServerError"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as Response from "effect/http/HttpServerResponse"
import type { HttpServerResponse } from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as NetAddress from "effect/net/NetAddress"
import type * as Path from "effect/Path"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import { natives, type Pairs, type ServerRequestEvent } from "./internal/native.ts"
import { Exchange, RuneServerRequest } from "./internal/serverRequest.ts"
import * as RuneHttpClient from "./RuneHttpClient.ts"
import * as RuneHttpPlatform from "./RuneHttpPlatform.ts"
import * as RuneServices from "./RuneServices.ts"

export interface Options {
  /** All interfaces when omitted (IPv6 and IPv4 where the OS allows), as Node. */
  readonly host?: string | undefined
  /** An ephemeral port when omitted. */
  readonly port?: number | undefined
  /** A Unix domain socket instead of TCP. */
  readonly path?: string | undefined
  /** Close the server only when the serve scope's handlers are interrupted. */
  readonly disablePreemptiveShutdown?: boolean | undefined
  /** How long a closing server waits for requests in flight (20 seconds by default). */
  readonly gracefulShutdownTimeout?: Duration.Input | undefined
}

const encoder = new TextEncoder()

const serveError = (cause: unknown) => new ServeError({ cause })

/**
 * An HTTP/1.1 server on a host thread. Closing its scope stops accepting connections and
 * waits for the requests in flight.
 */
export const make = Effect.fnUntraced(function*(options: Options = {}) {
  const server = natives().server
  const { id, ready } = yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        server.listen(options.path !== undefined ? { path: options.path } : { host: options.host, port: options.port }),
      catch: serveError
    }),
    ({ id }) => Effect.sync(() => server.drop(id))
  )
  const bound = yield* Effect.tryPromise({ try: () => ready, catch: serveError })
  const address: NetAddress.SocketAddress = "path" in bound
    ? NetAddress.unixPathAddress(bound.path)
    : yield* Effect.fromResult(NetAddress.inetAddressFromIpString(bound.address, bound.port)).pipe(
      Effect.mapError(serveError)
    )

  const shutdown = yield* Effect.cached(Effect.promise(() => server.close(id)))
  const preemptiveShutdown = options.disablePreemptiveShutdown ?
    Effect.void :
    Effect.timeoutOrElse(shutdown, {
      duration: options.gracefulShutdownTimeout ?? Duration.seconds(20),
      orElse: () => Effect.void
    })

  let handler: ((event: ServerRequestEvent) => void) | undefined
  // Answers 503, as Node does, while no `serve` is attached.
  const unavailable = (event: ServerRequestEvent) => {
    const exchange = new Exchange(id, event)
    const headers: Pairs = [["cache-control", "no-store"], ["retry-after", "1"]]
    const body = event.method === "HEAD" ? undefined : encoder.encode("service unavailable")
    exchange.respond(503, undefined, headers, body, false).done.catch(() => {})
    exchange.discard()
  }
  let pumping = true
  const pump = async () => {
    while (pumping) {
      const event = await server.next(id).catch(() => undefined)
      if (event === undefined) return
      ;(handler ?? unavailable)(event)
    }
  }
  yield* Effect.acquireRelease(
    Effect.sync(() => void pump()),
    () =>
      Effect.ensuring(
        shutdown,
        Effect.sync(() => {
          pumping = false
        })
      )
  )

  return HttpServer.make({
    address,
    serve: Effect.fnUntraced(function*(httpApp, middleware) {
      const serveScope = yield* Effect.scope
      const scope = Scope.forkUnsafe(serveScope, "parallel")
      const handle = yield* makeHandler(id, httpApp, { middleware: middleware as any, scope })
      yield* Scope.addFinalizerExit(serveScope, () =>
        Effect.ensuring(
          preemptiveShutdown,
          Effect.sync(() => {
            if (handler === handle) handler = undefined
          })
        ))
      handler = handle
    })
  })
})

const makeHandler = <R, E>(
  server: number,
  httpEffect: Effect.Effect<HttpServerResponse, E, R>,
  options: {
    readonly scope: Scope.Scope
    readonly middleware?: Middleware.HttpMiddleware | undefined
  }
): Effect.Effect<(event: ServerRequestEvent) => void, never, Exclude<R, HttpServerRequest | Scope.Scope>> => {
  const handled = HttpEffect.toHandled(httpEffect, handleResponse, options.middleware)
  return Effect.withFiber((parent) => {
    const services = parent.context
    return Effect.succeed((event: ServerRequestEvent) => {
      const exchange = new Exchange(server, event)
      const context = Context.add(services, HttpServerRequest, new RuneServerRequest(exchange))
      const fiber = Fiber.runIn(Effect.runForkWith(context as Context.Context<any>)(handled), options.scope)
      // An interrupted handler still owes the connection an answer.
      fiber.addObserver(() => exchange.release())
    })
  })
}

const responseError = (request: HttpServerRequest, response: HttpServerResponse, description: string, cause?: unknown) =>
  new HttpServerError({ reason: new ResponseError({ request, response, description, cause }) })

const headerPairs = (response: HttpServerResponse): Array<readonly [string, string]> => {
  const omitLength = response.status === 204 || response.status === 205
  const pairs: Array<readonly [string, string]> = []
  for (const [k, v] of Object.entries(response.headers)) {
    if (!(omitLength && k === "content-length")) pairs.push([k, v])
  }
  if (!Cookies.isEmpty(response.cookies)) {
    for (const cookie of Cookies.toSetCookieHeaders(response.cookies)) pairs.push(["set-cookie", cookie])
  }
  return pairs
}

const handleResponse = (
  request: HttpServerRequest,
  response: HttpServerResponse
): Effect.Effect<unknown, HttpServerError> =>
  Effect.suspend(() => {
    const exchange = request.source
    if (!(exchange instanceof Exchange) || exchange.responded) return Effect.void
    const headers = headerPairs(response)
    const status = response.status
    const send = (bytes: Uint8Array) => {
      const { done } = exchange.respond(status, response.statusText, headers, bytes, false)
      exchange.discard()
      return Effect.tryPromise({
        try: () => done,
        catch: (cause) => responseError(request, response, "Error writing the response", cause)
      })
    }
    if (status < 200 || status > 599) {
      return Effect.andThen(
        send(new Uint8Array(0)),
        Effect.fail(responseError(request, response, `Invalid final response status: ${status}`))
      )
    }
    const body = response.body
    const bodiless = request.method === "HEAD" || Response.omitsBody(response)
    if (bodiless) return send(new Uint8Array(0))
    switch (body._tag) {
      case "Empty":
        return send(new Uint8Array(0))
      case "Uint8Array":
        return send(body.body)
      case "Raw":
        if (typeof body.body === "string") return send(encoder.encode(body.body))
        if (body.body instanceof Uint8Array) return send(body.body)
        return Effect.andThen(
          send(new Uint8Array(0)),
          Effect.fail(responseError(request, response, "Raw bodies must be a string or a Uint8Array"))
        )
      case "FormData":
        return Effect.andThen(
          send(new Uint8Array(0)),
          Effect.fail(responseError(request, response, "FormData bodies are not supported by the Rune HTTP server"))
        )
      case "Stream": {
        if (bodiless) return send(new Uint8Array(0))
        return writeStream(exchange, request, response, headers, body.stream)
      }
    }
  })

const writeStream = (
  exchange: Exchange,
  request: HttpServerRequest,
  response: HttpServerResponse,
  headers: Pairs,
  body: Stream.Stream<Uint8Array, unknown>
): Effect.Effect<void, HttpServerError> => {
  const streams = natives().stream
  const { done, stream } = exchange.respond(response.status, response.statusText, headers, undefined, true)
  const id = stream!
  const failed = (cause: unknown) => responseError(request, response, "Error writing the response body", cause)
  return body.pipe(
    Stream.orDie,
    Stream.runForEach((chunk) => Effect.tryPromise({ try: () => streams.write(id, chunk), catch: failed })),
    Effect.andThen(Effect.sync(() => streams.end(id))),
    Effect.andThen(Effect.tryPromise({ try: () => done, catch: failed })),
    Effect.onExit(() =>
      Effect.sync(() => {
        // Closing a stream that never ended makes the host drop the connection mid-body.
        streams.close(id)
        exchange.discard()
      })
    ),
    Effect.tapCause((cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("response stream failed", cause)
    )
  )
}

export const layerServer: (options?: Options) => Layer.Layer<HttpServer.HttpServer, ServeError> = (options) =>
  Layer.effect(HttpServer.HttpServer)(make(options))

/** The services `HttpServerResponse.file` and friends need, with the platform's own. */
export const layerHttpServices: Layer.Layer<
  RuneServices.RuneServices | HttpPlatform.HttpPlatform | Etag.Generator
> = Layer.mergeAll(RuneHttpPlatform.layer, Etag.layerWeak).pipe(Layer.provideMerge(RuneServices.layer))

export const layer = (
  options?: Options
): Layer.Layer<
  HttpServer.HttpServer | RuneServices.RuneServices | HttpPlatform.HttpPlatform | Etag.Generator,
  ServeError
> => Layer.mergeAll(layerServer(options), layerHttpServices)

/** A server on an ephemeral loopback port and an `HttpClient` that targets it. */
export const layerTest: Layer.Layer<
  | HttpServer.HttpServer
  | FileSystem.FileSystem
  | Path.Path
  | HttpPlatform.HttpPlatform
  | Etag.Generator
  | HttpClient,
  ServeError
> = HttpServer.layerTestClient.pipe(
  Layer.provide(RuneHttpClient.layer),
  Layer.provideMerge(layer({ host: "127.0.0.1", port: 0 }))
)
