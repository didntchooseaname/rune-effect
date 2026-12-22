// Workers and the HTTP server, run by suite.ts inside the embedded engine.
import * as Context from "effect/Context"
import * as Aead from "effect/crypto/Aead"
import * as Digest from "effect/crypto/Digest"
import * as Kdf from "effect/crypto/Kdf"
import * as Mac from "effect/crypto/Mac"
import * as Redacted from "effect/Redacted"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as HttpBody from "effect/http/HttpBody"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpServer from "effect/http/HttpServer"
import { HttpServerRequest } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Layer from "effect/Layer"
import * as Dns from "effect/net/Dns"
import * as NetAddress from "effect/net/NetAddress"
import * as RpcClient from "effect/rpc/RpcClient"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as Terminal from "effect/Terminal"
import * as Worker from "effect/workers/Worker"
import { RuneCrypto, RuneDns, RuneHttpClient, RuneHttpServer, RuneWorker } from "../../src/index.ts"
import { WorkerRpcs } from "./rpcs.ts"

type Check = <A, E, R>(name: string, expected: unknown, effect: Effect.Effect<A, E, R>) => Effect.Effect<void, never, R>

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** Waits for a worker thread to report its exit. */
const exitOf = (worker: RuneWorker.RuneWorker) =>
  Effect.callback<number>((resume) => {
    const stop = worker.listen({ exit: (code) => resume(Effect.succeed(code)) })
    return Effect.sync(stop)
  })

export const workers = (check: Check, tmp: string) =>
  Effect.gen(function*() {
    let spawned: RuneWorker.RuneWorker | undefined
    const echoLayer = RuneWorker.layer(() => spawned = RuneWorker.spawn("platform-worker", { name: "echo" }))
    yield* check(
      "worker: structured messages round trip through the worker platform",
      [["bigint", 1, [1, 2, 3], true], 0],
      Effect.gen(function*() {
        const answer = yield* Effect.scoped(Effect.gen(function*() {
          const platform = yield* Worker.WorkerPlatform
          const worker = yield* platform.spawn<{ readonly echo: any }, unknown>(0)
          const received = yield* Deferred.make<{ readonly echo: any }>()
          yield* Effect.forkScoped(worker.run((message) => Deferred.succeed(received, message)))
          const bytes = new Uint8Array([1, 2, 3])
          yield* worker.send({ n: 7n, map: new Map([["a", 1]]), bytes }, [bytes.buffer])
          const { echo } = yield* Deferred.await(received)
          return [typeof echo.n, echo.map.get("a"), Array.from(echo.bytes), bytes.byteLength === 0]
        }))
        // Closing the scope asks the worker to close; its thread then ends on its own.
        return [answer, yield* exitOf(spawned!)]
      }).pipe(Effect.provide(echoLayer))
    )

    yield* check(
      "worker: an RPC client reaches a server in a worker thread",
      [6, true, "refused in the worker"],
      Effect.scoped(Effect.gen(function*() {
        const client = yield* RpcClient.make(WorkerRpcs)
        const sum = yield* client.Sum({ values: [1, 2, 3] })
        const exists = yield* client.Exists({ path: tmp })
        const failure = yield* Effect.flip(client.Fail())
        return [sum, exists, failure]
      })).pipe(
        Effect.provide(
          RpcClient.layerProtocolWorker({ size: 1 }).pipe(
            Layer.provide(RuneWorker.layer(() => RuneWorker.spawn("platform-worker", { name: "rpc" })))
          )
        )
      )
    )

    yield* check(
      "worker: terminate stops a busy worker",
      1,
      Effect.suspend(() => {
        const worker = RuneWorker.spawn({ source: "for (;;) {}" })
        worker.terminate()
        return exitOf(worker)
      })
    )
  })

const handler = Effect.gen(function*() {
  const request = yield* HttpServerRequest
  const url = new URL(request.url, "http://local")
  switch (url.pathname) {
    case "/echo": {
      const body = yield* request.text
      return HttpServerResponse.text(`${request.method} ${request.url} ${body}`, {
        headers: { "x-test": request.headers["x-test"] ?? "" }
      })
    }
    case "/json":
      return yield* HttpServerResponse.json({ got: yield* request.json })
    case "/stream":
      return HttpServerResponse.stream(
        Stream.make("one", ",two", ",three").pipe(Stream.map((s) => new TextEncoder().encode(s))),
        { contentType: "text/plain" }
      )
    case "/file":
      return yield* HttpServerResponse.file(url.searchParams.get("path")!)
    case "/slow":
      yield* Effect.sleep("200 millis")
      return HttpServerResponse.text("late")
    default:
      return HttpServerResponse.empty({ status: 404 })
  }
}).pipe(Effect.orDie)

