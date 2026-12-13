import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as HttpServer from "effect/http/HttpServer"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import type { Pairs, ServerRequestEvent } from "../src/internal/native.ts"
import * as RuneHttpServer from "../src/RuneHttpServer.ts"

interface Answer {
  readonly status: number
  readonly headers: Record<string, string>
  readonly cookies: ReadonlyArray<string>
  body: string
  ended: boolean
}

// A fake host: each server's requests come from its queue, answers land in `answers`.
interface Queue {
  readonly requests: Array<ServerRequestEvent>
  wake: (() => void) | undefined
  closed: boolean
}
const servers: Array<Queue> = []
const bodies = new Map<number, Array<Uint8Array>>()
const answers = new Map<number, Answer>()
const decoder = new TextDecoder()

const record = (request: number, status: number, headers: Pairs, body?: Uint8Array): Answer => {
  const answer: Answer = {
    status,
    headers: Object.fromEntries(headers.filter(([k]) => k !== "set-cookie")),
    cookies: headers.filter(([k]) => k === "set-cookie").map(([, v]) => v),
    body: body === undefined ? "" : decoder.decode(body),
    ended: body !== undefined
  }
  answers.set(request, answer)
  return answer
}

;(globalThis as { __rune_platform?: unknown }).__rune_platform = {
  server: {
    listen: () => {
      servers.push({ requests: [], wake: undefined, closed: false })
      return { id: servers.length - 1, ready: Promise.resolve({ address: "127.0.0.1", port: 8080 }) }
    },
    next: async (id: number) => {
      const q = servers[id]!
      while (q.requests.length === 0 && !q.closed) await new Promise<void>((resolve) => q.wake = resolve)
      return q.requests.shift()
    },
    read: (_id: number, request: number) => Promise.resolve(bodies.get(request)?.shift()),
    respond: (_id: number, request: number, status: number, _text: string, headers: Pairs, body: Uint8Array | undefined, streaming: boolean) => {
      record(request, status, headers, streaming ? undefined : body)
      return { stream: streaming ? request : undefined, done: Promise.resolve() }
    },
    discard: () => {},
    close: (id: number) => {
      const q = servers[id]!
      q.closed = true
      q.wake?.()
      return Promise.resolve()
    },
    destroy: () => {},
    drop: () => {}
  },
  stream: {
    write: (id: number, chunk: Uint8Array) => {
      answers.get(id)!.body += decoder.decode(chunk)
      return Promise.resolve()
    },
    end: (id: number) => {
      answers.get(id)!.ended = true
    },
    close: () => {}
  }
}

let nextId = 0
const send = (method: string, url: string, body?: string): number => {
  const id = ++nextId
  if (body !== undefined) bodies.set(id, [new TextEncoder().encode(body)])
  const q = servers[servers.length - 1]!
  q.requests.push({ id, method, url, version: "1.1", headers: [["host", "x"]], remote: "10.0.0.1", body: body !== undefined })
  q.wake?.()
  return id
}

const answered = (ids: ReadonlyArray<number>) =>
  Effect.promise(async () => {
    while (!ids.every((id) => answers.get(id)?.ended)) await new Promise((resolve) => setTimeout(resolve, 1))
    return ids.map((id) => answers.get(id)!)
  })

const app = Effect.gen(function*() {
  const request = yield* HttpServerRequest
  switch (request.url) {
    case "/text":
      return HttpServerResponse.text("hi", { headers: { "x-test": "1" } }).pipe(
        HttpServerResponse.setCookieUnsafe("a", "1")
      )
    case "/body":
      return HttpServerResponse.text(`${request.method} ${yield* request.text} from ${request.remoteAddress._tag}`)
    case "/stream":
      return HttpServerResponse.stream(Stream.make("a", "b").pipe(Stream.map((s) => new TextEncoder().encode(s))))
    case "/none":
      return HttpServerResponse.empty({ status: 204 })
    case "/hang":
      // Requests run uninterruptibly unless the handler opts in, as on Node.
      return yield* Effect.interruptible(Effect.never)
    default:
      return yield* Effect.die("boom")
  }
}).pipe(Effect.orDie)

describe("RuneHttpServer", () => {
  it.live("turns responses into host answers", () =>
    Effect.gen(function*() {
      const [address, [text, body, stream, none, died, head]] = yield* Effect.scoped(Effect.gen(function*() {
        const server = yield* HttpServer.HttpServer
        yield* HttpServer.serveEffect(app)
        const ids = [send("GET", "/text"), send("POST", "/body", "ping"), send("GET", "/stream"), send("GET", "/none"), send("GET", "/die"), send("HEAD", "/text")]
        return [HttpServer.formatAddress(server.address), yield* answered(ids)] as const
      })).pipe(Effect.provide(RuneHttpServer.layerServer()))
      assert.strictEqual(address, "http://127.0.0.1:8080")
      assert.strictEqual(text.status, 200)
      assert.strictEqual(text.body, "hi")
      assert.strictEqual(text.headers["x-test"], "1")
      assert.strictEqual(text.headers["content-type"], "text/plain")
      assert.strictEqual(text.headers["content-length"], "2")
      assert.deepStrictEqual(text.cookies, ["a=1"])
      assert.strictEqual(body.body, "POST ping from Some")
      assert.strictEqual(stream.status, 200)
      assert.strictEqual(stream.body, "ab")
      assert.isTrue(stream.ended)
      assert.strictEqual(none.status, 204)
      assert.strictEqual(none.body, "")
      assert.isUndefined(none.headers["content-length"])
      assert.strictEqual(died.status, 500)
      assert.strictEqual(head.status, 200)
      assert.strictEqual(head.body, "")
      assert.strictEqual(head.headers["content-length"], "2")
    }))

  it.live("answers a handler interrupted with its scope", () =>
    Effect.gen(function*() {
      let hung = 0
      yield* Effect.scoped(Effect.gen(function*() {
        yield* HttpServer.serveEffect(app)
        hung = send("GET", "/hang")
        yield* Effect.sleep("10 millis")
      })).pipe(Effect.provide(RuneHttpServer.layerServer()))
      assert.strictEqual(answers.get(hung)?.status, 503)
      assert.isTrue(answers.get(hung)?.ended)
    }))

  it.live("answers 503 while nothing serves", () =>
    Effect.gen(function*() {
      const unserved = yield* Effect.scoped(Effect.gen(function*() {
        yield* Layer.build(RuneHttpServer.layerServer())
        return yield* answered([send("GET", "/text")])
      }))
      assert.strictEqual(unserved[0]?.status, 503)
      assert.strictEqual(unserved[0]?.body, "service unavailable")
    }))
})
