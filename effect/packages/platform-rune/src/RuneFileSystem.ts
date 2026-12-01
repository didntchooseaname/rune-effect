import * as ByteSize from "effect/ByteSize"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as PlatformError from "effect/PlatformError"
import * as Stream from "effect/Stream"
import { type NativeInfo, natives, toPlatformError } from "./internal/native.ts"

const call = <A>(method: string, pathOrDescriptor: string | number | undefined, f: () => Promise<A>) =>
  Effect.tryPromise({ try: f, catch: toPlatformError("FileSystem", method, pathOrDescriptor) })

const badArgument = (method: string, description: string) =>
  PlatformError.badArgument({ module: "FileSystem", method, description })

const date = (ms: number | undefined) => ms === undefined ? Option.none() : Option.some(new Date(ms))
const big = (s: string | undefined) => s === undefined ? Option.none() : Option.some(BigInt(s))

const makeInfo = (i: NativeInfo): FileSystem.File.Info => ({
  type: i.type as FileSystem.File.Type,
  mtime: date(i.mtime),
  atime: date(i.atime),
  birthtime: date(i.birthtime),
  dev: BigInt(i.dev),
  ino: big(i.ino),
  mode: i.mode,
  nlink: big(i.nlink),
  uid: Option.fromNullishOr(i.uid),
  gid: Option.fromNullishOr(i.gid),
  rdev: big(i.rdev),
  size: ByteSize.bytes(BigInt(i.size)),
  blksize: i.blksize === undefined ? Option.none() : Option.some(ByteSize.bytes(BigInt(i.blksize))),
  blocks: big(i.blocks)
})

const toNumber = (method: string, value: bigint) =>
  value <= BigInt(Number.MAX_SAFE_INTEGER)
    ? Effect.succeed(Number(value))
    : Effect.fail(badArgument(method, `position exceeds the safe integer range: ${value}`))

const negativePosition = (method: string) => badArgument(method, "Cannot read before the start of the file")

class FileImpl implements FileSystem.File {
  readonly [FileSystem.FileTypeId]: typeof FileSystem.FileTypeId = FileSystem.FileTypeId
  readonly fd: number
  readonly append: boolean
  private position = BigInt(0)

  constructor(fd: number, append: boolean) {
    this.fd = fd
    this.append = append
  }

  get stat() {
    return Effect.map(call("stat", this.fd, () => natives().fs.fstat(this.fd)), makeInfo)
  }

  get sync() {
    return call("sync", this.fd, () => natives().fs.fsync(this.fd))
  }

  seek(offset: bigint, from: FileSystem.SeekMode) {
    return Effect.suspend(() => {
      const position = from === "start" ? offset : this.position + offset
      if (position < BigInt(0)) return Effect.fail(badArgument("seek", "Cannot seek before the start of the file"))
      this.position = position
      return Effect.succeed(position)
    })
  }

  private readChunk(method: string, size: number, explicit: bigint | undefined) {
    return Effect.suspend(() => {
      if (explicit !== undefined && explicit < BigInt(0)) return Effect.fail(negativePosition(method))
      const at = explicit ?? this.position
      return Effect.flatMap(toNumber(method, at), (position) =>
        Effect.map(call(method, this.fd, () => natives().fs.read(this.fd, size, position)), (bytes) => {
          if (explicit === undefined) this.position = at + BigInt(bytes.length)
          return bytes
        }))
    })
  }

  read(buffer: Uint8Array, options?: FileSystem.File.ReadOptions) {
    return Effect.map(this.readChunk("read", buffer.length, options?.position), (bytes) => {
      buffer.set(bytes)
      return bytes.length
    })
  }

  readAlloc(size: number, options?: FileSystem.File.ReadOptions) {
    if (!Number.isInteger(size) || size < 0) {
      return Effect.fail(badArgument("readAlloc", "size must be a non-negative integer"))
    }
    return Effect.map(
      this.readChunk("readAlloc", size, options?.position),
      (bytes) => bytes.length === 0 ? Option.none<Uint8Array>() : Option.some(bytes)
    )
  }

