import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { layout } from "./internal/parts.ts"

export const FileDropProps = Schema.Struct({
  accept: Schema.optional(Schema.Array(Schema.String)),
  multiple: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean)
})
export type FileDropProps = typeof FileDropProps.Type

export const FileDropRejectReason = Schema.Literals(["too-many-files", "invalid-type"])
export type FileDropRejectReason = typeof FileDropRejectReason.Type

/** Rune hands over dropped files as paths. */
export const FileDropEvents = UiSchema.TaggedEnum({
  Picked: { files: Schema.Array(Schema.String) },
  Rejected: { files: Schema.Array(Schema.String), reason: FileDropRejectReason }
})
export type FileDropEvents = typeof FileDropEvents.Type

const FileDropMessage = UiSchema.TaggedEnum({
  Dropped: { paths: Schema.Array(Schema.String) },
  Hovered: { inside: Schema.Boolean }
})

const types: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  html: "text/html",
  json: "application/json",
  pdf: "application/pdf",
  zip: "application/zip",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm"
}

const extensionOf = (path: string) => {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1)
  const dot = name.lastIndexOf(".")
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase()
}

/** Whether `path` matches `accept`, as an `<input accept>` list of extensions and MIME types guessed from them. */
export const accepts = (accept: ReadonlyArray<string> | undefined, path: string): boolean => {
  if (accept === undefined || accept.length === 0) return true
  const ext = extensionOf(path)
  const type = types[ext] ?? ""
  return accept.some((raw) => {
    const a = raw.trim().toLowerCase()
    if (a.startsWith(".")) return a.slice(1) === ext
    if (a.endsWith("/*")) return type.startsWith(a.slice(0, -1))
    return a === type
  })
}

/**
 * A drop zone for files from other apps, filtered by `accept` and `multiple`. Emits `Picked` with
 * the accepted paths and `Rejected` with the others, in that order.
 */
export const FileDrop = Rune.component({
  name: "FileDrop",
  props: FileDropProps,
  model: Schema.Struct({ dragOver: Schema.Boolean }),
  message: FileDropMessage,
  events: FileDropEvents
}).make({
  init: () => ({ dragOver: false }),
  update: {
    Hovered: ($, m) => $.evolve({ dragOver: () => m.inside && $.props.disabled !== true }),
    Dropped: ($, m) => {
      const step = $.evolve({ dragOver: () => false })
      if ($.props.disabled === true || m.paths.length === 0) return step
      if ($.props.multiple !== true && m.paths.length > 1) {
        return step.emit(FileDropEvents.Rejected({ files: m.paths, reason: "too-many-files" }))
      }
      const picked = m.paths.filter((path) => accepts($.props.accept, path))
      const invalid = m.paths.filter((path) => !accepts($.props.accept, path))
      return step.emit(
        ...(picked.length > 0 ? [FileDropEvents.Picked({ files: picked })] : []),
        ...(invalid.length > 0 ? [FileDropEvents.Rejected({ files: invalid, reason: "invalid-type" })] : [])
      )
    }
  },
  parts: (p, model) => {
    const disabled = p.props.disabled === true
    return {
      dragOver: model.dragOver,
      disabled,
      root: p.part(layout, (b) =>
        disabled
          ? b.style({ disabled })
          : b.on("drop", ({ paths }) => FileDropMessage.Dropped({ paths })).on(
            "drophover",
            ({ inside }) => FileDropMessage.Hovered({ inside })
          ))
    }
  }
})
