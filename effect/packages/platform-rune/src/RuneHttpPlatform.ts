import * as Effect from "effect/Effect"
import * as HttpPlatform from "effect/http/HttpPlatform"
import * as Layer from "effect/Layer"
import * as RuneFileSystem from "./RuneFileSystem.ts"

// The engine has no `CompressionStream`, so responses go out as they are.
const identity: HttpPlatform.Compression = {
  algorithms: new Set(),
  compressResponse: (response) => Effect.succeed(response)
}

/** File responses streamed through `FileSystem`, with weak ETags. */
export const layer: Layer.Layer<HttpPlatform.HttpPlatform> = Layer.effect(HttpPlatform.HttpPlatform)(
  Effect.map(Effect.service(HttpPlatform.HttpPlatform), (platform) =>
    HttpPlatform.HttpPlatform.of({ ...platform, compression: identity }))
).pipe(
  Layer.provide(HttpPlatform.layer),
  Layer.provide(RuneFileSystem.layer)
)
