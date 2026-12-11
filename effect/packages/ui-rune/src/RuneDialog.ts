import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import { optional, register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

export const FileOptions = Schema.Struct({
  title: Schema.optional(Schema.String),
  /** Where the dialog starts. */
  directory: Schema.optional(Schema.String),
  /** The name a save dialog suggests. */
  fileName: Schema.optional(Schema.String),
  /** Named groups of extensions without the dot, such as `{ name: "Images", extensions: ["png"] }`. */
  filters: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String, extensions: Schema.Array(Schema.String) }))),
  /** The label beside a save dialog's format menu (macOS). */
  filterLabel: Schema.optional(Schema.String),
  /** Lets an open dialog pick folders as well as files (macOS). */
  allowDirectories: Schema.optional(Schema.Boolean),
  /** Whether the system lists what was picked among recent files (Windows); true by default. */
  addToRecent: Schema.optional(Schema.Boolean),
  /** The confirm button's label, such as `Export` (macOS, Windows, Linux portals). */
  confirmLabel: Schema.optional(Schema.String),
  /** The label beside the file name field, such as `Export as:` (macOS save dialogs, Windows). */
  nameFieldLabel: Schema.optional(Schema.String),
  /** A line of explanation inside the dialog (macOS). */
  message: Schema.optional(Schema.String)
})
export type FileOptions = typeof FileOptions.Type

export class OpenFile extends Command.Service<OpenFile>()("RuneDialog.openFile", {
  args: FileOptions.fields,
  success: Schema.Option(Schema.String),
  error: ServiceError
}) {}
export class OpenFiles extends Command.Service<OpenFiles>()("RuneDialog.openFiles", {
  args: FileOptions.fields,
  success: Schema.Option(Schema.Array(Schema.String)),
  error: ServiceError
}) {}
export class SaveFile extends Command.Service<SaveFile>()("RuneDialog.saveFile", {
  args: FileOptions.fields,
  success: Schema.Option(Schema.String),
  error: ServiceError
}) {}
/** Where to save, and the index in `filters` of the format the person chose, when the system says. */
export const SaveChoice = Schema.Struct({ path: Schema.String, filter: Schema.optional(Schema.Number) })
export type SaveChoice = typeof SaveChoice.Type

export class SaveFileWithFilter extends Command.Service<SaveFileWithFilter>()("RuneDialog.saveFileWithFilter", {
  args: FileOptions.fields,
  success: Schema.Option(SaveChoice),
  error: ServiceError
}) {}
export class OpenFolder extends Command.Service<OpenFolder>()("RuneDialog.openFolder", {
  args: FileOptions.fields,
  success: Schema.Option(Schema.String),
  error: ServiceError
}) {}

export const Message = Schema.Struct({
  message: Schema.String,
  title: Schema.optional(Schema.String),
  detail: Schema.optional(Schema.String),
  kind: Schema.optional(Schema.Literals(["info", "warning", "error"])),
  /** Button labels; the system's OK without. */
  buttons: Schema.optional(Schema.Array(Schema.String)),
  /** The index of the button Escape presses. */
  cancel: Schema.optional(Schema.Number)
})
export type Message = typeof Message.Type

export class ShowMessage extends Command.Service<ShowMessage>()("RuneDialog.message", {
  args: Message.fields,
  success: Schema.Option(Schema.Number),
  error: ServiceError
}) {}

export const PhotoOptions = Schema.Struct({
  filter: Schema.optional(Schema.Literals(["images", "videos", "imagesAndVideos"])),
  /** How many the person may pick: 1 by default, 0 for any number. */
  limit: Schema.optional(Schema.Number),
  /** `compatible` (the default) turns HEIC into JPEG and HEVC into H.264; `current` keeps the originals. */
  representation: Schema.optional(Schema.Literals(["compatible", "current"])),
  /** A folder to copy the picks into, for large videos: they come as paths instead of bytes. */
  saveTo: Schema.optional(Schema.String)
})
export type PhotoOptions = typeof PhotoOptions.Type

/** A picked photo or video: its bytes, or its path once copied into `saveTo`. */
export const Photo = Schema.Struct({
  name: Schema.String,
  mime: Schema.optional(Schema.String),
  bytes: Schema.optional(Schema.Uint8Array),
  path: Schema.optional(Schema.String)
})
export type Photo = typeof Photo.Type

