import type { FileSystem } from "effect/FileSystem"
import * as Layer from "effect/Layer"
import type { Path } from "effect/Path"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import type { Stdio } from "effect/Stdio"
import type { Terminal } from "effect/Terminal"
import * as RuneChildProcessSpawner from "./RuneChildProcessSpawner.ts"
import * as RuneFileSystem from "./RuneFileSystem.ts"
import * as RunePath from "./RunePath.ts"
import * as RuneStdio from "./RuneStdio.ts"
import * as RuneTerminal from "./RuneTerminal.ts"

export type RuneServices = ChildProcessSpawner | FileSystem | Path | Stdio | Terminal

/** Child processes, file system, path, stdio and terminal backed by the host natives, as `NodeServices`. */
export const layer: Layer.Layer<RuneServices> = Layer.provideMerge(
  RuneChildProcessSpawner.layer,
  Layer.mergeAll(RuneFileSystem.layer, RunePath.layer, RuneStdio.layer, RuneTerminal.layer)
)
