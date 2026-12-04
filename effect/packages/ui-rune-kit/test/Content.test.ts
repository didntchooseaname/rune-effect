import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { DataTable, sortRows } from "../src/DataTable.ts"
import { MediaPlayer } from "../src/MediaPlayer.ts"
import { RichTextEditor } from "../src/RichTextEditor.ts"
import { branchKeys, TreeView } from "../src/TreeView.ts"

const columns = [{ id: "name", sortable: true }, { id: "size", sortable: true, numeric: true }]
const rows = [
  { key: "b", cells: ["beta", "10"] },
  { key: "a", cells: ["Alpha", "9"] },
  { key: "c", cells: ["gamma 2", "100"] },
  { key: "d", cells: ["gamma 10", "9"] }
]

describe("DataTable", () => {
  it("sorts text naturally and numbers by value, keeping ties in order", () => {
    expect(sortRows(columns, rows, ["name", "ascending"]).map((r) => r.key)).toEqual(["a", "b", "c", "d"])
    expect(sortRows(columns, rows, ["size", "descending"]).map((r) => r.key)).toEqual(["c", "b", "a", "d"])
    expect(sortRows(columns, rows, null)).toBe(rows)
  })

  const FilesMsg = UiSchema.TaggedEnum({ Sorted: { column: Schema.String }, Opened: { key: Schema.String } })
  const Files = Rune.component({ name: "Files", model: Schema.Array(Schema.String), message: FilesMsg }).make({
    init: () => [],
    update: {
      Sorted: ($, m) => [...$.model, `sorted:${m.column}`],
      Opened: ($, m) => [...$.model, `opened:${m.key}`]
    },
    view: (h, log) =>
      h.col.children(
        DataTable(h, {
          props: { columns, rows, id: "files" },
          onEmit: { Sorted: ({ column }) => FilesMsg.Sorted({ column }), Opened: ({ key }) => FilesMsg.Opened({ key }), Selected: () => undefined },
          view: (table) => table.table(h.table.style({ w: 300, h: 200 }))
        }),
        h.text.style({ id: "log" }).children(log.join(" "))
      )
  })

  it.effect("sorts its rows on a header press and reports rows opened", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Files, {})
      expect((t.prop("files", "rows") as ReadonlyArray<{ key: string }>).map((r) => r.key)).toEqual(["b", "a", "c", "d"])
      yield* t.emitTo(t.find("files")!, "sort", { column: "size", direction: "ascending" })
      expect((t.prop("files", "rows") as ReadonlyArray<{ key: string }>).map((r) => r.key)).toEqual(["a", "d", "b", "c"])
      expect(t.prop("files", "sort")).toEqual(["size", "ascending"])
      yield* t.emitTo(t.find("files")!, "select", { key: "d" })
      expect(t.prop("files", "selectedKey")).toBe("d")
      yield* t.emitTo(t.find("files")!, "submit", { value: "d" })
      expect(t.text("log")).toBe("sorted:size opened:d")
    }).pipe(Effect.scoped))
})

describe("TreeView", () => {
  const items = [{ key: "src", label: "src", children: [{ key: "lib", children: [{ key: "lib/a.rs", icon: "file" as const }] }] }, { key: "README" }]

  it("lists branches depth first", () => {
    expect(branchKeys(items)).toEqual(["src", "lib"])
  })

  const Explorer = Rune.component({ name: "Explorer", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) =>
      TreeView(h, {
        props: { items, defaultExpandedKeys: ["src"], id: "tree" },
        view: (tree) =>
          h.col.children(
            tree.tree(h.tree.style({ h: 200 })),
            h.text.style({ id: "open" }).children(tree.expandedKeys.join(","))
          )
      })
  })

  it.effect("keeps the open branches the user toggles", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Explorer, {})
      expect(t.prop("tree", "expandedKeys")).toEqual(["src"])
      yield* t.emitTo(t.find("tree")!, "toggle", { key: "lib", open: true })
      yield* t.emitTo(t.find("tree")!, "toggle", { key: "src", open: false })
      expect(t.text("open")).toBe("lib")
      yield* t.emitTo(t.find("tree")!, "select", { key: "lib/a.rs" })
      expect(t.prop("tree", "selectedKey")).toBe("lib/a.rs")
    }).pipe(Effect.scoped))
})

