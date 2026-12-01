// Runs inside the embedded engine, driven by crates/rune-effect-platform/tests/platform.rs.
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Cookies from "effect/http/Cookies"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as KeyValueStore from "effect/persistence/KeyValueStore"
import * as ChildProcess from "effect/process/ChildProcess"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Socket from "effect/socket/Socket"
import * as SqlClient from "effect/sql/SqlClient"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import {
  RuneDevTools,
  RuneHttpClient,
  RuneKeyValueStore,
  RuneServices,
  RuneSocket,
  RuneSqliteClient
} from "../../src/index.ts"
import { crypto, dns, httpServer, terminal, workers } from "./parity.ts"

interface Config {
  readonly tmp: string
  readonly http: string
  readonly tcpPort: number
  readonly greetingPort: number
  readonly ws: string
  readonly devtools: string
}

interface Row {
  readonly name: string
  readonly ok: boolean
  readonly detail: string
}

const config = (globalThis as unknown as { __platformTest: Config }).__platformTest
const state = { rows: [] as Array<Row>, done: false, report: "" }
;(globalThis as unknown as { __platform: typeof state }).__platform = state

const describe = (value: unknown) =>
  JSON.stringify(value, (_k, v) => typeof v === "bigint" ? `${v}n` : v instanceof Uint8Array ? Array.from(v) : v)

const check = <A, E, R>(name: string, expected: unknown, effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function*() {
    const exit = yield* Effect.exit(effect)
    if (Exit.isSuccess(exit)) {
      const got = describe(exit.value)
      const want = describe(expected)
      state.rows.push({ name, ok: got === want, detail: got === want ? got : `expected ${want}, got ${got}` })
    } else {
      state.rows.push({ name, ok: false, detail: String(exit.cause) })
    }
  })

const text = (s: string) => new TextEncoder().encode(s)
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const failureTag = <A, E extends { readonly reason: { readonly _tag: string } }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (e) => e.reason._tag)

const paths = Effect.gen(function*() {
  const path = yield* Path.Path
  const absolute = path.resolve("relative/file.txt")
  const url = yield* path.toFileUrl("/tmp/a b/c#d.txt")
  const back = yield* path.fromFileUrl(url)
  return [path.isAbsolute(absolute) && absolute.endsWith("/relative/file.txt"), url.href, back]
})

