import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import { register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

export const FileOptions = Schema.Struct({
  title: Schema.optional(Schema.String),
  /** Where the dialog starts. */
  directory: Schema.optional(Schema.String),
  /** The name a save dialog suggests. */
  fileName: Schema.optional(Schema.String),
  /** Named groups of extensions without the dot, such as `{ name: "Images", extensions: ["png"] }`. */
  filters: Schema.optional(Schema.Array(Schema.Struct({ name: Schema.String, extensions: Schema.Array(Schema.String) })))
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

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneDialogOpenFile: OpenFile
    readonly RuneDialogOpenFiles: OpenFiles
    readonly RuneDialogSaveFile: SaveFile
    readonly RuneDialogOpenFolder: OpenFolder
    readonly RuneDialogMessage: ShowMessage
  }
}

const picked = (ok: unknown) => Option.fromNullishOr(ok)

register(OpenFile, "openFile", picked)
register(OpenFiles, "openFile", picked, (args) => ({ ...args, multiple: true }))
register(SaveFile, "saveFile", picked)
register(OpenFolder, "openFolder", picked)
register(ShowMessage, "messageDialog", picked)

/** Picks a file to open: its path, or none when cancelled. Browsers give no paths: `Unsupported`. */
export const openFile = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<string>, B, C>) =>
  OpenFile.make(options).pipe(Command.match(handle(handlers)))

export const openFiles = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<ReadonlyArray<string>>, B, C>) =>
  OpenFiles.make(options).pipe(Command.match(handle(handlers)))

/** Picks where to save: the path, or none when cancelled. */
export const saveFile = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<string>, B, C>) =>
  SaveFile.make(options).pipe(Command.match(handle(handlers)))

export const openFolder = <B, C>(options: FileOptions, handlers: Handlers<Option.Option<string>, B, C>) =>
  OpenFolder.make(options).pipe(Command.match(handle(handlers)))

/** A native message box: the index of the button pressed, none when dismissed. It blocks the app. */
export const message = <B, C>(spec: Message, handlers: Handlers<Option.Option<number>, B, C>) =>
  ShowMessage.make(spec).pipe(Command.match(handle(handlers)))