describe("MediaPlayer", () => {
  const PlayerMsg = UiSchema.TaggedEnum({ Ended: {} })
  const Player = Rune.component({ name: "Player", props: Schema.Struct({ src: Schema.String }), model: Schema.Array(Schema.String), message: PlayerMsg }).make({
    init: () => [],
    update: { Ended: ($) => [...$.model, "ended"] },
    view: (h, log) =>
      MediaPlayer(h, {
        props: { src: h.props.src, id: "player", seekStep: 2 },
        onEmit: { Ended: () => PlayerMsg.Ended(), Toggled: () => undefined, Failed: () => undefined },
        view: (player) =>
          h.col.children(
            player.media(h.video.style({ w: 160, h: 90 })),
            player.playButton(h.row).children(h.text(player.playing ? "Pause" : "Play")),
            player.seekBar(h.row.style({ w: 160, h: 8 })),
            h.text.style({ id: "time" }).children(`${player.status} ${player.timeText} ${log.join(" ")}`)
          )
      })
  })

  it.effect("plays, follows time, seeks with the keyboard and starts over for a new source", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Player, { src: "a.mp4" })
      t.answerContent(() => undefined)
      const media = t.find("player-media")!
      expect(t.prop("player-media", "playing")).toBe(false)
      yield* t.emitTo(media, "load", { status: "loaded", width: 160, height: 90, duration: 80 })
      yield* t.press("player-play")
      expect(t.prop("player-media", "playing")).toBe(true)
      yield* t.emitTo(media, "timeupdate", { time: 3.4, duration: 80 })
      expect(t.text("time")).toBe("ready 0:03 / 1:20 ")
      yield* t.emitTo(t.find("player-seek")!, "step", { delta: 1 })
      expect(t.prop("player-seek", "range")).toEqual([5.4, 0, 80])
      expect(t.ops.filter(([op]) => op === "content").map(([, name, , args]) => [name, args])).toEqual([["seek", { seconds: 5.4 }]])
      yield* t.emitTo(media, "ended", {})
      expect(t.text("time")).toBe("ended 0:05 / 1:20 ended")
      expect(t.prop("player-media", "playing")).toBe(false)
      yield* t.emitTo(media, "error", { message: "no codec" })
      expect(t.prop("player-play", "disabled")).toBe(true)
    }).pipe(Effect.scoped))
})

describe("RichTextEditor", () => {
  const NotesMsg = UiSchema.TaggedEnum({ Changed: { value: Schema.String } })
  const Notes = Rune.component({ name: "Notes", model: Schema.String, message: NotesMsg }).make({
    init: () => "<p>Hi</p>",
    update: { Changed: (_, m) => m.value },
    view: (h, value) =>
      RichTextEditor(h, {
        props: { value, id: "notes" },
        onEmit: { Changed: ({ value }) => NotesMsg.Changed({ value }) },
        view: (editor) =>
          h.col.children(
            editor.toolbar(h.row).children(
              editor.button({ element: h.row, value: { action: "bold" } }).children(h.text("B")),
              editor.button({ element: h.row, value: { action: "heading1" } }).children(h.text("H1"))
            ),
            editor.editor(h.richText.style({ h: 120 }))
          )
      })
  })

  it.effect("formats through the host and shows the marks at the selection", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Notes, {})
      t.answerContent((op, _node, args) =>
        op === "format" ? { anchor: 0, focus: 2, marks: [(args as { action: string }).action], block: "paragraph" } : undefined
      )
      yield* t.press("notes-action-bold")
      expect(t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])).toEqual([
        ["format", t.find("notes-editor"), { action: "bold", value: undefined }]
      ])
      expect(t.prop("notes-action-bold", "checked")).toBe(true)
      expect(t.prop("notes-action-heading1", "checked")).toBe(false)
      yield* t.emitTo(t.find("notes-editor")!, "input", { value: "<p><b>Hi</b></p>", text: "Hi" })
      expect(t.prop("notes-editor", "value")).toBe("<p><b>Hi</b></p>")
      yield* t.emitTo(t.find("notes-editor")!, "select", { anchor: 0, focus: 0, marks: [], block: "heading1" })
      expect(t.prop("notes-action-heading1", "checked")).toBe(true)
    }).pipe(Effect.scoped))
})