const files = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(config.tmp, "files")
  yield* fs.makeDirectory(path.join(root, "a", "b"), { recursive: true })

  yield* check("fs: write and read a string", "héllo", Effect.gen(function*() {
    yield* fs.writeFileString(path.join(root, "a", "hello.txt"), "héllo")
    return yield* fs.readFileString(path.join(root, "a", "hello.txt"))
  }))

  yield* check("fs: stat reports type and size", ["File", "6", true], Effect.gen(function*() {
    const info = yield* fs.stat(path.join(root, "a", "hello.txt"))
    return [info.type, String(info.size), info.mtime._tag === "Some"]
  }))

  yield* check("fs: exists", [true, false], Effect.all([fs.exists(root), fs.exists(path.join(root, "missing"))]))

  yield* check("fs: missing files fail with NotFound", "NotFound", failureTag(fs.readFile(path.join(root, "missing"))))

  yield* check("fs: read a directory recursively", ["a", "a/b", "a/hello.txt"], Effect.map(
    fs.readDirectory(root, { recursive: true }),
    (names) => names.sort()
  ))

  yield* check("fs: directory entries carry types", [["b", "Directory"], ["hello.txt", "File"]], Effect.map(
    fs.readDirectoryEntries(path.join(root, "a")),
    (entries) => entries.map((e) => [e.name, e.type]).sort()
  ))

  yield* check("fs: copy a tree, rename and remove", [["b", "hello.txt"], false, true], Effect.gen(function*() {
    yield* fs.copy(path.join(root, "a"), path.join(root, "copy"))
    yield* fs.rename(path.join(root, "copy"), path.join(root, "moved"))
    const names = (yield* fs.readDirectory(path.join(root, "moved"))).sort()
    yield* fs.remove(path.join(root, "moved"), { recursive: true })
    return [names, yield* fs.exists(path.join(root, "moved")), yield* fs.exists(path.join(root, "a"))]
  }))

  yield* check("fs: open, seek and read", ["llo", "hé"], Effect.scoped(Effect.gen(function*() {
    const file = yield* fs.open(path.join(root, "a", "hello.txt"))
    yield* file.seek(BigInt(3), "start")
    const tail = new Uint8Array(3)
    yield* file.read(tail)
    const head = yield* file.readAlloc(3, { position: BigInt(0) })
    return [decode(tail), head._tag === "Some" ? decode(head.value) : ""]
  })))

  yield* check("fs: append and truncate through a handle", ["abcdef", "abc"], Effect.scoped(Effect.gen(function*() {
    const p = path.join(root, "append.txt")
    yield* fs.writeFileString(p, "abc")
    const file = yield* fs.open(p, { flag: "a+" })
    yield* file.writeAll(text("def"))
    const before = yield* fs.readFileString(p)
    yield* file.truncate(3)
    return [before, yield* fs.readFileString(p)]
  })))

  yield* check("fs: stream a file in chunks", ["01234", "56789", "ab"], Effect.gen(function*() {
    const p = path.join(root, "chunks.txt")
    yield* fs.writeFileString(p, "0123456789ab")
    const chunks = yield* Stream.runCollect(fs.stream(p, { chunkSize: 5 }))
    return chunks.map(decode)
  }))

  yield* check("fs: write through a sink", "one two", Effect.gen(function*() {
    const p = path.join(root, "sink.txt")
    yield* Stream.run(Stream.make(text("one "), text("two")), fs.sink(p))
    return yield* fs.readFileString(p)
  }))

  yield* check("fs: scoped temp directories are removed", [true, false], Effect.gen(function*() {
    const dir = yield* Effect.scoped(Effect.gen(function*() {
      const d = yield* fs.makeTempDirectoryScoped({ directory: config.tmp, prefix: "scoped-" })
      yield* fs.writeFileString(path.join(d, "f"), "x")
      return d
    }))
    return [path.basename(dir).startsWith("scoped-"), yield* fs.exists(dir)]
  }))

  yield* check("fs: symlinks, realPath and chmod", ["hello.txt", "héllo", 0o600], Effect.gen(function*() {
    const link = path.join(root, "link")
    yield* fs.symlink(path.join(root, "a", "hello.txt"), link)
    const target = path.basename(yield* fs.readLink(link))
    const real = yield* fs.readFileString(yield* fs.realPath(link))
    yield* fs.chmod(path.join(root, "a", "hello.txt"), 0o600)
    const mode = (yield* fs.stat(path.join(root, "a", "hello.txt"))).mode & 0o777
    return [target, real, mode]
  }))

  yield* check("fs: utimes sets the modification time", 1_600_000_000_000, Effect.gen(function*() {
    const p = path.join(root, "a", "hello.txt")
    yield* fs.utimes(p, new Date(1_600_000_000_000), new Date(1_600_000_000_000))
    const info = yield* fs.stat(p)
    return info.mtime._tag === "Some" ? info.mtime.value.getTime() : 0
  }))

  yield* check("fs: watch reports a created file", { _tag: "Create", path: "new.txt" }, Effect.gen(function*() {
    const dir = path.join(root, "watched")
    yield* fs.makeDirectory(dir)
    const ready = yield* Deferred.make<void>()
    const watch = fs.watch(dir, { onReady: () => Deferred.doneUnsafe(ready, Exit.void) })
    const fiber = yield* Effect.forkChild(Stream.runHead(watch))
    yield* Deferred.await(ready)
    yield* fs.writeFileString(path.join(dir, "new.txt"), "x")
    return Option.getOrUndefined(yield* Fiber.join(fiber))
  }))
})

