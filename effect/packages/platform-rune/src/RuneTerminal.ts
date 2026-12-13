import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import { badArgument } from "effect/PlatformError"
import * as Queue from "effect/Queue"
import * as RcRef from "effect/RcRef"
import type * as Scope from "effect/Scope"
import * as Terminal from "effect/Terminal"
import { parseKeys } from "./internal/keys.ts"
import { natives } from "./internal/native.ts"
import * as Stdin from "./internal/stdin.ts"

const encoder = new TextEncoder()

const defaultShouldQuit = (input: Terminal.UserInput): boolean => {
  const key = input.key
  return key.name === "escape" || (key.ctrl && (key.name === "c" || key.name === "d"))
}

const size = (): Terminal.Size => {
  const s = natives().term.size(1)
  return { columns: s?.[0] ?? 0, rows: s?.[1] ?? 0 }
}

/**
 * The host's terminal: line and key input from stdin, prompts to stdout. Key input puts a
 * Unix terminal in raw mode while a reader is open; elsewhere keys arrive as typed lines.
 */
export const make: (
  shouldQuit?: (input: Terminal.UserInput) => boolean
) => Effect.Effect<Terminal.Terminal, never, Scope.Scope> = Effect.fnUntraced(function*(
  shouldQuit: (input: Terminal.UserInput) => boolean = defaultShouldQuit
) {
  const n = natives()

  const rawMode = yield* RcRef.make({
    acquire: Effect.acquireRelease(
      Effect.sync(() => n.term.setRawMode(true)),
      () => Effect.sync(() => n.term.setRawMode(false))
    ),
    idleTimeToLive: "10 millis"
  })

  const decodeLine = Stdin.utf8Decoder()
  let pending = ""
  let inputEnded = false
  const readLine: Effect.Effect<string, Terminal.QuitError> = Effect.gen(function*() {
    for (;;) {
      const newline = pending.indexOf("\n")
      if (newline >= 0) {
        const line = pending.slice(0, newline).replace(/\r$/, "")
        pending = pending.slice(newline + 1)
        return line
      }
      if (inputEnded) {
        if (pending === "") return yield* new Terminal.QuitError({})
        const last = pending
        pending = ""
        return last
      }
      const chunk = yield* Effect.orElseSucceed(Stdin.next, () => undefined)
      if (chunk === undefined) inputEnded = true
      else pending += decodeLine(chunk)
    }
  })

  const readInput = Effect.gen(function*() {
    const queue = yield* Queue.make<Terminal.UserInput, Cause.Done>()
    yield* RcRef.get(rawMode)
    const decode = Stdin.utf8Decoder()
    const pump = Effect.gen(function*() {
      for (;;) {
        const chunk = yield* Effect.orElseSucceed(Stdin.next, () => undefined)
        if (chunk === undefined) return
        for (const key of parseKeys(decode(chunk))) {
          const input: Terminal.UserInput = {
            input: Option.fromUndefinedOr(key.input),
            key: { name: key.name, ctrl: key.ctrl, meta: key.meta, shift: key.shift }
          }
          Queue.offerUnsafe(queue, input)
          if (shouldQuit(input)) return
        }
      }
    }).pipe(Effect.ensuring(Effect.sync(() => Queue.endUnsafe(queue))))
    yield* Effect.forkScoped(pump)
    return queue as Queue.Dequeue<Terminal.UserInput, Cause.Done>
  })

  const sizes = Effect.gen(function*() {
    const queue = yield* Queue.sliding<Terminal.Size, Cause.Done>(1)
    const id = n.term.resizes()
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        n.stream.close(id)
        Queue.endUnsafe(queue)
      })
    )
    Queue.offerUnsafe(queue, size())
    const watch = Effect.gen(function*() {
      for (;;) {
        const chunk = yield* Effect.tryPromise({
          try: () => n.stream.read(id),
          catch: () => undefined
        })
        if (chunk === undefined) return
        Queue.offerUnsafe(queue, size())
      }
    })
    yield* Effect.forkScoped(watch)
    return queue as Queue.Dequeue<Terminal.Size, Cause.Done>
  })

  const display = (text: string) =>
    Effect.tryPromise({
      try: () => n.stream.write(n.sys.stdio(1), encoder.encode(text)),
      catch: (cause) =>
        badArgument({ module: "Terminal", method: "display", description: "Failed to write prompt to stdout", cause })
    })

  return Terminal.make({
    columns: Effect.sync(() => size().columns),
    rows: Effect.sync(() => size().rows),
    size: sizes,
    readInput,
    readLine,
    display
  })
})

export const layer: Layer.Layer<Terminal.Terminal> = Layer.effect(Terminal.Terminal, make(defaultShouldQuit))
