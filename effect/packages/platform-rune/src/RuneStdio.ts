import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Sink from "effect/Sink"
import * as Stdio from "effect/Stdio"
import * as Stream from "effect/Stream"
import { natives, toPlatformError } from "./internal/native.ts"

const encoder = new TextEncoder()

const output = (fd: 1 | 2, method: string) =>
  Sink.forEach((chunk: string | Uint8Array) =>
    Effect.tryPromise({
      try: () => {
        const n = natives()
        return n.stream.write(n.sys.stdio(fd), typeof chunk === "string" ? encoder.encode(chunk) : chunk)
      },
      catch: toPlatformError("Stdio", method)
    })
  )

/** The host process's arguments and standard streams; output sinks never close them. */
export const layer: Layer.Layer<Stdio.Stdio> = Layer.sync(Stdio.Stdio, () => {
  const sys = natives().sys
  const read = Effect.flatMap(
    Effect.tryPromise({ try: () => natives().stream.read(sys.stdio(0)), catch: toPlatformError("Stdio", "stdin") }),
    (chunk) => chunk === undefined ? Cause.done() : Effect.succeed([chunk] as const)
  )
  return Stdio.make({
    args: Effect.sync(() => sys.args().slice(1)),
    stdinIsTerminal: Effect.sync(() => sys.isTerminal(0)),
    stdoutIsTerminal: Effect.sync(() => sys.isTerminal(1)),
    stderrIsTerminal: Effect.sync(() => sys.isTerminal(2)),
    stdout: () => output(1, "stdout"),
    stderr: () => output(2, "stderr"),
    stdin: Stream.fromPull(Effect.succeed(read))
  })
})