  truncate(length?: number) {
    return Effect.map(call("truncate", this.fd, () => natives().fs.ftruncate(this.fd, length)), () => {
      if (!this.append) {
        const len = BigInt(length ?? 0)
        if (this.position > len) this.position = len
      }
    })
  }

  private writeOnce(method: string, buffer: Uint8Array) {
    if (this.append) return call(method, this.fd, () => natives().fs.write(this.fd, buffer, undefined))
    return Effect.suspend(() => {
      const at = this.position
      return Effect.flatMap(toNumber(method, at), (position) =>
        Effect.map(call(method, this.fd, () => natives().fs.write(this.fd, buffer, position)), (n) => {
          this.position = at + BigInt(n)
          return n
        }))
    })
  }

  write(buffer: Uint8Array) {
    return this.writeOnce("write", buffer)
  }

  writeAll(buffer: Uint8Array): Effect.Effect<void, PlatformError.PlatformError> {
    if (buffer.length === 0) return Effect.void
    return Effect.flatMap(this.writeOnce("writeAll", buffer), (n) => {
      if (n === 0) {
        return Effect.fail(PlatformError.systemError({
          module: "FileSystem",
          method: "writeAll",
          _tag: "WriteZero",
          pathOrDescriptor: this.fd,
          description: "write returned 0 bytes written"
        }))
      }
      return n < buffer.length ? this.writeAll(buffer.subarray(n)) : Effect.void
    })
  }
}

// Numbers are seconds, as in Node's `fs.utimes`.
const millis = (time: Date | number) => typeof time === "number" ? time * 1000 : time.getTime()

const randomHex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join("")

const fingerprint = (info: FileSystem.File.Info) =>
  `${Option.getOrUndefined(info.mtime)?.getTime()}:${info.size}:${info.type}`

