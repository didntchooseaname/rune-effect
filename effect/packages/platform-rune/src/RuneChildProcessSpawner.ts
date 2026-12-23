import * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as ChildProcess from "effect/process/ChildProcess"
import type { ChildProcessHandle, ExitStatus } from "effect/process/ChildProcessSpawner"
import {
  ChildProcessSpawner,
  ExitCode,
  make as makeSpawner,
  makeHandle,
  ProcessId
} from "effect/process/ChildProcessSpawner"
import * as CommandLine from "effect/process/CommandLine"
import * as Redacted from "effect/Redacted"
import * as Scope from "effect/Scope"
import * as Sink from "effect/Sink"
import * as Stream from "effect/Stream"
import { natives, toPlatformError } from "./internal/native.ts"

type Io = "pipe" | "inherit" | "ignore"
type RawExit = { readonly code?: number; readonly signal?: string }

const unwrap = (value: string | Redacted.Redacted<string>): string =>
  Redacted.isRedacted(value) ? Redacted.value(value) : value

const describe = (command: ChildProcess.StandardCommand) =>
  CommandLine.display([command.command, ...command.args])

const badArgument = (description: string) =>
  PlatformError.badArgument({ module: "ChildProcess", method: "spawn", description })

const failure = (command: ChildProcess.StandardCommand, method: string) =>
  toPlatformError("ChildProcess", method, describe(command))

/** Reads a native stream handle until it ends. */
const readStream = (id: number | undefined, onError: (cause: unknown) => PlatformError.PlatformError) => {
  if (id === undefined) return Stream.empty
  const pull = Effect.flatMap(
    Effect.tryPromise({ try: () => natives().stream.read(id), catch: onError }),
    (chunk) => chunk === undefined ? Cause.done() : Effect.succeed([chunk] as const)
  )
  return Stream.fromPull(Effect.succeed(pull))
}

const writeSink = (
  id: number | undefined,
  endOnDone: boolean,
  onError: (cause: unknown) => PlatformError.PlatformError
): Sink.Sink<void, Uint8Array, never, PlatformError.PlatformError> => {
  if (id === undefined) return Sink.drain
  const sink = Sink.forEach((chunk: Uint8Array) =>
    Effect.tryPromise({ try: () => natives().stream.write(id, chunk), catch: onError })
  )
  return endOnDone ? Sink.mapEffectEnd(sink, (end) => Effect.as(Effect.sync(() => natives().stream.end(id)), end)) : sink
}

// A failed input stream or unforwarded sink in any stage fails the whole pipeline.
interface Pipeline {
  readonly failure: Deferred.Deferred<never, PlatformError.PlatformError>
  readonly feeders: Array<Fiber.Fiber<unknown>>
}

const makePipeline = (): Pipeline => ({ failure: Deferred.makeUnsafe(), feeders: [] })

const resolveStdin = (options: ChildProcess.CommandOptions): ChildProcess.StdinConfig => {
  const fallback: ChildProcess.StdinConfig = { stream: "pipe", endOnDone: true }
  if (options.stdin === undefined) return fallback
  if (typeof options.stdin !== "object" || Stream.isStream(options.stdin)) return { ...fallback, stream: options.stdin }
  return { stream: options.stdin.stream, endOnDone: options.stdin.endOnDone ?? true }
}

const resolveOutput = (options: ChildProcess.CommandOptions, name: "stdout" | "stderr") => {
  const option = options[name]
  if (option === undefined) return "pipe" as const
  if (typeof option !== "object" || Sink.isSink(option)) return option
  return option.stream ?? "pipe"
}

const ioOf = (option: ChildProcess.CommandInput | ChildProcess.CommandOutput): Io | undefined => {
  if (typeof option === "number") return undefined
  if (typeof option !== "string") return "pipe"
  return option === "overlapped" ? "pipe" : option
}

const sourceFd = (from: ChildProcess.PipeFromOption | undefined): 1 | 2 | "all" | undefined =>
  from === undefined || from === "stdout" ? 1 : from === "stderr" ? 2 : from === "all" ? "all" : undefined

