import type { FileSystem } from "effect/FileSystem"
import * as Layer from "effect/Layer"
import type { Path } from "effect/Path"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import type { Stdio } from "effect/Stdio"
import * as RuneChildProcessSpawner from "./RuneChildProcessSpawner.ts"
import * as RuneFileSystem from "./RuneFileSystem.ts"
import * as RunePath from "./RunePath.ts"
import * as RuneStdio from "./RuneStdio.ts"

export type RuneServices = ChildProcessSpawner | FileSystem | Path | Stdio

/** Child processes, file system, path and stdio backed by the host natives. */
export const layer: Layer.Layer<RuneServices> = Layer.provideMerge(
  RuneChildProcessSpawner.layer,
  Layer.mergeAll(RuneFileSystem.layer, RunePath.layer, RuneStdio.layer)
)
