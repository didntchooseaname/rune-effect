import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import { natives, toPlatformError } from "./internal/native.ts"
import * as Stdin from "./internal/stdin.ts"

const encoder = new TextEncoder()

const output = (fd: 1 | 2, method: string, options?: { readonly endOnDone?: boolean | undefined }) => {
  const sink = Sink.forEach((chunk: string | Uint8Array) =>
    Effect.tryPromise({
      try: () => {
        const n = natives()
        return n.stream.write(n.sys.stdio(fd), typeof chunk === "string" ? encoder.encode(chunk) : chunk)
      },
      catch: toPlatformError("Stdio", method)
    })
  )
  return options?.endOnDone === true
    ? Sink.mapEffectEnd(sink, (end) => Effect.as(Effect.sync(() => natives().stream.end(natives().sys.stdio(fd))), end))
    : sink
}

/** The host process's arguments and standard streams; output sinks close their stream when asked. */
export const layer: Layer.Layer<Stdio.Stdio> = Layer.sync(Stdio.Stdio, () => {
  const sys = natives().sys
  const read = Effect.flatMap(
    Effect.mapError(Stdin.next, toPlatformError("Stdio", "stdin")),
    (chunk) => chunk === undefined ? Cause.done() : Effect.succeed([chunk] as const)
  )
  return Stdio.make({
    args: Effect.sync(() => sys.args().slice(1)),
    stdinIsTerminal: Effect.sync(() => sys.isTerminal(0)),
    stdoutIsTerminal: Effect.sync(() => sys.isTerminal(1)),
    stderrIsTerminal: Effect.sync(() => sys.isTerminal(2)),
    stdout: (options) => output(1, "stdout", options),
    stderr: (options) => output(2, "stderr", options),
    stdin: Stream.fromPull(Effect.succeed(read))
  })
})