const isDiscarded = (forwarded: 1 | 2 | "all" | undefined, fd: 1 | 2) =>
  forwarded !== undefined && forwarded !== "all" && forwarded !== fd

const shellCommand = (shell: string | true, script: string, platform: string): readonly [string, Array<string>] => {
  if (platform === "win32") {
    return [shell === true ? "cmd.exe" : shell, ["/d", "/s", "/c", script]]
  }
  return [shell === true ? "/bin/sh" : shell, ["-c", script]]
}

const make = Effect.gen(function*() {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const n = natives()
  const platform = n.sys.platform()

  const spawnCommand = (
    cmd: ChildProcess.Command,
    forwarded?: 1 | 2 | "all",
    parent?: Pipeline
  ): Effect.Effect<ChildProcessHandle, PlatformError.PlatformError, Scope.Scope> =>
    cmd._tag === "StandardCommand" ? spawnStandard(cmd, forwarded, parent) : spawnPiped(cmd)

  const spawnStandard = Effect.fnUntraced(function*(
    cmd: ChildProcess.StandardCommand,
    forwarded: 1 | 2 | "all" | undefined,
    parent: Pipeline | undefined
  ) {
    const options = cmd.options
    const shell = options.shell === undefined || options.shell === false ? undefined : options.shell
    if (shell !== undefined && cmd.args.length > 0) {
      return yield* Effect.fail(
        badArgument("The shell option cannot be combined with arguments; pass the whole script as the command")
      )
    }
    if (options.additionalFds !== undefined && Object.keys(options.additionalFds).length > 0) {
      return yield* Effect.fail(badArgument("Additional file descriptors are not supported by the Rune spawner"))
    }
    const stdinConfig = resolveStdin(options)
    const stdoutOption = resolveOutput(options, "stdout")
    const stderrOption = resolveOutput(options, "stderr")
    const stdio = [ioOf(stdinConfig.stream), ioOf(stdoutOption), ioOf(stderrOption)] as const
    const invalid = stdio.findIndex((io) => io === undefined)
    if (invalid !== -1) {
      const name = ["stdin", "stdout", "stderr"][invalid]
      return yield* Effect.fail(badArgument(`Inheriting file descriptors is not supported (${name})`))
    }
    const [stdinIo, stdoutIo, stderrIo] = stdio.map((io, fd) =>
      fd > 0 && isDiscarded(forwarded, fd as 1 | 2) && !Sink.isSink(fd === 1 ? stdoutOption : stderrOption)
        ? "ignore"
        : io!
    )

    const cwd = options.cwd === undefined
      ? undefined
      : yield* Effect.as(fs.access(options.cwd), path.resolve(options.cwd))
    let env: Array<readonly [string, string]> | undefined
    if (options.env !== undefined) {
      const merged = new Map<string, string>(options.extendEnv === true ? n.sys.env() : [])
      for (const [key, value] of Object.entries(options.env)) {
        if (value === undefined) merged.delete(key)
        else merged.set(key, unwrap(value))
      }
      env = Array.from(merged)
    }
    const [command, args] = shell === undefined
      ? [cmd.command, cmd.args.map(unwrap)] as const
      : shellCommand(shell, cmd.command, platform)
    const group = platform !== "win32" && options.detached !== false

    const control = (pid: number, exitSignal: Deferred.Deferred<RawExit, PlatformError.PlatformError>) => {
      const signal = (name: ChildProcess.Signal) =>
        Effect.suspend(() => {
          if (Deferred.isDoneUnsafe(exitSignal) && !group) return Effect.void
          return Effect.try({
            try: () => {
              try {
                n.process.kill(pid, name, group)
              } catch (cause) {
                if (!group) throw cause
                // The group may be gone while the leader lingers, or the reverse.
                if (!Deferred.isDoneUnsafe(exitSignal)) n.process.kill(pid, name, false)
              }
            },
            catch: failure(cmd, "kill")
          })
        })
      const kill = Effect.fnUntraced(function*(killOptions?: ChildProcess.KillOptions) {
        yield* signal(killOptions?.killSignal ?? options.killSignal ?? "SIGTERM")
        const forceAfter = killOptions?.forceKillAfter ?? options.forceKillAfter
        if (forceAfter !== undefined) {
          const exited = yield* Effect.timeoutOption(Deferred.await(exitSignal), forceAfter)
          if (Option.isNone(exited)) yield* signal("SIGKILL")
        }
        yield* Effect.asVoid(Deferred.await(exitSignal))
      })
      return { signal, kill }
    }

    const inputScope = Scope.makeUnsafe()
    let referenced = true
    const closeStreams = (spawned: { readonly [K in "stdin" | "stdout" | "stderr"]?: number }) => {
      for (const id of [spawned.stdin, spawned.stdout, spawned.stderr]) {
        if (id !== undefined) n.stream.close(id)
      }
    }
    const { exitSignal, pid, spawned } = yield* Effect.acquireRelease(
      Effect.tryPromise({
        try: () => {
          const spawned = n.process.spawn({
            command,
            args,
            cwd,
            env,
            stdin: stdinIo,
            stdout: stdoutIo,
            stderr: stderrIo,
            group
          })
          const exitSignal = Deferred.makeUnsafe<RawExit, PlatformError.PlatformError>()
          spawned.exit.then(
            (status) => Deferred.doneUnsafe(exitSignal, Exit.succeed(status)),
            (cause) => Deferred.doneUnsafe(exitSignal, Exit.fail(failure(cmd, "exitCode")(cause)))
          )
          return spawned.pid.then(
            (pid) => ({ pid, spawned, exitSignal }),
            (cause) => {
              closeStreams(spawned)
              throw cause
            }
          )
        },
        catch: failure(cmd, "spawn")
      }),
      Effect.fnUntraced(function*({ exitSignal, pid, spawned }, exit) {
        yield* Scope.close(inputScope, exit)
        closeStreams(spawned)
        if (!referenced) return
        const { kill, signal } = control(pid, exitSignal)
        if (Deferred.isDoneUnsafe(exitSignal)) {
          if (group) yield* Effect.ignore(signal(options.killSignal ?? "SIGTERM"))
          return
        }
        yield* Effect.ignore(kill())
      })
    )
    const { kill } = control(pid, exitSignal)

    const pipeline = parent ?? makePipeline()
    const onError = (name: string) => failure(cmd, name)

    const stdin = writeSink(spawned.stdin, stdinConfig.endOnDone ?? true, onError("fromWritable(stdin)"))
    if (Stream.isStream(stdinConfig.stream)) {
      const feed = Stream.run(
        Stream.tapError(stdinConfig.stream, (error) => Deferred.fail(pipeline.failure, error)),
        stdin
      )
      yield* Scope.provide(inputScope)(Effect.forkScoped(feed))
    }

    const outputs = {
      stdout: readStream(spawned.stdout, onError("fromReadable(stdout)")),
      stderr: readStream(spawned.stderr, onError("fromReadable(stderr)"))
    }
    for (const [fd, name, option] of [[1, "stdout", stdoutOption], [2, "stderr", stderrOption]] as const) {
      if (!Sink.isSink(option)) continue
      if (isDiscarded(forwarded, fd)) {
        const fiber = yield* Scope.provide(inputScope)(Effect.forkScoped(
          Stream.run(outputs[name], option).pipe(Effect.catchCause((cause) => Deferred.failCause(pipeline.failure, cause)))
        ))
        pipeline.feeders.push(fiber)
        outputs[name] = Stream.empty
      } else {
        outputs[name] = Stream.transduce(outputs[name], option)
      }
    }

    const exitStatus = Effect.flatMap(
      Effect.raceFirst(Deferred.await(exitSignal), Deferred.await(pipeline.failure)),
      (raw): Effect.Effect<ExitStatus, PlatformError.PlatformError> => {
        if (Deferred.isDoneUnsafe(pipeline.failure)) return Deferred.await(pipeline.failure)
        return Effect.succeed(
          raw.signal !== undefined
            ? { _tag: "Signaled", signal: raw.signal as ChildProcess.Signal }
            : { _tag: "Exited", code: ExitCode(raw.code ?? -1) }
        )
      }
    )

    const unref = Effect.sync(() => {
      referenced = false
      return Effect.sync(() => {
        referenced = true
      })
    })

    return makeHandle({
      pid: ProcessId(pid),
      exitCode: Effect.flatMap(exitStatus, (status) => toExitCode(status, cmd)),
      exitStatus,
      isRunning: Effect.suspend(() =>
        Deferred.isDoneUnsafe(exitSignal) ? Effect.as(Deferred.await(exitSignal), false) : Effect.succeed(true)
      ),
      kill,
      stdin,
      stdout: outputs.stdout,
      stderr: outputs.stderr,
      all: Stream.merge(outputs.stdout, outputs.stderr),
      getInputFd: () => Sink.drain,
      getOutputFd: () => Stream.empty,
      unref
    })
  })

  const spawnPiped = Effect.fnUntraced(function*(cmd: ChildProcess.PipedCommand) {
    const commands: Array<ChildProcess.StandardCommand> = []
    const pipes: Array<ChildProcess.PipeOptions> = []
    const flatten = (c: ChildProcess.Command): void => {
      if (c._tag === "StandardCommand") {
        commands.push(c)
      } else {
        flatten(c.left)
        pipes.push(c.options)
        flatten(c.right)
      }
    }
    flatten(cmd)
    for (const options of pipes) {
      if (sourceFd(options.from) === undefined || (options.to !== undefined && options.to !== "stdin")) {
        return yield* Effect.fail(badArgument("Pipes between additional file descriptors are not supported"))
      }
    }
    const pipeline = makePipeline()
    const handles: Array<ChildProcessHandle> = []
    for (let i = 0; i < commands.length; i++) {
      const from = i < pipes.length ? sourceFd(pipes[i].from) : undefined
      let command = commands[i]
      if (i > 0) {
        const previous = handles[i - 1]
        const source = sourceFd(pipes[i - 1].from)
        const stream = source === "all" ? previous.all : source === 2 ? previous.stderr : previous.stdout
        command = ChildProcess.make(command.command, command.args, {
          ...command.options,
          stdin: { ...resolveStdin(command.options), stream }
        })
      }
      handles.push(yield* spawnCommand(command, from, pipeline))
    }
    const last = handles[handles.length - 1]
    const exitStatus = yield* Effect.cached(
      Effect.raceFirst(
        Deferred.await(pipeline.failure),
        Effect.tap(last.exitStatus, () => Fiber.awaitAll(pipeline.feeders))
      ).pipe(Effect.flatMap((status) =>
        Deferred.isDoneUnsafe(pipeline.failure) ? Deferred.await(pipeline.failure) : Effect.succeed(status)
      ))
    )
    return makeHandle({
      pid: last.pid,
      exitCode: Effect.flatMap(exitStatus, (status) => toExitCode(status, commands[commands.length - 1])),
      exitStatus,
      isRunning: last.isRunning,
      kill: (options) => Effect.forEach([...handles].reverse(), (h) => Effect.ignore(h.kill(options)), { discard: true }),
      stdin: handles[0].stdin,
      stdout: last.stdout,
      stderr: last.stderr,
      all: last.all,
      getInputFd: last.getInputFd,
      getOutputFd: last.getOutputFd,
      unref: Effect.map(Effect.forEach(handles, (h) => h.unref), (rerefs) =>
        Effect.forEach(rerefs.reverse(), (reref) => reref, { discard: true }))
    })
  })

  return makeSpawner((command) => spawnCommand(command))
})

const toExitCode = (
  status: ExitStatus,
  command: ChildProcess.StandardCommand
): Effect.Effect<ExitCode, PlatformError.PlatformError> =>
  status._tag === "Exited"
    ? Effect.succeed(status.code)
    : Effect.fail(PlatformError.systemError({
      _tag: "Unknown",
      module: "ChildProcess",
      method: "exitCode",
      pathOrDescriptor: describe(command),
      description: `Process interrupted due to receipt of signal: '${status.signal}'`
    }))

export const layer: Layer.Layer<ChildProcessSpawner, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
  ChildProcessSpawner,
  make
)
