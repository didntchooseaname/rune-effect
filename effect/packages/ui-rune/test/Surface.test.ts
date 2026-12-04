import { describe, expect, it, layer } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Rune, RuneCommand } from "../src/index.ts"
import { answer, tags } from "../src/internal/protocol.ts"
import { RuneLocator, RunePlay, RuneTest } from "../src/testing/index.ts"

const Heard = UiSchema.TaggedEnum({
  Typed: { value: Schema.String },
  Selected: { start: Schema.Number, end: Schema.Number },
  Pasted: { text: Schema.String },
  Doubled: {},
  Middle: {},
  Moved: { x: Schema.Number, pressing: Schema.Boolean },
  Within: { inside: Schema.Boolean },
  Acted: { name: Schema.String },
  Linked: {},
  TextSelected: { text: Schema.String }
})

const check = `<svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6" stroke="currentColor" fill="none"/></svg>`

const Surface = Rune.component({
  name: "Surface",
  model: Schema.Struct({ log: Schema.Array(Schema.String), notes: Schema.String }),
  message: Heard
}).make({
  init: () => ({ log: [], notes: "" }),
  update: ($, m) =>
    $.evolve({
      log: (l) => [...l, m._tag],
      notes: (n) => m._tag === "Typed" ? m.value : n
    }),
  view: (h, model) =>
    h.col.style({ gap: 8, rowGap: 6, colGap: 4 }).children(
      h.view.style({
        id: "grid",
        gridCols: [80, "1fr", { min: 20, share: 2 }],
        corners: [8, 8, 0, 0],
        borderWidth: [0, 0, 1, 0],
        border: "separator",
        gradient: ["accent", [0.8, "#00000000"]],
        angle: 90,
        shadow: [{ y: 1, blur: 2 }, { y: 8, blur: 24, color: "#00000040" }],
        material: { kind: "glass", saturation: 1.6 },
        backdropBlur: 12,
        cursor: "zoom-in",
        stickyTop: 0,
        description: "A grid",
        actions: ["open", { name: "pin", label: "Pin" }],
        focusRing: { width: 2, offset: 1, color: "accent" },
        hoverTransition: ["ease-out:0.2", "instant"],
        loop: "pulse:2:0.98:1.02",
        motion: { opacity: 0.2 }
      })
        .on("doublepress", Heard.Doubled())
        .on("middlepress", Heard.Middle())
        .on("pointermove", (p) => Heard.Moved({ x: p.x, pressing: p.pressing }))
        .on("focuswithin", (p) => Heard.Within({ inside: p.inside }))
        .on("action", (p) => Heard.Acted({ name: p.name })),
      h.textarea.style({ id: "notes", minRows: 3, maxRows: 6, maxLength: 200, spellcheck: true })
        .value(model.notes)
        .selection([0, 0])
        .on("input", (p) => Heard.Typed({ value: p.value }))
        .on("select", (p) => Heard.Selected({ start: p.start, end: p.end }))
        .on("paste", (p) => p.text.includes("secret") ? Heard.Pasted({ text: p.text }) : undefined, { preventDefault: true }),
      h.input.style({ id: "password", secure: true, revealed: false, autofill: "current-password", inputMode: "text" }),
      h.icon.style({ id: "check", src: check, size: 20, color: "accent", label: "Done" }),
      h.shape.style({
        id: "chart",
        w: 120,
        h: 40,
        viewBox: [10, 4],
        trim: [0, 1],
        paths: [{ d: "M0 4 L5 0 L10 4", stroke: "accent", width: 2 }, { rect: [0, 0, 10, 4], fill: "#ff000020" }]
      }),
      h.text.style({ id: "line", textAlign: "justify", highlights: [{ start: 0, end: 4 }], underline: "accent", truncate: "middle" })
        .on("select", (p) => Heard.TextSelected({ text: p.text }))
        .children(
          "Read the ",
          h.span.style({ id: "docs", weight: "bold", color: "accent", href: "https://example.com/" }).on("press", Heard.Linked()).children("docs")
        ),
      h.text.style({ id: "log" }).children(model.log.join(","))
    )
})

