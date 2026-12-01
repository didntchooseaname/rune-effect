import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Layer from "effect/Layer"
import * as Scope from "effect/Scope"
import { WorkerError, WorkerReceiveError, WorkerSpawnError } from "effect/workers/WorkerError"
import * as WorkerRunner from "effect/workers/WorkerRunner"
import { decode, encode, type Wire } from "./internal/clone.ts"
import { workerSelf } from "./internal/native.ts"

const receiveError = (message: string, cause: unknown) =>
  new WorkerError({ reason: new WorkerReceiveError({ message, cause }) })

/** The worker side of `RuneWorker`: run it in a worker entry, such as an RPC server's. */
export const layer: Layer.Layer<WorkerRunner.WorkerRunnerPlatform> = Layer.succeed(WorkerRunner.WorkerRunnerPlatform)({
  start<O = unknown, I = unknown>() {
    return Effect.gen(function*() {
      const self = workerSelf()
      if (self === undefined) {
        return yield* new WorkerError({
          reason: new WorkerSpawnError({ message: "not in a worker" })
        })
      }

      const sendRaw = (message: unknown, transfers?: ReadonlyArray<unknown>) => {
        const wire = encode(message, transfers)
        self.post(wire.data, wire.buffers)
      }
      const sendUnsafe = (_portId: number, message: O, transfers?: ReadonlyArray<unknown>) =>
        sendRaw([1, message], transfers)
      const send = (portId: number, message: O, transfers?: ReadonlyArray<unknown>) =>
        Effect.sync(() => sendUnsafe(portId, message, transfers))

      const run = <A, E, R>(
        handler: (portId: number, message: I) => Effect.Effect<A, E, R> | void
      ): Effect.Effect<void, WorkerError, R> =>
        Effect.scopedWith(Effect.fnUntraced(function*(scope) {
          const closeLatch = Deferred.makeUnsafe<void, WorkerError>()
          const trackFiber = Fiber.runIn(scope)
          const services = yield* Effect.context<R>()
          const runFork = Effect.runForkWith(services)
          const onExit = (exit: Exit.Exit<unknown, E>) => {
            if (exit._tag === "Failure" && !Cause.hasInterruptsOnly(exit.cause)) {
              runFork(Effect.logError("unhandled error in worker", exit.cause))
            }
          }
          let active = true
          const onMessage = (message: WorkerRunner.PlatformMessage<I>) => {
            if (message[0] === 0) {
              const result = handler(0, message[1])
              if (Effect.isEffect(result)) {
                const fiber = runFork(result)
                fiber.addObserver(onExit)
                trackFiber(fiber)
              }
            } else {
              active = false
              self.close()
              Deferred.doneUnsafe(closeLatch, Exit.void)
            }
          }
          const pump = async () => {
            while (active) {
              let wire: Wire | undefined
              try {
                wire = await self.next()
              } catch (cause) {
                Deferred.doneUnsafe(closeLatch, receiveError("received error event", cause))
                return
              }
              if (!active) return
              // The parent terminated the worker or closed its side.
              if (wire === undefined) {
                Deferred.doneUnsafe(closeLatch, Exit.void)
                return
              }
              let message: WorkerRunner.PlatformMessage<I>
              try {
                message = decode(wire) as WorkerRunner.PlatformMessage<I>
              } catch (cause) {
                Deferred.doneUnsafe(closeLatch, receiveError("received messageerror event", cause))
                return
              }
              onMessage(message)
            }
          }

          yield* Scope.addFinalizer(scope, Effect.sync(() => {
            active = false
          }))
          void pump()
          sendRaw([0])
          return yield* Deferred.await(closeLatch)
        }))

      return { run, send, sendUnsafe }
    })
  }
})
