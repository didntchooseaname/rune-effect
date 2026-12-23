import * as PlatformError from "effect/PlatformError"
import { installGlobals } from "./url.ts"

export interface NativeInfo {
  readonly type: string
  readonly mtime?: number
  readonly atime?: number
  readonly birthtime?: number
  readonly dev: string
  readonly ino?: string
  readonly mode: number
  readonly nlink?: string
  readonly uid?: number
  readonly gid?: number
  readonly rdev?: string
  readonly size: string
  readonly blksize?: string
  readonly blocks?: string
}

export type Pairs = ReadonlyArray<readonly [string, string]>

export interface Natives {
  readonly sys: {
    cwd(): string
    tmpdir(): string
    homedir(): string | undefined
    platform(): string
    env(): Pairs
    args(): ReadonlyArray<string>
    pid(): number
    stdio(fd: 0 | 1 | 2): number
    isTerminal(fd: 0 | 1 | 2): boolean
  }
  readonly crypto: {
    digest(hash: string, data: Uint8Array): Uint8Array
    hmac(hash: string, key: Uint8Array, data: Uint8Array): Uint8Array
    hkdf(hash: string, secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array
    pbkdf2(hash: string, secret: Uint8Array, salt: Uint8Array, iterations: number, length: number): Promise<Uint8Array>
    seal(algorithm: string, key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Uint8Array
    open(
      algorithm: string,
      key: Uint8Array,
      nonce: Uint8Array,
      ciphertext: Uint8Array,
      aad: Uint8Array
    ): Uint8Array | undefined
  }
  readonly term: {
    size(fd: 0 | 1 | 2): readonly [columns: number, rows: number] | undefined
    setRawMode(enabled: boolean): boolean
    resizes(): number
  }
  readonly stream: {
    read(id: number): Promise<Uint8Array | undefined>
    write(id: number, chunk: Uint8Array): Promise<void>
    end(id: number): void
    close(id: number): void
  }
  readonly fs: {
    access(path: string, readable: boolean, writable: boolean): Promise<void>
    copy(from: string, to: string, overwrite: boolean, preserveTimestamps: boolean): Promise<void>
    copyFile(from: string, to: string): Promise<void>
    chmod(path: string, mode: number): Promise<void>
    chown(path: string, uid: number, gid: number): Promise<void>
    link(from: string, to: string): Promise<void>
    symlink(target: string, path: string): Promise<void>
    stat(path: string): Promise<NativeInfo>
    lstat(path: string): Promise<NativeInfo>
    mkdir(path: string, recursive: boolean, mode: number | undefined): Promise<void>
    mkdtemp(prefix: string): Promise<string>
    readDir(path: string, recursive: boolean): Promise<Array<string>>
    readDirEntries(path: string): Promise<Array<{ readonly name: string; readonly type: string }>>
    readFile(path: string): Promise<Uint8Array>
    readLink(path: string): Promise<string>
    realPath(path: string): Promise<string>
    remove(path: string, recursive: boolean, force: boolean): Promise<void>
    rename(from: string, to: string): Promise<void>
    truncate(path: string, length: number | undefined): Promise<void>
    utimes(path: string, atimeMs: number, mtimeMs: number): Promise<void>
    writeFile(path: string, data: Uint8Array, flag: string | undefined, mode: number | undefined): Promise<void>
    open(path: string, flag: string, mode: number | undefined, noFollow: boolean): Promise<number>
    close(fd: number): void
    read(fd: number, size: number, position: number | undefined): Promise<Uint8Array>
    write(fd: number, data: Uint8Array, position: number | undefined): Promise<number>
    fstat(fd: number): Promise<NativeInfo>
    ftruncate(fd: number, length: number | undefined): Promise<void>
    fsync(fd: number): Promise<void>
  }
  readonly http: {
    request(
      method: string,
      url: string,
      headers: Pairs,
      body: Uint8Array | undefined,
      streaming: boolean
    ): { readonly id: number; readonly head: Promise<{ readonly status: number; readonly headers: Pairs }> }
  }
  readonly process: {
    spawn(spec: {
      readonly command: string
      readonly args: ReadonlyArray<string>
      readonly cwd: string | undefined
      readonly env: Pairs | undefined
      readonly stdin: "pipe" | "inherit" | "ignore"
      readonly stdout: "pipe" | "inherit" | "ignore"
      readonly stderr: "pipe" | "inherit" | "ignore"
      readonly group: boolean
    }): {
      /** Settles once the process runs, off this thread; the streams can be used before. */
      readonly pid: Promise<number>
      readonly stdin?: number
      readonly stdout?: number
      readonly stderr?: number
      readonly exit: Promise<{ readonly code?: number; readonly signal?: string }>
    }
    kill(pid: number, signal: string, group: boolean): void
  }
  readonly net: {
    lookup(host: string): Promise<ReadonlyArray<string>>
    connect(
      options: { readonly host?: string | undefined; readonly port: number } | { readonly path: string }
    ): { readonly id: number; readonly ready: Promise<void> }
  }
  readonly ws: {
    connect(url: string, protocols: ReadonlyArray<string>, headers: Pairs): number
    next(id: number): Promise<WsEvent | undefined>
    send(id: number, data: string | Uint8Array): void
    close(id: number, code: number | undefined, reason: string | undefined): void
    drop(id: number): void
  }
  readonly sql: {
    open(filename: string, options: {
      readonly readonly: boolean
      readonly cacheSize: number
      readonly busyTimeout: number
      readonly wal: boolean
    }): { readonly id: number; readonly ready: Promise<void> }
    query(id: number, sql: string, params: ReadonlyArray<unknown>, flags: {
      readonly cached: boolean
      readonly raw: boolean
      readonly safeIntegers: boolean
    }): Promise<SqlResult>
    exec(id: number, sql: string): Promise<{ readonly tx: boolean }>
    backup(id: number, destination: string): Promise<{ readonly totalPages: number; readonly remainingPages: number }>
    close(id: number): void
  }
  readonly server: {
    listen(
      options: { readonly host?: string | undefined; readonly port?: number | undefined } | { readonly path: string }
    ): {
      readonly id: number
      readonly ready: Promise<{ readonly address: string; readonly port: number } | { readonly path: string }>
    }
    next(id: number): Promise<ServerRequestEvent | undefined>
    read(id: number, request: number): Promise<Uint8Array | undefined>
    respond(
      id: number,
      request: number,
      status: number,
      statusText: string | undefined,
      headers: Pairs,
      body: Uint8Array | undefined,
      streaming: boolean
    ): { readonly stream?: number; readonly done: Promise<void> }
    discard(id: number, request: number): void
    close(id: number): Promise<void>
    destroy(id: number): void
    drop(id: number): void
  }
  readonly worker: {
    spawn(source: WorkerSource, label: string | undefined): number
    post(id: number, data: string, buffers: ReadonlyArray<Uint8Array>): void
    next(id: number): Promise<WorkerEvent | undefined>
    terminate(id: number): void
    drop(id: number): void
  }
}

export interface ServerRequestEvent {
  readonly id: number
  readonly method: string
  readonly url: string
  readonly version: string
  readonly headers: Pairs
  readonly remote?: string | undefined
  readonly body: boolean
}

export type WorkerSource =
  | { readonly name: string }
  | { readonly path: string }
  | { readonly source: string }

export interface WorkerMessage {
  readonly data: string
  readonly buffers: ReadonlyArray<Uint8Array>
}

export type WorkerEvent =
  | { readonly type: "message"; readonly data: string; readonly buffers: ReadonlyArray<Uint8Array> }
  | { readonly type: "error"; readonly message: string }
  | { readonly type: "exit"; readonly code: number }

/** What a worker engine installs as `globalThis.__rune_worker`. */
export interface WorkerSelf {
  readonly name: string
  post(data: string, buffers: ReadonlyArray<Uint8Array>): void
  next(): Promise<WorkerMessage | undefined>
  close(): void
}

export const workerSelf = (): WorkerSelf | undefined => (globalThis as { __rune_worker?: WorkerSelf }).__rune_worker

export type WsEvent =
  | { readonly type: "open"; readonly protocol: string }
  | { readonly type: "message"; readonly data: string | Uint8Array }
  | { readonly type: "error"; readonly message: string }
  | { readonly type: "close"; readonly code: number; readonly reason: string; readonly wasClean: boolean }

export type SqlResult =
  | {
    readonly columns: ReadonlyArray<string>
    readonly rows: ReadonlyArray<ReadonlyArray<unknown>>
    readonly tx: boolean
  }
  | { readonly changes: number; readonly lastInsertRowid: unknown; readonly tx: boolean }

let cached: Natives | undefined

/** The host natives; throws when the host did not install them. */
export const natives = (): Natives => {
  if (cached !== undefined) return cached
  const found = (globalThis as { __rune_platform?: Natives }).__rune_platform
  if (found === undefined) {
    throw new Error("@effect/platform-rune: the host did not install rune_effect_platform::install")
  }
  installGlobals()
  return cached = found
}

const systemTags = new Set<string>([
  "AlreadyExists",
  "BadResource",
  "Busy",
  "DirectoryNotEmpty",
  "InvalidData",
  "NotFound",
  "PermissionDenied",
  "TimedOut",
  "UnexpectedEof",
  "Unknown",
  "WouldBlock",
  "WriteZero"
])

export const messageOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause)

/** Natives report failures as `"<Tag>: <description>"`. */
export const parseFailure = (cause: unknown): { readonly tag: string; readonly description: string } => {
  const message = messageOf(cause)
  const match = /^([A-Za-z]+): ([\s\S]*)$/.exec(message)
  if (match !== null && (match[1] === "BadArgument" || systemTags.has(match[1]))) {
    return { tag: match[1], description: match[2] }
  }
  return { tag: cause instanceof TypeError ? "BadArgument" : "Unknown", description: message }
}

export const toPlatformError = (
  module: string,
  method: string,
  pathOrDescriptor?: string | number | undefined
) =>
(cause: unknown): PlatformError.PlatformError => {
  const { description, tag } = parseFailure(cause)
  if (tag === "BadArgument") {
    return PlatformError.badArgument({ module, method, description, cause })
  }
  return PlatformError.systemError({
    _tag: tag as PlatformError.SystemErrorTag,
    module,
    method,
    description,
    pathOrDescriptor,
    cause
  })
}
