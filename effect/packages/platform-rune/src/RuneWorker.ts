import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Scope from "effect/Scope"
import * as Worker from "effect/workers/Worker"
import { WorkerError, WorkerReceiveError } from "effect/workers/WorkerError"
import { decode, encode } from "./internal/clone.ts"
import { messageOf, natives, type WorkerEvent, type WorkerSource } from "./internal/native.ts"

/**
 * What a worker runs: the name of a bundle the host registered with
 * `rune_effect_platform::bundled_worker!` (or `register_worker`), a bundled file, or source.
 */
export type Entry = string | { readonly path: string } | { readonly source: string }

export interface Listener {
  readonly message?: ((message: unknown) => void) | undefined
  readonly error?: ((cause: unknown) => void) | undefined
  readonly exit?: ((code: number) => void) | undefined
}

/**
 * A worker thread with its own engine and the platform natives. Messages are structured
 * clones; array buffers in `transfer` are detached here once sent.
 */
export class RuneWorker {
  readonly name: string
  readonly #id: number
  #exitCode: number | undefined = undefined
  readonly #pending: Array<{ readonly type: "message" | "error"; readonly value: unknown }> = []
  readonly #listeners = new Set<Listener>()

  constructor(entry: Entry, options?: { readonly name?: string | undefined }) {
    const source: WorkerSource = typeof entry === "string" ? { name: entry } : entry
    this.name = options?.name ?? (typeof entry === "string" ? entry : "worker")
    this.#id = natives().worker.spawn(source, this.name)
    void this.#pump()
  }

  get exitCode(): number | undefined {
    return this.#exitCode
  }

  postMessage(message: unknown, transfer?: ReadonlyArray<unknown>): void {
    if (this.#exitCode !== undefined) return
    const wire = encode(message, transfer)
    natives().worker.post(this.#id, wire.data, wire.buffers)
  }

  terminate(): void {
    if (this.#exitCode === undefined) natives().worker.terminate(this.#id)
  }

  /** Delivers what arrived before the first listener, then every later event. */
  listen(listener: Listener): () => void {
    this.#listeners.add(listener)
    const pending = this.#pending.splice(0)
    for (const event of pending) this.#emit(event.type, event.value)
    if (this.#exitCode !== undefined) this.#notifyExit(this.#exitCode)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  #notifyExit(code: number): void {
    this.#exitCode = code
    for (const listener of this.#listeners) {
      try {
        listener.exit?.(code)
      } catch (error) {
        console.error(error)
      }
    }
  }

  #emit(type: "message" | "error", value: unknown): void {
    if (this.#listeners.size === 0) {
      this.#pending.push({ type, value })
      return
    }
    for (const listener of this.#listeners) {
      try {
        listener[type]?.(value)
      } catch (error) {
        console.error(error)
      }
    }
  }

  #deliver(event: WorkerEvent): void {
    switch (event.type) {
      case "message": {
        let message: unknown
        try {
          message = decode(event)
        } catch (cause) {
          this.#emit("error", cause)
          return
        }
        this.#emit("message", message)
        return
      }
      case "error":
        this.#emit("error", new Error(event.message))
        return
      case "exit":
        this.#notifyExit(event.code)
    }
  }

  async #pump(): Promise<void> {
    const workers = natives().worker
    for (;;) {
      let event: WorkerEvent | undefined
      try {
        event = await workers.next(this.#id)
      } catch (cause) {
        event = { type: "error", message: messageOf(cause) }
      }
      if (event === undefined) break
      this.#deliver(event)
    }
    if (this.#exitCode === undefined) this.#deliver({ type: "exit", code: 1 })
    workers.drop(this.#id)
  }
}

/** Starts a worker running `entry`. */
export const spawn = (entry: Entry, options?: { readonly name?: string | undefined }): RuneWorker =>
  new RuneWorker(entry, options)

const receiveError = (message: string, cause?: unknown) =>
  new WorkerError({ reason: new WorkerReceiveError({ message, cause }) })

export const layerPlatform: Layer.Layer<Worker.WorkerPlatform> = Layer.succeed(Worker.WorkerPlatform)(
  Worker.makePlatform<RuneWorker>()({
    setup({ scope, worker }) {
      const exited = Deferred.makeUnsafe<void, WorkerError>()
      const stop = worker.listen({ exit: () => Deferred.doneUnsafe(exited, Exit.void) })
      return Effect.flatMap(Worker.CloseTimeout, (closeTimeout) =>
        Effect.as(
          Scope.addFinalizer(
            scope,
            Effect.suspend(() => {
              worker.postMessage([1])
              return Deferred.await(exited)
            }).pipe(
              Effect.timeout(closeTimeout),
              Effect.catchCause(() => Effect.sync(() => worker.terminate())),
              Effect.ensuring(Effect.sync(stop))
            )
          ),
          worker
        ))
    },
    listen({ deferred, emit, port, scope }) {
      const stop = port.listen({
        message: emit,
        error: (cause) => Deferred.doneUnsafe(deferred, receiveError("An error event was emitted", cause)),
        exit: (code) => Deferred.doneUnsafe(deferred, receiveError("The worker has exited with code: " + code))
      })
      return Scope.addFinalizer(scope, Effect.sync(stop))
    }
  })
)

/** The worker platform with a spawner, such as `(id) => RuneWorker.spawn("hasher")`. */
export const layer = (
  spawn: (id: number) => RuneWorker
): Layer.Layer<Worker.WorkerPlatform | Worker.Spawner> =>
  Layer.merge(
    Worker.layerSpawner(spawn),
    layerPlatform
  )
