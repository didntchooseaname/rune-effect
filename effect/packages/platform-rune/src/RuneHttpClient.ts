import * as ByteSize from "effect/ByteSize"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Cookies from "effect/http/Cookies"
import * as Headers from "effect/http/Headers"
import * as Client from "effect/http/HttpClient"
import * as Error from "effect/http/HttpClientError"
import type { HttpClientRequest } from "effect/http/HttpClientRequest"
import * as Response from "effect/http/HttpClientResponse"
import * as IncomingMessage from "effect/http/HttpIncomingMessage"
import * as UrlParams from "effect/http/UrlParams"
import * as Inspectable from "effect/Inspectable"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { pipeArguments } from "effect/Pipeable"
import type * as Schema from "effect/Schema"
import type * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import { natives, type Pairs } from "./internal/native.ts"

const transportError = (request: HttpClientRequest, cause: unknown, description?: string) =>
  new Error.HttpClientError({
    reason: description === undefined
      ? new Error.TransportError({ request, cause })
      : new Error.TransportError({ request, cause, description })
  })

const encodeError = (request: HttpClientRequest, cause: unknown, description?: string) =>
  new Error.HttpClientError({
    reason: description === undefined
      ? new Error.EncodeError({ request, cause })
      : new Error.EncodeError({ request, cause, description })
  })

const headerPairs = (headers: Headers.Headers): Pairs => Object.entries(headers).map(([k, v]) => [k, v] as const)

type Body =
  | { readonly _tag: "Bytes"; readonly bytes: Uint8Array | undefined }
  | { readonly _tag: "Stream"; readonly stream: Stream.Stream<Uint8Array, Error.HttpClientError> }

const convertBody = (request: HttpClientRequest): Effect.Effect<Body, Error.HttpClientError> => {
  const body = request.body
  switch (body._tag) {
    case "Empty":
      return Effect.succeed({ _tag: "Bytes", bytes: undefined })
    case "Uint8Array":
      return Effect.succeed({ _tag: "Bytes", bytes: body.body })
    case "Raw":
      if (body.body instanceof Uint8Array) return Effect.succeed({ _tag: "Bytes", bytes: body.body })
      if (typeof body.body === "string") return Effect.succeed({ _tag: "Bytes", bytes: new TextEncoder().encode(body.body) })
      return Effect.fail(encodeError(request, body.body, "raw bodies must be a Uint8Array or a string"))
    case "FormData":
      return Effect.fail(encodeError(request, undefined, "FormData bodies are not supported by the Rune HTTP client"))
    case "Stream":
      return Effect.succeed({
        _tag: "Stream",
        stream: Stream.mapError(body.stream, (cause) => encodeError(request, cause))
      })
  }
}

export const make: Effect.Effect<Client.HttpClient> = Effect.sync(() => {
  // Installs `URL`, which the client needs before a request reaches the transport.
  natives()
  return Client.make((request, url, signal) =>
    Effect.flatMap(convertBody(request), (body) =>
      Effect.suspend(() => {
        const n = natives()
        let native: ReturnType<typeof n.http.request>
        try {
          native = n.http.request(
            request.method,
            url.href,
            headerPairs(request.headers),
            body._tag === "Bytes" ? body.bytes : undefined,
            body._tag === "Stream"
          )
        } catch (cause) {
          return Effect.fail(transportError(request, cause))
        }
        const { head, id } = native
        let closed = false
        const close = () => {
          if (closed) return
          closed = true
          signal.removeEventListener("abort", close)
          n.stream.close(id)
        }
        signal.addEventListener("abort", close, { once: true })
        const awaitHead = Effect.tryPromise({ try: () => head, catch: (cause) => transportError(request, cause) })
        const respond = (h: { readonly status: number; readonly headers: Pairs }) =>
          new RuneHttpResponse(request, url.href.split("#")[0], h.status, h.headers, id, close)
        if (body._tag === "Bytes") {
          return awaitHead.pipe(Effect.map(respond), Effect.onError(() => Effect.sync(close)))
        }
        // The upload runs beside the exchange: a server may answer before it reads the whole body.
        const upload = Stream.runForEach(body.stream, (chunk) =>
          Effect.tryPromise({ try: () => n.stream.write(id, chunk), catch: (cause) => transportError(request, cause) })
        ).pipe(Effect.andThen(Effect.sync(() => n.stream.end(id))))
        return Effect.flatMap(Effect.forkDetach(upload), (fiber) =>
          Effect.raceFirst(awaitHead, Effect.andThen(Fiber.join(fiber), Effect.never)).pipe(
            Effect.map(respond),
            Effect.onError(() => Effect.andThen(Fiber.interrupt(fiber), Effect.sync(close)))
          ))
      })))
})

export const layer: Layer.Layer<Client.HttpClient> = Client.layerMergedContext(make)

const formDecoder = new TextDecoder("utf-8", { ignoreBOM: true })

class RuneHttpResponse extends Inspectable.Class implements Response.HttpClientResponse {
  readonly [IncomingMessage.TypeId]: typeof IncomingMessage.TypeId = IncomingMessage.TypeId
  readonly [Response.TypeId]: typeof Response.TypeId = Response.TypeId
  readonly request: HttpClientRequest
  readonly url: string
  readonly status: number
  private readonly rawHeaders: Pairs
  private readonly id: number
  private readonly close: () => void
  private consumed = false

