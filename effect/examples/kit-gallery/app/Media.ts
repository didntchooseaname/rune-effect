import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Avatar } from "@effect/ui-rune-kit/Avatar"
import { FileDrop } from "@effect/ui-rune-kit/FileDrop"
import { card } from "./ui.ts"

// An 8 by 8 gradient, so the gallery needs no file on disk.
const photo = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 8, 0, 0, 0, 8, 8, 6, 0, 0, 0, 196, 15, 190, 139, 0, 0, 0, 128, 73,
  68, 65, 84, 120, 218, 21, 202, 161, 1, 2, 65, 12, 0, 48, 6, 99, 136, 219, 0, 115, 250, 117, 13, 27, 116, 3, 76, 53, 186, 134, 13, 186, 213,
  147, 19, 113, 121, 60, 175, 185, 159, 215, 143, 47, 31, 146, 55, 23, 175, 251, 177, 132, 37, 44, 97, 9, 75, 88, 194, 18, 214, 9, 91, 216,
  194, 22, 182, 176, 133, 45, 108, 97, 159, 16, 66, 8, 33, 132, 16, 66, 8, 33, 196, 9, 41, 164, 144, 66, 10, 41, 164, 144, 66, 158, 80, 66,
  9, 37, 148, 80, 66, 9, 37, 212, 9, 45, 180, 208, 66, 11, 45, 180, 208, 66, 159, 48, 194, 8, 35, 140, 48, 194, 8, 35, 140, 240, 7, 145, 25,
  160, 161, 92, 156, 244, 16, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
])

const MediaMessage = UiSchema.TaggedEnum({
  PickedFileDrop: { files: Schema.Array(Schema.String) },
  RejectedFileDrop: { files: Schema.Array(Schema.String), reason: Schema.String }
})

const person = <Msg>(h: Rune.H<Msg>, id: string, src: string | Uint8Array | undefined, initials: string) =>
  Avatar(h, {
    key: id,
    props: src === undefined ? {} : { src },
    view: (avatar) =>
      avatar.root(h.row.style({ id, w: 40, h: 40, radius: 20, clip: 20, center: true, fill: "control-off", label: initials })).children(
        avatar.image(h.image.style({ id: `${id}-image`, w: 40, h: 40, fit: "cover" })),
        avatar.fallback(h.text.style({ id: `${id}-fallback`, weight: "semibold", color: "text-secondary" }))?.children(initials)
      )
  })

const nameOf = (path: string) => path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1)

export const Media = Rune.component({
  name: "Media",
  model: Schema.Struct({ files: Schema.Array(Schema.String), note: Schema.String }),
  message: MediaMessage
}).make({
  init: () => ({ files: [], note: "Drop images or Markdown files here" }),
  update: {
    PickedFileDrop: ($, m) => $.evolve({ files: (f) => [...f, ...m.files.map(nameOf)], note: () => `Added ${m.files.length}` }),
    RejectedFileDrop: ($, m) => $.evolve({ note: () => `Skipped ${m.files.map(nameOf).join(", ")} (${m.reason})` })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "AVATAR").children(
        h.row.style({ gap: 10, align: "center" }).children(
          person(h, "avatar-photo", photo, "AL"),
          person(h, "avatar-missing", "/nonexistent/avatar.png", "BK"),
          person(h, "avatar-none", undefined, "CM")
        )
      ),
      card(h, "FILE DROP").children(
        FileDrop(h, {
          props: { accept: ["image/*", ".md"], multiple: true },
          onEmit: { Picked: ({ files }) => MediaMessage.PickedFileDrop({ files }), Rejected: ({ files, reason }) => MediaMessage.RejectedFileDrop({ files, reason }) },
          view: (drop) =>
            drop.root(
              h.col.style({
                id: "dropzone",
                h: 80,
                center: true,
                gap: 4,
                radius: 8,
                border: drop.dragOver ? "accent" : "separator",
                borderWidth: 1.5,
                fill: drop.dragOver ? "hover" : "transparent"
              })
            ).children(
              h.text.style({ id: "dropzone-note", color: "text-secondary" }).children(drop.dragOver ? "Release to add" : model.note),
              h.text.style({ id: "dropzone-files", size: 11 }).children(model.files.join(", "))
            )
        })
      )
    )
})
