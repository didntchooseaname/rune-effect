import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"
import { natives } from "./internal/native.ts"

/**
 * POSIX `Path` whose relative paths resolve against the host process's working directory,
 * with `URL`-based file URL conversion.
 */
export const layer: Layer.Layer<Path.Path> = Layer.effect(Path.Path)(Effect.gen(function*() {
  const posix = yield* Effect.provide(Effect.service(Path.Path), Path.layer)
  const sys = natives().sys
  const resolve = (...segments: ReadonlyArray<string>): string => posix.resolve(sys.cwd(), ...segments)
  return Path.make({
    sep: posix.sep,
    basename: posix.basename,
    dirname: posix.dirname,
    extname: posix.extname,
    format: posix.format,
    fromFileUrl: posix.fromFileUrl,
    isAbsolute: posix.isAbsolute,
    join: posix.join,
    normalize: posix.normalize,
    parse: posix.parse,
    relative: (from, to) => posix.relative(resolve(from), resolve(to)),
    resolve,
    toFileUrl: (path) => {
      const absolute = resolve(path)
      return posix.toFileUrl(path.endsWith("/") && !absolute.endsWith("/") ? absolute + "/" : absolute)
    },
    toNamespacedPath: posix.toNamespacedPath
  })
}))