export class PickPhotos extends Command.Service<PickPhotos>()("RuneDialog.pickPhotos", {
  args: PhotoOptions.fields,
  success: Schema.Option(Schema.Array(Photo)),
  error: ServiceError
}) {}

/**
 * A file the person picked, that the app reads and writes by its `id` until it releases it: a
 * browser's file, an Android document, or a file on disk (with its `path`).
 */
export const PickedFile = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  mime: Schema.optional(Schema.String),
  /** Bytes, when the system says. */
  size: Schema.optional(Schema.Number),
  /** Only for a file on disk, which `FileSystem` can open too. */
  path: Schema.optional(Schema.String)
})
export type PickedFile = typeof PickedFile.Type

export class PickFile extends Command.Service<PickFile>()("RuneDialog.pickFile", {
  args: FileOptions.fields,
  success: Schema.Option(PickedFile),
  error: ServiceError
}) {}
export class PickFiles extends Command.Service<PickFiles>()("RuneDialog.pickFiles", {
  args: FileOptions.fields,
  success: Schema.Option(Schema.Array(PickedFile)),
  error: ServiceError
}) {}
export class PickSaveFile extends Command.Service<PickSaveFile>()("RuneDialog.pickSaveFile", {
  args: FileOptions.fields,
  success: Schema.Option(PickedFile),
  error: ServiceError
}) {}
export class ReadFile extends Command.Service<ReadFile>()("RuneDialog.readFile", {
  args: { id: Schema.Number, offset: Schema.optional(Schema.Number), length: Schema.optional(Schema.Number) },
  success: Schema.Uint8Array,
  error: ServiceError
}) {}
export class WriteFile extends Command.Service<WriteFile>()("RuneDialog.writeFile", {
  args: { id: Schema.Number, bytes: Schema.Uint8Array },
  error: ServiceError
}) {}
export class ReleaseFile extends Command.Service<ReleaseFile>()("RuneDialog.releaseFile", {
  args: { id: Schema.Number },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneDialogOpenFile: OpenFile
    readonly RuneDialogOpenFiles: OpenFiles
    readonly RuneDialogSaveFile: SaveFile
    readonly RuneDialogOpenFolder: OpenFolder
    readonly RuneDialogMessage: ShowMessage
    readonly RuneDialogSaveFileWithFilter: SaveFileWithFilter
    readonly RuneDialogPickPhotos: PickPhotos
    readonly RuneDialogPickFile: PickFile
    readonly RuneDialogPickFiles: PickFiles
    readonly RuneDialogPickSaveFile: PickSaveFile
    readonly RuneDialogReadFile: ReadFile
    readonly RuneDialogWriteFile: WriteFile
    readonly RuneDialogReleaseFile: ReleaseFile
  }
}

const picked = (ok: unknown) => Option.fromNullishOr(ok)

const pickedFile = (f: any): PickedFile => ({
  id: f.id,
  name: f.name,
  mime: optional(f.mime),
  size: optional(f.size),
  path: optional(f.path)
})

register(OpenFile, "openFile", picked)
register(OpenFiles, "openFile", picked, (args) => ({ ...args, multiple: true }))
register(SaveFile, "saveFile", picked)
register(OpenFolder, "openFolder", picked)
register(ShowMessage, "messageDialog", picked)
register(
  SaveFileWithFilter,
  "saveFile",
  (ok): Option.Option<SaveChoice> =>
    ok === undefined || ok === null ? Option.none() : Option.some({ path: ok.path, filter: optional(ok.filter) }),
  (args) => ({ ...args, withFilter: true })
)
register(
  PickPhotos,
  "pickPhotos",
  (ok): Option.Option<ReadonlyArray<Photo>> =>
    ok === undefined || ok === null
      ? Option.none()
      : Option.some(
        (ok as ReadonlyArray<any>).map((p) => ({
          name: p.name,
          mime: optional(p.mime),
          bytes: optional(p.bytes),
          path: optional(p.path)
        }))
      )
)

