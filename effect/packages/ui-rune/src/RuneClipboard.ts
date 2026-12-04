import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import { optional, register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** What goes on the clipboard: any of text, HTML, a PNG image and file paths. */
export const Content = Schema.Struct({
  text: Schema.optional(Schema.String),
  html: Schema.optional(Schema.String),
  png: Schema.optional(Schema.Uint8Array),
  files: Schema.optional(Schema.Array(Schema.String))
})
export type Content = typeof Content.Type

/** What the clipboard holds, and the formats it offers. */
export const Contents = Schema.Struct({
  text: Schema.String,
  html: Schema.optional(Schema.String),
  png: Schema.optional(Schema.Uint8Array),
  width: Schema.optional(Schema.Number),
  height: Schema.optional(Schema.Number),
  files: Schema.Array(Schema.String),
  types: Schema.Array(Schema.String)
})
export type Contents = typeof Contents.Type

export class Write extends Command.Service<Write>()("RuneClipboard.write", { args: Content.fields, error: ServiceError }) {}
export class Read extends Command.Service<Read>()("RuneClipboard.read", { success: Contents, error: ServiceError }) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneClipboardWrite: Write
    readonly RuneClipboardRead: Read
  }
}

register(Write, "clipboardWrite")
register(Read, "clipboardRead", (ok): Contents => ({
  text: ok?.text ?? "",
  html: optional(ok?.html),
  png: optional(ok?.png),
  width: optional(ok?.width),
  height: optional(ok?.height),
  files: ok?.files ?? [],
  types: ok?.types ?? []
}))

/**
 * Puts rich content on the clipboard. macOS keeps every form; Windows and Linux keep one (files,
 * else the image, else HTML with text, else text); browsers keep text, HTML and the image.
 */
export const write = <B = Component.Noop, C = Component.Noop>(content: Content, handlers?: Handlers<void, B, C>) =>
  Write.make(content).pipe(Command.match(handle(handlers)))

/** Reads the clipboard: text, HTML, an image and files where it holds them. */
export const read = <B, C>(handlers: Handlers<Contents, B, C>) => Read.make().pipe(Command.match(handle(handlers)))
