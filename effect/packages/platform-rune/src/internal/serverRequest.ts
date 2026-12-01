import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Cookies from "effect/http/Cookies"
import * as Headers from "effect/http/Headers"
import * as IncomingMessage from "effect/http/HttpIncomingMessage"
import { HttpServerError, RequestParseError } from "effect/http/HttpServerError"
import * as Request from "effect/http/HttpServerRequest"
import * as Multipart from "effect/http/Multipart"
import * as UrlParams from "effect/http/UrlParams"
import * as Inspectable from "effect/Inspectable"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import type * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import { natives, type Pairs, type ServerRequestEvent } from "./native.ts"

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const formDecoder = new TextDecoder("utf-8", { ignoreBOM: true })

/**
 * One request and its answer, shared by every `modify`d view of the request. The host
 * waits for exactly one `respond`; `release` sends a 500 if the handler never answered.
 */
export class Exchange {
  responded = false
  bodyTaken = false
  readonly server: number
  readonly event: ServerRequestEvent
  constructor(server: number, event: ServerRequestEvent) {
    this.server = server
    this.event = event
  }

  read(): Promise<Uint8Array | undefined> {
    return natives().server.read(this.server, this.event.id)
  }

  respond(
    status: number,
    statusText: string | undefined,
    headers: Pairs,
    body: Uint8Array | undefined,
    streaming: boolean
  ): { readonly stream?: number; readonly done: Promise<void> } {
    this.responded = true
    return natives().server.respond(this.server, this.event.id, status, statusText, headers, body, streaming)
  }

  discard(): void {
    natives().server.discard(this.server, this.event.id)
  }

  release(): void {
    if (!this.responded) {
      try {
        this.respond(500, undefined, [], encoder.encode(""), false).done.catch(() => {})
      } catch {
        // The connection is already gone.
      }
    }
    this.discard()
  }
}

const parseError = (request: Request.HttpServerRequest, cause: unknown, description?: string) =>
  new HttpServerError({
    reason: description === undefined
      ? new RequestParseError({ request, cause })
      : new RequestParseError({ request, cause, description })
  })

const tooLarge = (request: Request.HttpServerRequest, maxBytes: number) =>
  new HttpServerError({
    reason: new RequestParseError({
      request,
      reason: "BodyTooLarge",
      description: `Request body exceeds ${maxBytes} bytes`
    })
  })

