import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Worker from "effect/workers/Worker"
import { describe, expect, it } from "vitest"
import { decode, encode } from "../src/internal/clone.ts"
import type { WorkerEvent } from "../src/internal/native.ts"
import * as RuneWorker from "../src/RuneWorker.ts"

// A fake host whose "worker" speaks the runner's protocol: ready, then an echo per message.
const posted: Array<unknown> = []
const events: Array<WorkerEvent | undefined> = []
let waiting: ((event: WorkerEvent | undefined) => void) | undefined
let exitBeforeReady = false

const emit = (event: WorkerEvent | undefined) => {
  const w = waiting
  waiting = undefined
  if (w !== undefined) w(event)
  else events.push(event)
}
const message = (value: unknown): WorkerEvent => ({ type: "message", ...encode(value) })
const exit = (code: number) => {
  emit({ type: "exit", code })
  emit(undefined)
}

;(globalThis as { __rune_platform?: unknown }).__rune_platform = {
  worker: {
    spawn: () => {
      setTimeout(() => exitBeforeReady ? exit(3) : emit(message([0])))
      return 1
    },
    post: (_id: number, data: string, buffers: ReadonlyArray<Uint8Array>) => {
      const m = decode({ data, buffers }) as ReadonlyArray<unknown>
      posted.push(m)
      if (m[0] === 0) emit(message([1, { echo: m[1] }]))
      else exit(0)
    },
    next: () =>
      events.length > 0
        ? Promise.resolve(events.shift())
        : new Promise<WorkerEvent | undefined>((resolve) => {
          waiting = resolve
        }),
    terminate: () => exit(1),
    drop: () => {}
  }
}

describe("RuneWorker platform", () => {
  it("buffers sends until the worker is ready, and asks it to close with the scope", async () => {
    posted.length = 0
    const program = Effect.scoped(Effect.gen(function*() {
      const platform = yield* Worker.WorkerPlatform
      const worker = yield* platform.spawn<{ readonly echo: unknown }, unknown>(0)
      yield* worker.send({ n: 1n })
      const got = yield* Deferred.make<{ readonly echo: unknown }>()
      yield* Effect.forkScoped(worker.run((m) => Deferred.succeed(got, m)))
      return yield* Deferred.await(got)
    })).pipe(Effect.provide(RuneWorker.layer(() => RuneWorker.spawn("echo"))))
    expect(await Effect.runPromise(program)).toEqual({ echo: { n: 1n } })
    expect(posted).toEqual([[0, { n: 1n }], [1]])
  })

  it("fails the run when the worker exits before it is ready", async () => {
    exitBeforeReady = true
    const program = Effect.scoped(Effect.gen(function*() {
      const platform = yield* Worker.WorkerPlatform
      const worker = yield* platform.spawn<unknown, unknown>(0)
      return yield* Effect.flip(worker.run(() => Effect.void))
    })).pipe(Effect.provide(RuneWorker.layer(() => RuneWorker.spawn("echo"))))
    const error = await Effect.runPromise(program)
    exitBeforeReady = false
    expect(error.reason._tag).toBe("WorkerReceiveError")
    expect(error.message).toBe("The worker has exited with code: 3")
  })

  it("delivers events that arrive before the first listener", async () => {
    const worker = RuneWorker.spawn({ source: "" })
    await new Promise((resolve) => setTimeout(resolve, 5))
    const seen: Array<unknown> = []
    worker.listen({ message: (m) => seen.push(m) })
    expect(seen).toEqual([[0]])
    worker.terminate()
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(worker.exitCode).toBe(1)
  })
})