  constructor(request: HttpClientRequest, url: string, status: number, headers: Pairs, id: number, close: () => void) {
    super()
    this.request = request
    this.url = url
    this.status = status
    this.rawHeaders = headers
    this.id = id
    this.close = close
  }

  private decodeError(cause: unknown, description?: string) {
    return new Error.HttpClientError({
      reason: description === undefined
        ? new Error.DecodeError({ request: this.request, response: this, cause })
        : new Error.DecodeError({ request: this.request, response: this, cause, description })
    })
  }

  private cachedHeaders?: Headers.Headers
  get headers(): Headers.Headers {
    if (this.cachedHeaders !== undefined) return this.cachedHeaders
    const record: Record<string, Array<string>> = {}
    for (const [k, v] of this.rawHeaders) (record[k] ??= []).push(v)
    return this.cachedHeaders = Headers.fromInput(record)
  }

  private cachedCookies?: Cookies.Cookies
  get cookies(): Cookies.Cookies {
    if (this.cachedCookies !== undefined) return this.cachedCookies
    const values = this.rawHeaders.filter(([k]) => k === "set-cookie").map(([, v]) => v)
    return this.cachedCookies = values.length > 0 ? Cookies.fromSetCookie(values) : Cookies.empty
  }

  get remoteAddress(): Option.Option<string> {
    return Option.none()
  }

  get stream(): Stream.Stream<Uint8Array, Error.HttpClientError> {
    return Stream.suspend(() => {
      if (this.consumed) return Stream.fail(this.decodeError(undefined, "the response body was already read"))
      this.consumed = true
      const read = Effect.tryPromise({
        try: () => natives().stream.read(this.id),
        catch: (cause) => this.decodeError(cause)
      })
      const pull = Effect.flatMap(read, (chunk) =>
        chunk === undefined ? Effect.andThen(Effect.sync(this.close), Cause.done()) : Effect.succeed([chunk] as const))
      return Stream.fromPull(Effect.succeed(Effect.onError(pull, () => Effect.sync(this.close))))
    })
  }

  private arrayBufferBody?: Effect.Effect<ArrayBuffer, Error.HttpClientError>
  get arrayBuffer(): Effect.Effect<ArrayBuffer, Error.HttpClientError> {
    return this.arrayBufferBody ??= Effect.withFiber((fiber) => {
      const max = fiber.getRef(IncomingMessage.MaxBodySize)
      const limit = max === undefined ? undefined : ByteSize.toNumberUnsafe(max)
      return Stream.runFoldEffect(
        this.stream,
        () => ({ chunks: [] as Array<Uint8Array>, size: 0 }),
        (acc, chunk) => {
          acc.chunks.push(chunk)
          acc.size += chunk.length
          return limit !== undefined && acc.size > limit
            ? Effect.fail(this.decodeError(undefined, `response body exceeds ${limit} bytes`))
            : Effect.succeed(acc)
        }
      ).pipe(
        Effect.map(({ chunks }) => {
          let size = 0
          for (const c of chunks) size += c.length
          const out = new Uint8Array(size)
          let offset = 0
          for (const c of chunks) {
            out.set(c, offset)
            offset += c.length
          }
          return out.buffer
        })
      )
    }).pipe(
      Effect.cached,
      Effect.runSync
    )
  }

  get text(): Effect.Effect<string, Error.HttpClientError> {
    return Effect.map(this.arrayBuffer, (b) => new TextDecoder().decode(b))
  }

  get json(): Effect.Effect<Schema.Json, Error.HttpClientError> {
    return Effect.flatMap(this.text, (text) =>
      Effect.try({
        try: () => text === "" ? null : JSON.parse(text),
        catch: (cause) => this.decodeError(cause)
      }))
  }

  get urlParamsBody(): Effect.Effect<UrlParams.UrlParams, Error.HttpClientError> {
    return Effect.flatMap(this.arrayBuffer, (bytes) =>
      Effect.try({
        // A leading "?" is form data; URLSearchParams would drop it as a query prefix.
        try: () => UrlParams.fromInput(new URLSearchParams(formDecoder.decode(bytes).replace(/^\?/, "%3F"))),
        catch: (cause) => this.decodeError(cause)
      }))
  }

  get formData(): Effect.Effect<FormData, Error.HttpClientError> {
    return Effect.fail(this.decodeError(undefined, "FormData bodies are not supported by the Rune HTTP client"))
  }

  get upgrade(): Effect.Effect<Socket.Socket, Error.HttpClientError> {
    return Effect.fail(transportError(this.request, undefined, "connection upgrades are not supported; use RuneSocket"))
  }

  get trailers(): Effect.Effect<Option.Option<Headers.Headers>, Error.HttpClientError> {
    return Effect.succeed(Option.none())
  }

  toJSON(): unknown {
    return IncomingMessage.inspect(this, {
      _id: "effect/http/HttpClientResponse",
      request: this.request.toJSON(),
      status: this.status
    })
  }

  pipe() {
    return pipeArguments(this, arguments)
  }
}
