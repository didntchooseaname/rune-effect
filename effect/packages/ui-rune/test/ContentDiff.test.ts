import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneContent } from "../src/index.ts"
import { tags } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Heard = UiSchema.TaggedEnum({
  Comment: { file: Schema.Number, line: Schema.Number },
  Rows: { start: Schema.Number, length: Schema.Number },
  Edited: { phase: Schema.String, text: Schema.String },
  PressedEdit: {},
  PressedStop: {},
  Answered: { value: Schema.String }
})

const change = Rune.ref("change")
const lines = (text: string) => text.replaceAll("\n", "|")

const Review = Rune.component({ name: "Review", model: Schema.Array(Schema.String), message: Heard }).make({
  init: () => [],
  update: {
    Comment: ($, m) => [...$.model, `comment:${m.file}:${m.line}`],
    Rows: ($, m) => [...$.model, `rows:${m.start}/${m.length}`],
    Edited: ($, m) => [...$.model, `${m.phase}:${lines(m.text)}`],
    PressedEdit: ($) =>
      $.run(
        RuneContent.editDiff(
          change,
          { _tag: "start", file: 0, line: 2 },
          (o) => Heard.Answered({ value: o._tag === "Done" ? `editing:${o.value}` : o.message })
        )
      ),
    PressedStop: ($) =>
      $.run(
        RuneContent.editDiff(change, { _tag: "stop" }, (o) => Heard.Answered({ value: o._tag === "Done" ? `saved:${o.value}` : o.message }))
      ),
    Answered: ($, m) => [...$.model, lines(m.value)]
  },
  view: (h, log) =>
    h.col.children(
      h.diff.style({
        id: "change",
        before: "a\nb\n",
        after: "a\nc\n",
        markedLines: [{ side: "new", line: 2 }, { file: 0, side: "old", line: 1 }],
        lineCursor: true
      }).ref(change)
        .on("submit", (p) => Heard.Comment({ file: p.file ?? 0, line: p.start?.line ?? 0 }))
        .on("rows", (p) => Heard.Rows({ start: p.start, length: p.length }))
        .on("input", (p) => Heard.Edited({ phase: p.phase, text: p.text ?? "" })),
      h.code.style({ id: "code", source: "fn a() {\n  b()\n}", lineNumbers: true, folds: [{ start: 1, end: 2, collapsed: true }] })
        .on("toggle", (p) => Heard.Answered({ value: `fold:${p.line}:${p.open}` })),
      h.ansiLog.style({ id: "out", h: 120, source: "\u001b[32mok\u001b[0m build\n", lineNumbers: true, highlightText: { text: "ok" } }),
      h.numberPad.style({ id: "pad", keys: ["decimal", "backspace"], title: "Done", routeToFocus: true })
        .on("input", (p) => Heard.Answered({ value: `key:${p.key}` }))
        .on("submit", Heard.Answered({ value: "done" })),
      h.wheelPicker.style({ id: "wheel", value: "m", loop: true, items: [{ value: "s", label: "Small" }, { value: "m" }] })
        .on("input", (p) => Heard.Answered({ value: `wheel:${p.value}:${p.index}` })),
      h.row.style({ id: "edit" }).on("press", Heard.PressedEdit()),
      h.row.style({ id: "stop" }).on("press", Heard.PressedStop()),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("diff review", () => {
  it.effect("sends marked lines and the line cursor, and routes comments, rows and edits", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Review, {})
      expect(t.prop("change", "markedLines")).toEqual([{ side: "new", line: 2 }, { file: 0, side: "old", line: 1 }])
      expect(t.prop("change", "lineCursor")).toBe(true)
      const diff = t.find("change")!
      yield* t.emitTo(diff, "submit", { file: 0, start: { side: "new", line: 2 }, end: { side: "new", line: 2 } })
      yield* t.emitTo(diff, "rows", { start: 0, end: 4, length: 4 })
      yield* t.emitTo(diff, "input", { file: 0, phase: "changed", text: "a\nd\n" })
      expect(t.prop("code", "folds")).toEqual([{ start: 1, end: 2, collapsed: true }])
      expect(t.ops.some(([op, , made]) => op === "create" && made === tags.ansiLog)).toBe(true)
      expect(t.prop("out", "source")).toBe("\u001b[32mok\u001b[0m build\n")
      yield* t.emitTo(t.find("code")!, "toggle", { line: 1, open: true })
      expect(t.prop("pad", "routeToFocus")).toBe(true)
      expect(t.prop("wheel", "items")).toEqual([{ value: "s", label: "Small" }, { value: "m" }])
      yield* t.emitTo(t.find("pad")!, "input", { key: "7" })
      yield* t.emitTo(t.find("pad")!, "submit", {})
      yield* t.emitTo(t.find("wheel")!, "input", { value: "s", index: 0 })
      expect(t.text("log")).toBe("comment:0:2 rows:0/4 changed:a|d| fold:1:true key:7 done wheel:s:0")
    }).pipe(Effect.scoped))

  it.effect("starts and stops editing in place through content calls", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Review, {})
      t.answerContent((op, _node, args) => {
        if (op !== "editDiff") throw new Error("unexpected")
        return (args as { action: string }).action === "start" ? "a\nc\n" : "a\nd\n"
      })
      yield* t.press("edit")
      yield* t.press("stop")
      expect(t.text("log")).toBe("editing:a|c| saved:a|d|")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["editDiff", t.find("change"), { action: "start", file: 0, line: 2 }],
        ["editDiff", t.find("change"), { action: "stop" }]
      ])
    }).pipe(Effect.scoped))
})
