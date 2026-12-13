import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { holder, listen, optional, register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/**
 * What goes on the clipboard: any of text, HTML, a PNG image and file paths, and formats of the
 * app's own (`formats`: MIME type to bytes, such as `application/x-myapp`).
 */
export const Content = Schema.Struct({
  text: Schema.optional(Schema.String),
  html: Schema.optional(Schema.String),
  png: Schema.optional(Schema.Uint8Array),
  files: Schema.optional(Schema.Array(Schema.String)),
  formats: Schema.optional(Schema.Record(Schema.String, Schema.Uint8Array)),
  /**
   * A web link (`https:`, `mailto:`, ...) in the system's link format, so a browser or a mail app
   * pastes it as a link, with `urlTitle` as its name where the system keeps one (macOS); it is
   * the text too when `text` is left out. A file or script URL fails.
   */
  url: Schema.optional(Schema.String),
  urlTitle: Schema.optional(Schema.String)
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
  /** A web link another app copied as one, and its name. */
  url: Schema.optional(Schema.String),
  urlTitle: Schema.optional(Schema.String),
  types: Schema.Array(Schema.String)
})
export type Contents = typeof Contents.Type

export class Write extends Command.Service<Write>()("RuneClipboard.write", { args: Content.fields, error: ServiceError }) {}
export class Read extends Command.Service<Read>()("RuneClipboard.read", { success: Contents, error: ServiceError }) {}
export class WriteSecret extends Command.Service<WriteSecret>()("RuneClipboard.writeSecret", {
  args: { text: Schema.String, secret: Schema.Number },
  error: ServiceError
}) {}
export class ClearSecret extends Command.Service<ClearSecret>()("RuneClipboard.clearSecret", { error: ServiceError }) {}
export class Formats extends Command.Service<Formats>()("RuneClipboard.formats", {
  success: Schema.Array(Schema.String),
  error: ServiceError
}) {}
export class ReadFormat extends Command.Service<ReadFormat>()("RuneClipboard.readFormat", {
  args: { mime: Schema.String },
  success: Schema.Option(Schema.Uint8Array),
  error: ServiceError
}) {}
export class OfferPrimary extends Command.Service<OfferPrimary>()("RuneClipboard.offerPrimary", {
  args: { text: Schema.String },
  error: ServiceError
}) {}
export class ReadPrimary extends Command.Service<ReadPrimary>()("RuneClipboard.readPrimary", {
  success: Schema.Option(Schema.String),
  error: ServiceError
}) {}
export class Revision extends Command.Service<Revision>()("RuneClipboard.revision", {
  success: Schema.Option(Schema.Number),
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneClipboardWrite: Write
    readonly RuneClipboardRead: Read
    readonly RuneClipboardWriteSecret: WriteSecret
    readonly RuneClipboardClearSecret: ClearSecret
    readonly RuneClipboardFormats: Formats
    readonly RuneClipboardReadFormat: ReadFormat
    readonly RuneClipboardOfferPrimary: OfferPrimary
    readonly RuneClipboardReadPrimary: ReadPrimary
    readonly RuneClipboardRevision: Revision
  }
}

register(Write, "clipboardWrite")
register(WriteSecret, "clipboardWrite")
register(ClearSecret, "clipboardClearSecret")
register(Formats, "clipboardFormats", (ok) => ok ?? [])
register(ReadFormat, "clipboardReadFormat", (ok) => Option.fromNullishOr(ok))
register(OfferPrimary, "primaryOffer")
register(ReadPrimary, "primaryRead", (ok) => Option.fromNullishOr(ok))
register(Revision, "clipboardRevision", (ok) => Option.fromNullishOr(ok?.revision))
register(Read, "clipboardRead", (ok): Contents => ({
  text: ok?.text ?? "",
  html: optional(ok?.html),
  png: optional(ok?.png),
  width: optional(ok?.width),
  height: optional(ok?.height),
  files: ok?.files ?? [],
  url: optional(ok?.url),
  urlTitle: optional(ok?.urlTitle),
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

/**
 * Copies a secret (a password, a one-time code): kept out of clipboard histories, and cleared
 * after `clearAfter` milliseconds if the clipboard still holds it.
 */
export const writeSecret = <B = Component.Noop, C = Component.Noop>(
  text: string,
  clearAfter: number,
  handlers?: Handlers<void, B, C>
) => WriteSecret.make({ text, secret: clearAfter }).pipe(Command.match(handle(handlers)))

/** Clears the secret copied last, if the clipboard still holds it (when the app locks, say). */
export const clearSecret = <B = Component.Noop, C = Component.Noop>(handlers?: Handlers<void, B, C>) =>
  ClearSecret.make().pipe(Command.match(handle(handlers)))

/** The MIME types the clipboard offers now. */
export const formats = <B, C>(handlers: Handlers<ReadonlyArray<string>, B, C>) =>
  Formats.make().pipe(Command.match(handle(handlers)))

/** The clipboard's bytes for `mime`, none when it doesn't offer it. */
export const readFormat = <B, C>(mime: string, handlers: Handlers<Option.Option<Uint8Array>, B, C>) =>
  ReadFormat.make({ mime }).pipe(Command.match(handle(handlers)))

/**
 * Offers `text` as Linux's primary selection, for a middle click in another app to paste, as
 * fields and selectable text already do. Other systems have none: `Unsupported`.
 */
export const offerPrimary = <B = Component.Noop, C = Component.Noop>(text: string, handlers?: Handlers<void, B, C>) =>
  OfferPrimary.make({ text }).pipe(Command.match(handle(handlers)))

/** Linux's primary selection (what another app last selected); `Unsupported` elsewhere. */
export const readPrimary = <B, C>(handlers: Handlers<Option.Option<string>, B, C>) =>
  ReadPrimary.make().pipe(Command.match(handle(handlers)))

/**
 * The clipboard's change counter, without reading what it holds: compare two readings for
 * inequality to see whether it changed. Windows, macOS, iOS and Android keep one, Linux while
 * `onChange` runs; none elsewhere.
 */
export const revision = <B, C>(handlers: Handlers<Option.Option<number>, B, C>) =>
  Revision.make().pipe(Command.match(handle(handlers)))

/** What `onChange` hears: the clipboard's change counter where the system keeps one. */
export interface ChangePayload {
  readonly revision?: number | undefined
}

const watching = holder()

/**
 * The clipboard changed, in this app or another. The system watches only while a Subscription
 * runs (Windows, macOS, Linux, iOS and Android); browsers tell nothing.
 */
export const onChange = <Msg>(handler: View.Handler<Msg, ChangePayload>): Subscription.Subscription<Msg> =>
  listen<ChangePayload, Msg>("@effect/ui-rune/clipboard-change", [], "clipboardchange", { handler }, {
    start: (host) => {
      watching.hold("clipboard")
      void host.call("clipboardWatch", { on: true })
    },
    stop: (host) => watching.release("clipboard", () => void host.call("clipboardWatch", { on: false }))
  })
