import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneDialog, RuneSystem } from "../src/index.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  Pick: {},
  PickMany: {},
  PickSave: {},
  Read: {},
  ReadAll: {},
  Write: {},
  Release: {},
  Got: { text: Schema.String }
})
type Msg = typeof Msg.Type

const notes: RuneDialog.PickedFile = { id: 1, name: "notes.txt" }
const failed = (e: RuneSystem.ServiceError) => Msg.Got({ text: `${e._tag}:${e.service}` })
const shown = (f: RuneDialog.PickedFile) => `${f.id}:${f.name}:${f.mime ?? "-"}:${f.size ?? "-"}:${f.path ?? "-"}`
const one = (f: Option.Option<RuneDialog.PickedFile>) => Msg.Got({ text: Option.match(f, { onNone: () => "none", onSome: shown }) })
const bytes = (b: Uint8Array) => Msg.Got({ text: `read:${Array.from(b).join(",")}` })

const App = Rune.component({
  name: "Files",
  model: Schema.Array(Schema.String),
  message: Msg
}).make({
  init: () => [],
  update: {
    Pick: ($) => $.run(RuneDialog.pickFile({ title: "Open", confirmLabel: "Import" }, { onSuccess: one, onFailure: failed })),
    PickMany: ($) =>
      $.run(
        RuneDialog.pickFiles({ filters: [{ name: "Text", extensions: ["txt"] }] }, {
          onSuccess: (files) =>
            Msg.Got({ text: Option.match(files, { onNone: () => "none", onSome: (fs) => fs.map(shown).join(",") }) }),
          onFailure: failed
        })
      ),
    PickSave: ($) =>
      $.run(
        RuneDialog.pickSaveFile(
          { fileName: "out.txt", nameFieldLabel: "Export as:", message: "Where should the export go?" },
          { onSuccess: one, onFailure: failed }
        )
      ),
    Read: ($) => $.run(RuneDialog.readFile(notes, { onSuccess: bytes, onFailure: failed }, { offset: 6, length: 3 })),
    ReadAll: ($) => $.run(RuneDialog.readFile(notes, { onSuccess: bytes, onFailure: failed })),
    Write: ($) =>
      $.run(RuneDialog.writeFile(notes, new Uint8Array([1, 2]), { onSuccess: () => Msg.Got({ text: "written" }), onFailure: failed })),
    Release: ($) => $.run(RuneDialog.releaseFile(notes)),
    Got: ($, { text }) => [...$.model, text]
  },
  view: (h, log) => h.text.style({ id: "log" }).children(log.join(" "))
})

describe("picked files", () => {
  it.effect("pick files as handles, read a range, write and release them", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("pickFile", (args) =>
        args.save
          ? { id: 3, name: "out.txt", path: "/tmp/out.txt" }
          : args.multiple
          ? [{ id: 1, name: "a.txt", size: 1 }, { id: 2, name: "b.txt", mime: "text/plain" }]
          : { id: 1, name: "notes.txt", mime: "text/plain", size: 11 })
      t.answer("fileRead", ({ offset, length }) => new Uint8Array(offset === undefined ? [9] : [offset, length]))
      t.answer("fileWrite", () => undefined)
      t.answer("fileRelease", () => undefined)
      for (const m of [Msg.Pick(), Msg.PickMany(), Msg.PickSave(), Msg.Read(), Msg.ReadAll(), Msg.Write(), Msg.Release()]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe(
        "1:notes.txt:text/plain:11:- 1:a.txt:-:1:-,2:b.txt:text/plain:-:- 3:out.txt:-:-:/tmp/out.txt read:6,3 read:9 written"
      )
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["pickFile", { title: "Open", confirmLabel: "Import" }])
      expect(calls).toContainEqual(["pickFile", { filters: [{ name: "Text", extensions: ["txt"] }], multiple: true }])
      expect(calls).toContainEqual([
        "pickFile",
        { fileName: "out.txt", nameFieldLabel: "Export as:", message: "Where should the export go?", save: true }
      ])
      expect(calls).toContainEqual(["fileRead", { id: 1, offset: 6, length: 3 }])
      expect(calls).toContainEqual(["fileRead", { id: 1 }])
      expect(calls).toContainEqual(["fileWrite", { id: 1, bytes: new Uint8Array([1, 2]) }])
      expect(calls).toContainEqual(["fileRelease", { id: 1 }])
    }).pipe(Effect.scoped))

  it.effect("say nothing was picked when the person cancels, and why a read failed", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("pickFile", () => null)
      t.answer("fileRead", () => RuneTest.failure("failed", "released"))
      for (const m of [Msg.Pick(), Msg.PickMany(), Msg.Read()]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe("none none ServiceFailure:fileRead")
    }).pipe(Effect.scoped))
})