const keyValue = (layer: Layer.Layer<KeyValueStore.KeyValueStore, unknown>) =>
  Effect.gen(function*() {
    const kv = yield* KeyValueStore.KeyValueStore
    yield* kv.set("user/1", "ada")
    yield* kv.set("bytes", text("raw"))
    const value = yield* kv.get("user/1")
    const bytes = yield* kv.getUint8Array("bytes")
    const size = yield* kv.size
    yield* kv.remove("user/1")
    return [value, bytes === undefined ? undefined : decode(bytes), size, yield* kv.has("user/1")]
  }).pipe(Effect.provide(layer))

const http = Effect.gen(function*() {
  const client = yield* HttpClient.HttpClient
  const base = config.http

  yield* check("http: GET text", [200, "hello"], Effect.gen(function*() {
    const res = yield* client.get(`${base}/hello`)
    return [res.status, yield* res.text]
  }))

  yield* check("http: POST JSON echoes the body", { method: "POST", body: { a: 1 }, type: "application/json" }, Effect.gen(function*() {
    const res = yield* client.execute(HttpClientRequest.post(`${base}/echo`).pipe(HttpClientRequest.bodyJsonUnsafe({ a: 1 })))
    return { method: res.headers["x-method"], body: yield* res.json, type: res.headers["x-content-type"] }
  }))

  yield* check("http: URL params and request headers", ["/echo?q=a+b&n=1", "yes"], Effect.gen(function*() {
    const res = yield* client.execute(HttpClientRequest.get(`${base}/echo`).pipe(
      HttpClientRequest.setUrlParams({ q: "a b", n: "1" }),
      HttpClientRequest.setHeader("x-test", "yes")
    ))
    return [res.headers["x-path"], res.headers["x-test"]]
  }))

  yield* check("http: streamed request body", "chunk-1 chunk-2 chunk-3", Effect.gen(function*() {
    const body = Stream.make("chunk-1 ", "chunk-2 ", "chunk-3").pipe(Stream.map(text))
    const res = yield* client.execute(HttpClientRequest.post(`${base}/echo`).pipe(HttpClientRequest.bodyStream(body)))
    return yield* res.text
  }))

  yield* check("http: streamed response body", ["one", "two", "three"], Effect.gen(function*() {
    const res = yield* client.get(`${base}/stream`)
    const body = yield* Stream.mkString(Stream.decodeText(res.stream))
    return body.split(",")
  }))

  yield* check("http: error statuses are responses", [404, "nope"], Effect.gen(function*() {
    const res = yield* client.get(`${base}/missing`)
    return [res.status, yield* res.text]
  }))

  yield* check("http: filterStatusOk rejects 404", "StatusCodeError", failureTag(
    client.pipe(HttpClient.filterStatusOk).get(`${base}/missing`)
  ))

  yield* check("http: redirects are returned, and followed on request", [302, "hello"], Effect.gen(function*() {
    const raw = yield* client.get(`${base}/redirect`)
    const followed = yield* client.pipe(HttpClient.followRedirects()).get(`${base}/redirect`)
    return [raw.status, yield* followed.text]
  }))

  yield* check("http: cookies", ["1", "2"], Effect.gen(function*() {
    const res = yield* client.get(`${base}/cookies`)
    return [Cookies.getValue(res.cookies, "a"), Cookies.getValue(res.cookies, "b")].map((o) => o._tag === "Some" ? o.value : "")
  }))

  yield* check("http: a refused connection is a TransportError", "TransportError", failureTag(client.get("http://127.0.0.1:1/")))

  yield* check("http: large bodies arrive whole", 3 << 20, Effect.gen(function*() {
    const res = yield* client.get(`${base}/big`)
    return (yield* res.arrayBuffer).byteLength
  }))

  yield* check("http: interrupting a request releases it", ["timeout", "hello"], Effect.gen(function*() {
    const slow = yield* client.get(`${base}/slow`).pipe(
      Effect.timeout("50 millis"),
      Effect.as("finished"),
      Effect.catch(() => Effect.succeed("timeout"))
    )
    const res = yield* client.get(`${base}/hello`)
    return [slow, yield* res.text]
  }))
})