const make = Effect.gen(function*() {
  const path = yield* Effect.provide(Effect.service(Path.Path), Path.layer)
  const backend = yield* Effect.serviceOption(FileSystem.WatchBackend)
  const fs = natives().fs

  const stat = (p: string) => Effect.map(call("stat", p, () => fs.stat(p)), makeInfo)
  const remove: FileSystem.FileSystem["remove"] = (p, options) =>
    call("remove", p, () => fs.remove(p, options?.recursive ?? false, options?.force ?? false))
  const writeFile: FileSystem.FileSystem["writeFile"] = (p, data, options) =>
    call("writeFile", p, () => fs.writeFile(p, data, options?.flag, options?.mode))

  const makeTempDirectory: FileSystem.FileSystem["makeTempDirectory"] = (options) =>
    Effect.suspend(() => {
      const directory = options?.directory !== undefined
        ? path.join(options.directory, ".")
        : natives().sys.tmpdir()
      const prefix = options?.prefix ?? ""
      const template = prefix ? path.join(directory, prefix) : directory + "/"
      return call("makeTempDirectory", template, () => fs.mkdtemp(template))
    })

  const makeTempFile: FileSystem.FileSystem["makeTempFile"] = Effect.fnUntraced(function*(options) {
    const directory = yield* makeTempDirectory(options)
    const random = randomHex(6)
    const name = path.join(directory, options?.suffix ? `${random}${options.suffix}` : random)
    yield* writeFile(name, new Uint8Array(0))
    return name
  })

  const snapshot = Effect.fnUntraced(function*(root: string, info: FileSystem.File.Info, recursive: boolean) {
    const names = info.type === "Directory"
      ? yield* call("watch", root, () => fs.readDir(root, recursive))
      : [path.basename(root)]
    const base = info.type === "Directory" ? root : path.dirname(root)
    // An entry removed between the listing and its stat is left out, as if listed after.
    const entries = yield* Effect.forEach(names, (name) =>
      stat(path.join(base, name)).pipe(
        Effect.map((s) => [name, fingerprint(s)] as const),
        Effect.catch(() => Effect.succeed(undefined))
      ), { concurrency: 8 })
    return new Map(entries.filter((e) => e !== undefined))
  })

  // Polls for changes, since the host has no file notification service.
  const pollWatch = (root: string, info: FileSystem.File.Info, options?: FileSystem.WatchOptions) =>
    Stream.unwrap(Effect.gen(function*() {
      let previous = yield* snapshot(root, info, options?.recursive ?? false)
      options?.onReady?.()
      const diff = Effect.gen(function*() {
        yield* Effect.sleep("250 millis")
        const current = yield* snapshot(root, info, options?.recursive ?? false)
        const events: Array<FileSystem.WatchEvent> = []
        for (const [name, print] of current) {
          const before = previous.get(name)
          if (before === undefined) events.push({ _tag: "Create", path: name })
          else if (before !== print) events.push({ _tag: "Update", path: name })
        }
        for (const name of previous.keys()) {
          if (!current.has(name)) events.push({ _tag: "Remove", path: name })
        }
        previous = current
        return events
      })
      return Stream.flattenIterable(Stream.fromEffectRepeat(diff))
    }))

  return FileSystem.make({
    access: (p, options) =>
      call("access", p, () => fs.access(p, options?.readable ?? false, options?.writable ?? false)),
    chmod: (p, mode) => call("chmod", p, () => fs.chmod(p, mode)),
    chown: (p, uid, gid) => call("chown", p, () => fs.chown(p, uid, gid)),
    copy: (from, to, options) =>
      call("copy", from, () => fs.copy(from, to, options?.overwrite ?? false, options?.preserveTimestamps ?? false)),
    copyFile: (from, to) => call("copyFile", from, () => fs.copyFile(from, to)),
    link: (from, to) => call("link", from, () => fs.link(from, to)),
    lstat: (p) => Effect.map(call("lstat", p, () => fs.lstat(p)), makeInfo),
    makeDirectory: (p, options) =>
      call("makeDirectory", p, () => fs.mkdir(p, options?.recursive ?? false, options?.mode)),
    makeTempDirectory,
    makeTempDirectoryScoped: (options) =>
      Effect.acquireRelease(
        makeTempDirectory(options),
        (directory) => Effect.orDie(remove(directory, { recursive: true, force: true }))
      ),
    makeTempFile,
    makeTempFileScoped: (options) =>
      Effect.acquireRelease(
        makeTempFile(options),
        (file) => Effect.orDie(remove(path.dirname(file), { recursive: true, force: true }))
      ),
    open: (p, options) =>
      Effect.map(
        Effect.acquireRelease(
          call("open", p, () => fs.open(p, options?.flag ?? "r", options?.mode, options?.noFollow === true)),
          (fd) => Effect.sync(() => fs.close(fd))
        ),
        (fd): FileSystem.File => new FileImpl(fd, options?.flag?.startsWith("a") ?? false)
      ),
    readDirectory: (p, options) => call("readDirectory", p, () => fs.readDir(p, options?.recursive ?? false)),
    readDirectoryEntries: (p) =>
      Effect.map(
        call("readDirectoryEntries", p, () => fs.readDirEntries(p)),
        (entries) =>
          entries.map((e): FileSystem.DirectoryEntry => ({ name: e.name, type: e.type as FileSystem.File.Type }))
      ),
    readFile: (p) => call("readFile", p, () => fs.readFile(p)),
    readLink: (p) => call("readLink", p, () => fs.readLink(p)),
    realPath: (p) => call("realPath", p, () => fs.realPath(p)),
    remove,
    rename: (from, to) => call("rename", from, () => fs.rename(from, to)),
    stat,
    symlink: (target, p) => call("symlink", p, () => fs.symlink(target, p)),
    truncate: (p, length) => call("truncate", p, () => fs.truncate(p, length)),
    utimes: (p, atime, mtime) => call("utimes", p, () => fs.utimes(p, millis(atime), millis(mtime))),
    watch: (p, options) =>
      Stream.unwrap(Effect.gen(function*() {
        const info = yield* stat(p)
        const caller = yield* Effect.serviceOption(FileSystem.WatchBackend)
        return Option.orElse(caller, () => backend).pipe(
          Option.flatMap((b) => b.register(p, info, options)),
          Option.getOrElse(() => pollWatch(p, info, options))
        )
      })),
    writeFile
  })
})

export const layer: Layer.Layer<FileSystem.FileSystem> = Layer.effect(FileSystem.FileSystem)(make)