describe("Rune surface", () => {
  it.effect("sends the new tags and their props", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Surface, {})
      const created = t.ops.filter((op) => op[0] === "create").map((op) => op[2])
      expect(created).toEqual(expect.arrayContaining([tags.textarea, tags.icon, tags.shape]))
      expect(t.prop("grid", "gridCols")).toEqual([80, "1fr", { min: 20, share: 2 }])
      expect(t.prop("grid", "material")).toEqual({ kind: "glass", saturation: 1.6 })
      expect(t.prop("grid", "actions")).toEqual(["open", { name: "pin", label: "Pin" }])
      expect(t.prop("notes", "maxRows")).toBe(6)
      expect(t.prop("notes", "selection")).toEqual([0, 0])
      expect(t.prop("check", "src")).toBe(check)
      expect(t.prop("chart", "trim")).toEqual([0, 1])
      expect(t.prop("docs", "href")).toBe("https://example.com/")
      expect(t.text("line")).toBe("Read the docs")
    }).pipe(Effect.scoped))

  it.effect("routes the new events to their handlers", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Surface, {})
      const grid = t.find("grid")!
      yield* t.emitTo(grid, "doublepress")
      yield* t.emitTo(grid, "middlepress")
      yield* t.emitTo(grid, "pointermove", { x: 4, y: 5, width: 100, height: 20, windowX: 14, windowY: 25, pressing: true })
      yield* t.emitTo(grid, "focuswithin", { inside: true })
      yield* t.emitTo(grid, "action", { name: "pin" })
      yield* t.input("notes", "first line\nsecond")
      yield* t.emitTo(t.find("notes")!, "select", { start: 2, end: 5, text: "rst" })
      yield* t.emitTo(t.find("docs")!, "press")
      yield* t.emitTo(t.find("line")!, "select", { text: "Read" })
      expect(t.text("log")!.split(",")).toEqual(["Doubled", "Middle", "Moved", "Within", "Acted", "Typed", "Selected", "Linked", "TextSelected"])
      expect(t.prop("notes", "value")).toBe("first line\nsecond")
    }).pipe(Effect.scoped))

  it.effect("a paste handler can keep text out of a field", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Surface, {})
      const notes = t.find("notes")!
      expect((yield* t.emitTo(notes, "paste", { text: "hello" })) & answer.prevented).toBe(0)
      expect((yield* t.emitTo(notes, "paste", { text: "a secret" })) & answer.prevented).toBe(answer.prevented)
      expect(t.text("log")).toBe("Pasted")
    }).pipe(Effect.scoped))
})

const ActMessage = UiSchema.TaggedEnum({ PressedDown: {}, PressedSelect: {}, Done: { found: Schema.Boolean } })

const list = Rune.ref("list")
const words = Rune.ref("words")

const Acts = Rune.component({
  name: "Acts",
  model: Schema.Struct({ found: Schema.Array(Schema.Boolean) }),
  message: ActMessage
}).make({
  init: () => ({ found: [] }),
  update: {
    PressedDown: ($) =>
      $.run(
        RuneCommand.act(list, { _tag: "scrollPage", pages: 1 }, (r) => ActMessage.Done({ found: r.found })),
        RuneCommand.act(list, { _tag: "scrollToBottom", smooth: true }, (r) => ActMessage.Done({ found: r.found }))
      ),
    PressedSelect: ($) => $.run(RuneCommand.act(words, { _tag: "selectText", start: 0, end: 4 }, (r) => ActMessage.Done({ found: r.found }))),
    Done: ($, { found }) => $.evolve({ found: (f) => [...f, found] })
  },
  view: (h, model) =>
    h.col.children(
      h.scroll.style({ id: "list", h: 100 }).ref(list).children(h.view.style({ h: 400 })),
      h.text.style({ id: "words", selectable: true }).ref(words).children("café au lait"),
      h.row.style({ id: "down" }).on("press", ActMessage.PressedDown()),
      h.row.style({ id: "select" }).on("press", ActMessage.PressedSelect()),
      h.text.style({ id: "found" }).children(model.found.join(","))
    )
})

describe("RuneCommand.act", () => {
  it.effect("asks the element to scroll and select", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Acts, {})
      const list = t.find("list")!
      const words = t.find("words")!
      yield* t.press("down")
      yield* t.press("select")
      const acts = t.ops.filter((op) => op[0] === "act")
      expect(acts).toEqual([
        ["act", list, "scrollPage", 1],
        ["act", list, "scrollToBottom", { _tag: "scrollToBottom", smooth: true }],
        ["act", words, "selectText", [0, 4]]
      ])
      expect(t.text("found")).toBe("true,true,true")
    }).pipe(Effect.scoped))
})

const NotesMessage = UiSchema.TaggedEnum({ Typed: { value: Schema.String } })

const Notes = Rune.component({
  name: "Notes",
  model: Schema.Struct({ notes: Schema.String }),
  message: NotesMessage
}).make({
  init: () => ({ notes: "" }),
  update: { Typed: ($, { value }) => $.evolve({ notes: value }) },
  view: (h, model) =>
    h.col.children(
      h.textarea.style({ id: "notes", label: "Notes", minRows: 3 }).value(model.notes)
        .on("input", ({ value }) => NotesMessage.Typed({ value })),
      h.icon.style({ id: "saved", src: check, label: "Saved" }),
      h.text.style({ id: "lines" }).children(`${model.notes.split("\n").length} lines`)
    )
})

layer(TestHost.layer(), { buildPerTest: true })("Rune surface plays", (it) => {
  it.effect("a textarea is a textbox that takes lines, and an icon an image", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Notes, {})
      const notes = RuneLocator.role("textbox", { name: "Notes" })
      yield* play.type(notes, "milk\neggs")
      yield* play.expect(notes).toHaveValue("milk\neggs")
      yield* play.expect(notes).toBeFocused()
      yield* play.expect(RuneLocator.id("lines")).toHaveText("2 lines")
      yield* play.expect(RuneLocator.role("img", { name: "Saved" })).toExist()
    }))
})