const processes = Effect.gen(function*() {
  const spawner = yield* ChildProcessSpawner
  const fs = yield* FileSystem.FileSystem

  yield* check("process: collect stdout", "hello\n", spawner.string(ChildProcess.make("echo", ["hello"])))

  yield* check("process: exit codes", 3, spawner.exitCode(ChildProcess.make("sh", ["-c", "exit 3"])))

  yield* check("process: stdin from a stream", "fed through stdin", spawner.string(
    ChildProcess.make("cat", [], { stdin: Stream.make(text("fed "), text("through stdin")) })
  ))

  yield* check("process: cwd and env", "value", Effect.gen(function*() {
    const out = yield* spawner.string(ChildProcess.make("sh", ["-c", "printf '%s:' \"$FOO\"; pwd -P"], {
      cwd: config.tmp,
      env: { FOO: "value" },
      extendEnv: true
    }))
    const real = yield* fs.realPath(config.tmp)
    return out === `value:${real}\n` ? "value" : out
  }))

  yield* check("process: shell commands", "a b\n", spawner.string(
    ChildProcess.make("echo \"$GREETING\"", { shell: true, env: { GREETING: "a b" }, extendEnv: true })
  ))

  yield* check("process: pipelines", "a\nb\nc\n", spawner.string(
    ChildProcess.make("printf", ["c\\nb\\na\\n"]).pipe(ChildProcess.pipeTo(ChildProcess.make("sort")))
  ))

  yield* check("process: stdout and stderr stay apart", ["out", "err"], Effect.scoped(Effect.gen(function*() {
    const handle = yield* ChildProcess.make("sh", ["-c", "printf out; printf err >&2"])
    return yield* Effect.all([
      Stream.mkString(Stream.decodeText(handle.stdout)),
      Stream.mkString(Stream.decodeText(handle.stderr))
    ], { concurrency: 2 })
  })))

  yield* check("process: kill sends SIGTERM", { _tag: "Signaled", signal: "SIGTERM" }, Effect.scoped(Effect.gen(function*() {
    const handle = yield* ChildProcess.make("sleep", ["30"])
    yield* Effect.sleep("20 millis")
    yield* handle.kill()
    return yield* handle.exitStatus
  })))

  yield* check("process: forceKillAfter escalates to SIGKILL", "SIGKILL", Effect.scoped(Effect.gen(function*() {
    const handle = yield* ChildProcess.make("sh", ["-c", "trap '' TERM; sleep 30"])
    yield* Effect.sleep("50 millis")
    yield* handle.kill({ forceKillAfter: "100 millis" })
    const status = yield* handle.exitStatus
    return status._tag === "Signaled" ? status.signal : status._tag
  })))

  yield* check("process: a signaled exit code fails", "Unknown", failureTag(
    spawner.exitCode(ChildProcess.make("sh", ["-c", "kill -KILL $$"]))
  ))

  yield* check("process: large output streams through", 2 << 20, Effect.gen(function*() {
    const input = Stream.make(new Uint8Array(1 << 20).fill(97), new Uint8Array(1 << 20).fill(98))
    const out = yield* spawner.string(ChildProcess.make("cat", [], { stdin: input }))
    return out.length
  }))

  yield* check("process: a missing command fails with NotFound", "NotFound", failureTag(
    spawner.string(ChildProcess.make("rune-platform-no-such-command"))
  ))
})