export const httpServer = (check: Check, tmp: string) =>
  Effect.gen(function*() {
    yield* check(
      "http server: answers RuneHttpClient requests",
      [[200, "POST /echo?x=1 ping", "yes"], [200, "{\"got\":{\"a\":[1,2]}}"], [200, "one,two,three"], [404, ""], [200, "served"]],
      Effect.scoped(Effect.gen(function*() {
        yield* HttpServer.serveEffect(handler)
        const client = yield* HttpClient.HttpClient
        const fs = yield* FileSystem.FileSystem
        yield* fs.writeFileString(`${tmp}/served.txt`, "served")
        const echo = yield* client.post("/echo?x=1", { body: HttpBody.text("ping"), headers: { "x-test": "yes" } })
        const json = yield* client.post("/json", { body: HttpBody.jsonUnsafe({ a: [1, 2] }) })
        const stream = yield* client.get("/stream")
        const missing = yield* client.get("/missing")
        const file = yield* client.get(`/file?path=${encodeURIComponent(`${tmp}/served.txt`)}`)
        return [
          [echo.status, yield* echo.text, echo.headers["x-test"]],
          [json.status, yield* json.text],
          [stream.status, decode(new Uint8Array(yield* stream.arrayBuffer))],
          [missing.status, yield* missing.text],
          [file.status, yield* file.text]
        ]
      })).pipe(Effect.provide(RuneHttpServer.layerTest))
    )

    yield* check(
      "http server: closing the scope finishes requests in flight, then stops",
      ["late", "TransportError"],
      Effect.gen(function*() {
        const scope = yield* Scope.make()
        const services = yield* Layer.buildWithScope(RuneHttpServer.layer({ host: "127.0.0.1", port: 0 }), scope)
        const server = Context.get(services, HttpServer.HttpServer)
        yield* HttpServer.serveEffect(handler).pipe(Effect.provide(services), Scope.provide(scope))
        const base = HttpServer.formatAddress(server.address)
        const client = yield* HttpClient.HttpClient
        const inflight = yield* Effect.forkChild(Effect.flatMap(client.get(`${base}/slow`), (r) => r.text))
        yield* Effect.sleep("50 millis")
        yield* Scope.close(scope, Exit.void)
        const late = yield* Fiber.join(inflight)
        const after = yield* Effect.flip(client.get(`${base}/echo`))
        return [late, after.reason._tag]
      }).pipe(Effect.provide(RuneHttpClient.layer))
    )
  })

const bytes = (s: string) => new TextEncoder().encode(s)

export const crypto = (check: Check) =>
  Effect.gen(function*() {
    yield* check(
      "crypto: digests, MACs and key derivation",
      [
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
        "900150983cd24fb0d6963f7d28e17f72",
        [true, false],
        42,
        "ea6c014dc72d6f8ccd1ed92ace1d41f0d8de8957",
        "Unsupported",
        "Unsupported"
      ],
      Effect.gen(function*() {
        const digest = yield* Digest.Digest
        const mac = yield* Mac.Mac
        const kdf = yield* Kdf.Kdf
        const key = yield* mac.generateKey(Mac.hmacSha256)
        const tag = yield* mac.sign(key, bytes("message"))
        const salt = bytes("salt")
        const hkdf = yield* kdf.derive(Kdf.hkdfSha256, bytes("secret"), { salt, length: 42 })
        const pbkdf2 = yield* kdf.derive(Kdf.pbkdf2({ hash: Digest.sha1, iterations: 2 }), bytes("password"), {
          salt,
          length: 20
        })
        const argon = yield* Effect.flip(kdf.derive(Kdf.argon2id(), bytes("password"), { salt: bytes("saltsalt"), length: 32 }))
        const peppered = yield* Effect.flip(kdf.derive(
          Kdf.withPepper(Kdf.argon2id(), Redacted.make(new Uint8Array(32).fill(1))),
          bytes("password"),
          { salt: bytes("saltsalt"), length: 32 }
        ))
        return [
          yield* digest.digestHex(Digest.sha256, bytes("abc")),
          yield* digest.digestHex(Digest.md5, bytes("abc")),
          [yield* mac.verify(key, tag, bytes("message")), yield* mac.verify(key, tag, bytes("other"))],
          hkdf.length,
          Array.from(pbkdf2, (b) => b.toString(16).padStart(2, "0")).join(""),
          argon.reason._tag,
          peppered.reason._tag
        ]
      })
    )

    yield* check(
      "crypto: AEAD and secure random",
      [true, "DecryptionFailed", true, true],
      Effect.gen(function*() {
        const aead = yield* Aead.Aead
        const random = yield* SecureRandom.SecureRandom
        const results: Array<unknown> = []
        const key = yield* aead.generateKey(Aead.aes256Gcm)
        const nonce = yield* random.randomBytes(12)
        const sealed = yield* aead.encrypt(key, bytes("secret"), { nonce, aad: bytes("header") })
        const opened = yield* aead.decrypt(key, sealed, { nonce, aad: bytes("header") })
        results.push(new TextDecoder().decode(opened) === "secret")
        sealed[0] = sealed[0]! ^ 1
        results.push((yield* Effect.flip(aead.decrypt(key, sealed, { nonce, aad: bytes("header") }))).reason._tag)
        const chacha = yield* aead.generateKey(Aead.chacha20Poly1305)
        const boxed = yield* aead.encrypt(chacha, bytes("x"), { nonce })
        results.push((yield* aead.decrypt(chacha, boxed, { nonce })).length === 1)
        results.push(/^[0-9a-f-]{36}$/.test(yield* random.uuidV4()))
        return results
      })
    )
  }).pipe(Effect.provide(RuneCrypto.layer))

export const terminal = (check: Check) =>
  check(
    "terminal: size and display",
    ["number", "number"],
    Effect.gen(function*() {
      const terminal = yield* Terminal.Terminal
      yield* terminal.display("")
      return [typeof (yield* terminal.columns), typeof (yield* terminal.rows)]
    })
  )

export const dns = (check: Check) =>
  check(
    "dns: lookups go through the system resolver",
    [true, "NotFound", "Unsupported"],
    Effect.gen(function*() {
      const resolver = yield* Dns.Dns
      const local = yield* resolver.lookup("localhost")
      const missing = yield* Effect.flip(resolver.lookup("nowhere.invalid"))
      const records = yield* Effect.flip(resolver.resolve("localhost", "TXT"))
      return [local.some((ip) => NetAddress.isLoopback(ip)), missing.reason, records.reason]
    }).pipe(Effect.provide(RuneDns.layer))
  )