const concat = (chunks: ReadonlyArray<Uint8Array>, size: number): Uint8Array => {
  const out = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

export class RuneServerRequest extends Inspectable.Class implements Request.HttpServerRequest {
  readonly [Request.TypeId]: typeof Request.TypeId = Request.TypeId
  readonly [IncomingMessage.TypeId]: typeof IncomingMessage.TypeId = IncomingMessage.TypeId
  readonly source: Exchange
  readonly url: string
  readonly protocol: "http" | "https" | undefined
  private headersOverride: Headers.Headers | undefined
  private readonly remoteAddressOverride: Option.Option<string> | undefined
  private readonly peerAddressOverride: Option.Option<string> | undefined

  constructor(
    source: Exchange,
    url?: string,
    headers?: Headers.Headers,
    remoteAddress?: Option.Option<string>,
    peerAddress?: Option.Option<string>,
    protocol?: "http" | "https"
  ) {
    super()
    this.source = source
    this.headersOverride = headers
    this.remoteAddressOverride = remoteAddress
    this.peerAddressOverride = peerAddress
    this.protocol = protocol
    if (url !== undefined) {
      this.url = url
    } else {
      // An absolute-form target (RFC 9112 §3.2.2) names the host itself.
      const target = source.event.url
      const absolute = /^https?:\/\//i.test(target) ? URL.parse(target) : null
      if (absolute === null) {
        this.url = target
      } else {
        this.url = absolute.pathname + absolute.search
        this.headersOverride ??= Headers.set(this.rawHeaders, "host", absolute.host)
      }
    }
  }

  private get rawHeaders(): Headers.Headers {
    const record: Record<string, Array<string>> = {}
    for (const [k, v] of this.source.event.headers) (record[k] ??= []).push(v)
    return Headers.fromInput(record)
  }

  get method(): string {
    return this.source.event.method.toUpperCase()
  }

  get originalUrl(): string {
    const target = this.source.event.url
    const host = this.source.event.headers.find(([k]) => k === "host")?.[1]
    return target[0] !== "/" || host === undefined ? target : `http://${host}${target}`
  }

  get headers(): Headers.Headers {
    return this.headersOverride ??= this.rawHeaders
  }

  private cachedCookies: Record<string, string> | undefined
  get cookies(): Record<string, string> {
    return this.cachedCookies ??= Cookies.parseHeader(this.headers.cookie ?? "")
  }

  get remoteAddress(): Option.Option<string> {
    return this.remoteAddressOverride ?? Option.fromUndefinedOr(this.source.event.remote)
  }

  get peerAddress(): Option.Option<string> {
    return this.peerAddressOverride ?? this.remoteAddress
  }

  modify(options: {
    readonly url?: string | undefined
    readonly headers?: Headers.Headers | undefined
    readonly remoteAddress?: Option.Option<string> | undefined
    readonly peerAddress?: Option.Option<string> | undefined
    readonly protocol?: "http" | "https" | undefined
  }): RuneServerRequest {
    return new RuneServerRequest(
      this.source,
      options.url ?? this.url,
      options.headers ?? this.headersOverride,
      "remoteAddress" in options ? options.remoteAddress : this.remoteAddressOverride,
      options.peerAddress ?? this.peerAddressOverride,
      options.protocol ?? this.protocol
    )
  }

  get stream(): Stream.Stream<Uint8Array, HttpServerError> {
    return Stream.suspend(() => {
      const exchange = this.source
      if (!exchange.event.body) return Stream.empty
      if (exchange.bodyTaken) return Stream.fail(parseError(this, undefined, "the request body was already read"))
      exchange.bodyTaken = true
      const pull = Effect.flatMap(
        Effect.tryPromise({ try: () => exchange.read(), catch: (cause) => parseError(this, cause) }),
        (chunk) => chunk === undefined ? Cause.done() : Effect.succeed([chunk] as const)
      )
      return Stream.fromPull(Effect.succeed(pull))
    })
  }

  private bytesEffect: Effect.Effect<Uint8Array, HttpServerError> | undefined
  private get bytes(): Effect.Effect<Uint8Array, HttpServerError> {
    return this.bytesEffect ??= Effect.withFiber((fiber) => {
      const max = fiber.getRef(IncomingMessage.MaxBodySize)
      const limit = max === undefined ? undefined : Number(max)
      const declared = Number(this.headers["content-length"] ?? Number.NaN)
      if (limit !== undefined && declared > limit) return Effect.fail(tooLarge(this, limit))
      let size = 0
      const chunks: Array<Uint8Array> = []
      return Stream.runForEach(this.stream, (chunk) => {
        size += chunk.length
        if (limit !== undefined && size > limit) return Effect.fail(tooLarge(this, limit))
        chunks.push(chunk)
        return Effect.void
      }).pipe(Effect.map(() => concat(chunks, size)))
    }).pipe(Effect.cached, Effect.runSync)
  }

  get arrayBuffer(): Effect.Effect<ArrayBuffer, HttpServerError> {
    return Effect.map(this.bytes, (b) => b.buffer as ArrayBuffer)
  }

  get text(): Effect.Effect<string, HttpServerError> {
    return Effect.map(this.bytes, (b) => decoder.decode(b))
  }

  get json(): Effect.Effect<Schema.Json, HttpServerError> {
    return Effect.flatMap(this.text, (text) =>
      Effect.try({
        try: () => text === "" ? null : JSON.parse(text),
        catch: (cause) => parseError(this, cause)
      }))
  }

  get urlParamsBody(): Effect.Effect<UrlParams.UrlParams, HttpServerError> {
    return Effect.flatMap(this.bytes, (bytes) =>
      Effect.try({
        // A leading "?" is form data; URLSearchParams would drop it as a query prefix.
        try: () => UrlParams.fromInput(new URLSearchParams(formDecoder.decode(bytes).replace(/^\?/, "%3F"))),
        catch: (cause) => parseError(this, cause)
      }))
  }

  private multipartEffect:
    | Effect.Effect<Multipart.Persisted, Multipart.MultipartError, Scope.Scope | FileSystem.FileSystem | Path.Path>
    | undefined
  get multipart(): Effect.Effect<
    Multipart.Persisted,
    Multipart.MultipartError,
    Scope.Scope | FileSystem.FileSystem | Path.Path
  > {
    return this.multipartEffect ??= Effect.runSync(Effect.cached(Multipart.toPersisted(this.multipartStream)))
  }

  get multipartStream(): Stream.Stream<Multipart.Part, Multipart.MultipartError> {
    return Stream.pipeThroughChannel(
      Stream.mapError(this.stream, (cause) => Multipart.MultipartError.fromReason("InternalError", cause)),
      Multipart.makeChannel(this.headers)
    )
  }

  get upgrade(): Effect.Effect<Socket.Socket, HttpServerError> {
    return this.upgradeWith({})
  }

  upgradeWith(_options: { readonly headers?: Headers.Input | undefined }): Effect.Effect<Socket.Socket, HttpServerError> {
    return Effect.fail(parseError(this, undefined, "connection upgrades are not supported by the Rune HTTP server"))
  }

  override toString(): string {
    return `ServerRequest(${this.method} ${UrlParams.redactUrl(this.url)})`
  }

  toJSON(): unknown {
    return IncomingMessage.inspect(this, {
      _id: "HttpServerRequest",
      method: this.method,
      url: UrlParams.redactUrl(this.originalUrl)
    })
  }
}