const sqlite = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const fs = yield* FileSystem.FileSystem
  yield* sql`CREATE TABLE people (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, photo BLOB)`

  yield* check("sqlite: insert and select", [{ id: 1, name: "ada" }, { id: 2, name: "grace" }], Effect.gen(function*() {
    yield* sql`INSERT INTO people ${sql.insert([{ name: "ada" }, { name: "grace" }])}`
    return yield* sql`SELECT id, name FROM people ORDER BY id`
  }))

  yield* check("sqlite: a failed transaction rolls back", [2, "boom"], Effect.gen(function*() {
    const failed = yield* sql.withTransaction(Effect.gen(function*() {
      yield* sql`INSERT INTO people ${sql.insert({ name: "linus" })}`
      return yield* Effect.fail("boom")
    })).pipe(Effect.flip)
    const [{ n }] = yield* sql<{ n: number }>`SELECT count(*) AS n FROM people`
    return [n, failed]
  }))

  yield* check("sqlite: unique violations are classified", "UniqueViolation", failureTag(
    sql`INSERT INTO people ${sql.insert({ name: "ada" })}`
  ))

  yield* check("sqlite: blobs and nulls round trip", [[1, 2, 3], null], Effect.gen(function*() {
    yield* sql`UPDATE people SET photo = ${new Uint8Array([1, 2, 3])} WHERE name = 'ada'`
    const rows = yield* sql<{ photo: Uint8Array | null }>`SELECT photo FROM people ORDER BY id`
    return [Array.from(rows[0].photo!), rows[1].photo]
  }))

  yield* check("sqlite: safe integers", "9007199254740993", Effect.map(
    sql<{ big: bigint }>`SELECT 9007199254740993 AS big`.pipe(Effect.provideService(SqlClient.SafeIntegers, true)),
    (rows) => String(rows[0].big)
  ))

  yield* check("sqlite: values and raw results", [[["ada"], ["grace"]], 1], Effect.gen(function*() {
    const values = yield* sql`SELECT name FROM people ORDER BY id`.values
    const raw = (yield* sql`DELETE FROM people WHERE name = 'grace'`.raw) as { changes: number }
    return [values, raw.changes]
  }))

  yield* check("sqlite: backup", 1, Effect.gen(function*() {
    const client = yield* RuneSqliteClient.SqliteClient
    const target = `${config.tmp}/backup.sqlite`
    yield* client.backup(target)
    return (yield* fs.exists(target)) ? 1 : 0
  }))
})

const sockets = Effect.gen(function*() {
  yield* check("socket: TCP round trip", "ping", Effect.scoped(Effect.gen(function*() {
    const socket = yield* RuneSocket.makeNet({ host: "127.0.0.1", port: config.tcpPort })
    const reader = yield* socket.reader
    const writer = yield* socket.writer
    yield* writer.write("ping")
    const chunks = yield* reader.pull
    return chunks.map((c) => typeof c === "string" ? c : decode(c)).join("")
  })))

  yield* check("socket: a refused TCP connection fails to open", "SocketOpenError", Effect.scoped(Effect.gen(function*() {
    const socket = yield* RuneSocket.makeNet({ host: "127.0.0.1", port: 1 })
    return yield* failureTag(socket.reader)
  })))

  yield* check("socket: TCP end of stream closes cleanly", ["hello", "SocketCloseError", 1000], Effect.scoped(Effect.gen(function*() {
    const socket = yield* RuneSocket.makeNet({ host: "127.0.0.1", port: config.greetingPort })
    const reader = yield* socket.reader
    let received = ""
    for (;;) {
      const result = yield* Effect.result(reader.pull)
      if (result._tag === "Failure") {
        const reason = result.failure.reason
        return [received, reason._tag, reason._tag === "SocketCloseError" ? reason.code : 0]
      }
      received += result.success.map((c) => typeof c === "string" ? c : decode(c)).join("")
    }
  })))

  yield* check("socket: WebSocket close from the server", ["SocketCloseError", 4000, "done"], Effect.scoped(Effect.gen(function*() {
    const socket = yield* Socket.makeWebSocket(config.ws).pipe(Effect.provide(RuneSocket.layerWebSocketConstructor))
    const reader = yield* socket.reader
    const writer = yield* socket.writer
    yield* writer.write("bye")
    const error = yield* Effect.flip(reader.pull)
    const reason = error.reason
    return [reason._tag, reason._tag === "SocketCloseError" ? reason.code : 0, reason._tag === "SocketCloseError" ? reason.closeReason : ""]
  })))

  yield* check("socket: the WebSocket class reports its lifecycle", ["open:1", "message:echo:x", "close:1000:3"], Effect.callback<Array<string>>((resume) => {
    const log: Array<string> = []
    const ws = new RuneSocket.WebSocket(config.ws)
    ws.onopen = () => {
      log.push(`open:${ws.readyState}`)
      ws.send("x")
    }
    ws.onmessage = (event) => {
      log.push(`message:${String(event.data)}`)
      ws.close(1000)
    }
    ws.onclose = (event) => {
      log.push(`close:${event.code}:${ws.readyState}`)
      resume(Effect.succeed(log))
    }
  }))

  yield* check("socket: WebSocket text and binary", ["echo:hi", [1, 2, 3]], Effect.scoped(Effect.gen(function*() {
    const socket = yield* Socket.makeWebSocket(config.ws).pipe(Effect.provide(RuneSocket.layerWebSocketConstructor))
    const reader = yield* socket.reader
    const writer = yield* socket.writer
    yield* writer.write("hi")
    const [first] = yield* reader.pull
    yield* writer.write(new Uint8Array([1, 2, 3]))
    const [second] = yield* reader.pull
    return [first, typeof second === "string" ? second : Array.from(second)]
  })))
})