register(
  PickFile,
  "pickFile",
  (ok): Option.Option<PickedFile> => ok === undefined || ok === null ? Option.none() : Option.some(pickedFile(ok))
)
register(
  PickFiles,
  "pickFile",
  (ok): Option.Option<ReadonlyArray<PickedFile>> =>
    ok === undefined || ok === null ? Option.none() : Option.some((ok as ReadonlyArray<unknown>).map(pickedFile)),
  (args) => ({ ...args, multiple: true })
)
register(
  PickSaveFile,
  "pickFile",
  (ok): Option.Option<PickedFile> => ok === undefined || ok === null ? Option.none() : Option.some(pickedFile(ok)),
  (args) => ({ ...args, save: true })
)
register(ReadFile, "fileRead", (ok) => ok ?? new Uint8Array(0))
register(WriteFile, "fileWrite")
register(ReleaseFile, "fileRelease")

/**
 * Picks a file to open: its path, or none when cancelled. Browsers give no paths: `Unsupported`
 * (`pickFile` works there).
 */
export const openFile = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<string>, B, C>) =>
  OpenFile.make(options).pipe(Command.match(handle(handlers)))

export const openFiles = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<ReadonlyArray<string>>, B, C>) =>
  OpenFiles.make(options).pipe(Command.match(handle(handlers)))

/** Picks where to save: the path, or none when cancelled. */
export const saveFile = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<string>, B, C>) =>
  SaveFile.make(options).pipe(Command.match(handle(handlers)))

/** Like `saveFile`, with the format the person chose among `filters`. */
export const saveFileWithFilter = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<SaveChoice>, B, C>) =>
  SaveFileWithFilter.make(options).pipe(Command.match(handle(handlers)))

/**
 * Picks photos or videos from the system's library (iOS): none when cancelled. `Unsupported` on
 * the desktop, the web and Android, where `openFiles` does it.
 */
export const pickPhotos = <B, C>(options: PhotoOptions, handlers: Handlers<Option.Option<ReadonlyArray<Photo>>, B, C>) =>
  PickPhotos.make(options).pipe(Command.match(handle(handlers)))

export const openFolder = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<string>, B, C>) =>
  OpenFolder.make(options).pipe(Command.match(handle(handlers)))

/** A native message box: the index of the button pressed, none when dismissed. It blocks the app. */
export const message = <B, C>(spec: Message, handlers: Handlers<Option.Option<number>, B, C>) =>
  ShowMessage.make(spec).pipe(Command.match(handle(handlers)))

/**
 * Picks a file to open as a `PickedFile` the app reads with `readFile`, or none when cancelled.
 * Unlike `openFile` it works where pickers give no path: the web, Android's document providers.
 */
export const pickFile = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<PickedFile>, B, C>) =>
  PickFile.make(options).pipe(Command.match(handle(handlers)))

export const pickFiles = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<ReadonlyArray<PickedFile>>, B, C>) =>
  PickFiles.make(options).pipe(Command.match(handle(handlers)))

/** Picks where to save, as a `PickedFile` that `writeFile` fills, or none when cancelled. */
export const pickSaveFile = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<PickedFile>, B, C>) =>
  PickSaveFile.make(options).pipe(Command.match(handle(handlers)))

/**
 * Reads a picked file: all of it, or `length` bytes from `offset` (fewer at its end, none past
 * it). A range reads only that part, on the web too (`Blob.slice`): read a large file in chunks.
 * Browsers read only where they suspend WebAssembly on a promise (JSPI).
 */
export const readFile = <B, C>(
  file: PickedFile,
  handlers: Handlers<Uint8Array, B, C>,
  range?: { readonly offset?: number | undefined; readonly length?: number | undefined }
) =>
  ReadFile.make({
    id: file.id,
    ...(range?.offset === undefined ? {} : { offset: range.offset }),
    ...(range?.length === undefined ? {} : { length: range.length })
  }).pipe(Command.match(handle(handlers)))

/** Replaces a picked file's contents. */
export const writeFile = <B = Component.Noop, C = Component.Noop>(
  file: PickedFile,
  bytes: Uint8Array,
  handlers?: Handlers<void, B, C>
) => WriteFile.make({ id: file.id, bytes }).pipe(Command.match(handle(handlers)))

/** Lets go of a picked file: the host holds each one until then. */
export const releaseFile = <B = Component.Noop, C = Component.Noop>(file: PickedFile, handlers?: Handlers<void, B, C>) =>
  ReleaseFile.make({ id: file.id }).pipe(Command.match(handle(handlers)))
