// A worker entry for the platform suite; `__rune_worker.name` picks what it runs.
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as RpcServer from "effect/rpc/RpcServer"
import * as WorkerRunner from "effect/workers/WorkerRunner"
import { RuneFileSystem, RuneRuntime, RuneWorkerRunner } from "../../src/index.ts"
import { WorkerRpcs } from "./rpcs.ts"

const name = (globalThis as { __rune_worker?: { readonly name: string } }).__rune_worker?.name

const Handlers = WorkerRpcs.toLayer(Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  return WorkerRpcs.of({
    Sum: ({ values }) => Effect.succeed(values.reduce((a, b) => a + b, 0)),
    Exists: ({ path }) => Effect.orDie(fs.exists(path)),
    Fail: () => Effect.fail("refused in the worker")
  })
}))

const rpc = RpcServer.layer(WorkerRpcs).pipe(
  Layer.provide(Handlers),
  Layer.provide(RpcServer.layerProtocolWorkerRunner),
  Layer.provide([RuneWorkerRunner.layer, RuneFileSystem.layer]),
  Layer.launch
)

// Answers each message with `{ echo: message }`.
const echo = Effect.gen(function*() {
  const platform = yield* WorkerRunner.WorkerRunnerPlatform
  const runner = yield* platform.start<unknown, unknown>()
  yield* runner.run((port, message) => runner.send(port, { echo: message }))
}).pipe(Effect.provide(RuneWorkerRunner.layer))

;(name === "rpc" ? rpc : echo).pipe(RuneRuntime.runMain)