const services = Layer.mergeAll(RuneServices.layer, RuneHttpClient.layer)

const suite = Effect.gen(function*() {
  yield* check("path: resolve and file URLs", [true, "file:///tmp/a%20b/c%23d.txt", "/tmp/a b/c#d.txt"], paths)
  yield* files
  yield* check("stdio: arguments, terminals and output", [true, "boolean", true], Effect.gen(function*() {
    const stdio = yield* Stdio.Stdio
    const args = yield* stdio.args
    const terminal = yield* stdio.stdoutIsTerminal
    yield* Stream.run(Stream.make(new Uint8Array(0)), stdio.stdout())
    yield* Stream.run(Stream.make(new Uint8Array(0)), stdio.stdout())
    return [args.every((a) => typeof a === "string"), typeof terminal, true]
  }))
  yield* check("kvs: file system store", ["ada", "raw", 2, false], keyValue(
    RuneKeyValueStore.layerFileSystem(`${config.tmp}/kv`)
  ))
  yield* check("kvs: SQLite store", ["ada", "raw", 2, false], keyValue(
    RuneKeyValueStore.layerSqlite({ filename: `${config.tmp}/kv.sqlite` })
  ))
  yield* http
  yield* processes
  yield* sqlite.pipe(Effect.provide(RuneSqliteClient.layer({ filename: `${config.tmp}/test.sqlite` })))
  yield* sockets
  yield* workers(check, config.tmp)
  yield* httpServer(check, config.tmp)
  yield* crypto(check)
  yield* terminal(check)
  yield* dns(check)
}).pipe(Effect.provide(services))

const Tick = UiSchema.TaggedEnum({ Pressed: {} })
const Ticker = Rune.component({ name: "Ticker", model: Schema.Number, message: Tick }).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, n) => h.row.style({ id: "tick" }).on("press", Tick.Pressed()).children(h.text(String(n)))
})

// The test server records what arrives; Rust checks the frames once the suite is done.
const devtools = check("devtools: the message log streams to the server", "2", Effect.gen(function*() {
  const t = yield* RuneTest.mount(Ticker, {})
  yield* t.press("tick")
  yield* t.press("tick")
  yield* Effect.sleep("300 millis")
  return t.text("tick")
}).pipe(Effect.scoped, Effect.provide(RuneDevTools.layer({ server: config.devtools }))))

Effect.runPromise(Effect.andThen(suite, devtools)).then(
  () => {
    state.report = state.rows.map((r) => `${r.ok ? "ok" : "FAIL"}\t${r.name}\t${r.detail}`).join("\n")
    state.done = true
  },
  (error) => {
    state.report = `FAIL\tsuite\t${String(error)}`
    state.done = true
  }
)
