import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneContent } from "../src/index.ts"
import { tags } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  FileToggled: { file: Schema.Number, open: Schema.Boolean },
  RowToggled: { key: Schema.String, open: Schema.Boolean },
  Dismissed: { reason: Schema.String },
  PressedFind: {},
  Found: { ranges: Schema.String }
})

const Kit = Rune.component({ name: "Kit", model: Schema.Array(Schema.String), message: Msg }).make({
  init: () => [],
  update: {
    FileToggled: ($, m) => [...$.model, `file:${m.file}:${m.open}`],
    RowToggled: ($, m) => [...$.model, `row:${m.key}:${m.open}`],
    Dismissed: ($, m) => [...$.model, `dismiss:${m.reason}`],
    PressedFind: ($) =>
      $.run(
        RuneContent.findMarkdown("a <b>b</b>", "b", (r) => Msg.Found({ ranges: JSON.stringify(r) }), {
          dialect: { htmlAsText: true }
        })
      ),
    Found: ($, m) => [...$.model, `found:${m.ranges}`]
  },
  view: (h, log) =>
    h.col.children(
      h.markdown.style({
        id: "md",
        source: "See #42",
        dialect: { hardBreaks: true },
        linkTargets: ["https:"],
        textLinks: [{ prefix: "#", target: "issue:" }, { text: "Rune", target: "app:rune", label: "the Rune app" }]
      }),
      h.code.style({ id: "code", source: "a\nb", firstLine: 10, activeLine: 11, softWrap: "anywhere", highlightText: "a" }),
      h.diff.style({
        id: "diff",
        before: "a",
        after: "b",
        softWrap: true,
        highlights: [{ side: "new", line: 1, start: 0, end: 1, current: true }],
        diffColors: { bg: "#101010", added: { line: "green", gutter: "green", word: "lime" } }
      }).on("toggle", (p) => Msg.FileToggled(p)),
      h.table.style({
        id: "table",
        columns: [{ id: "name", tree: true }],
        rows: [{ key: "src", cells: ["src"], depth: 0, open: false }, { key: "a", cells: ["a"], depth: 1, height: 40 }]
      }).on("toggle", (p) => Msg.RowToggled(p)),
      h.badge.style({ id: "badge", text: "Failed", variant: "danger", mono: true, icon: "<path d='M4 4h16'/>" }),
      h.loader.style({ id: "loader", playing: false, fps: 30, period: 1.2, color: "accent" }),
      h.lineChart.style({ id: "chart", labels: ["a", "b"], series: [{ name: "s", values: [1, 2] }], maxLabels: 4 }),
      h.splitPane.style({ id: "split", minSizes: [200, 120], minApplies: "changes", overlayBelow: 600, overlayScrim: "#00000040" })
        .on("dismiss", (p) => Msg.Dismissed(p))
        .children(h.col.style({ id: "main" }), h.col.style({ id: "side" })),
      h.skeleton.style({ id: "skeleton", w: 120, lines: 3 }),
      h.callout.style({ id: "callout", title: "Saved", variant: "success", icon: false })
        .on("dismiss", (p) => Msg.Dismissed(p))
        .children(h.text("Synced to every device.")),
      h.descriptionList.style({ id: "facts", items: [{ label: "Version", value: "1.4.2", mono: true }] }),
      h.row.style({ id: "find" }).on("press", Msg.PressedFind()).children(h.text("Find")),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("rune-kit content", () => {
  it.effect("sends the new props and tags and hears their events", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Kit, {})
      expect(t.prop("md", "dialect")).toEqual({ hardBreaks: true })
      expect(t.prop("md", "textLinks")).toEqual([
        { prefix: "#", target: "issue:" },
        { text: "Rune", target: "app:rune", label: "the Rune app" }
      ])
      expect(t.prop("md", "linkTargets")).toEqual(["https:"])
      expect(t.prop("code", "firstLine")).toBe(10)
      expect(t.prop("code", "activeLine")).toBe(11)
      expect(t.prop("code", "softWrap")).toBe("anywhere")
      expect(t.prop("diff", "diffColors")).toEqual({ bg: "#101010", added: { line: "green", gutter: "green", word: "lime" } })
      expect(t.prop("table", "rows")).toEqual([
        { key: "src", cells: ["src"], depth: 0, open: false },
        { key: "a", cells: ["a"], depth: 1, height: 40 }
      ])
      expect(t.prop("badge", "variant")).toBe("danger")
      expect(t.prop("loader", "playing")).toBe(false)
      expect(t.prop("chart", "maxLabels")).toBe(4)
      expect(t.prop("split", "minSizes")).toEqual([200, 120])
      expect(t.prop("split", "overlayBelow")).toBe(600)
      expect(t.prop("skeleton", "lines")).toBe(3)
      expect(t.prop("callout", "icon")).toBe(false)
      for (const tag of [tags.skeleton, tags.callout, tags.descriptionList]) {
        expect(t.ops.some(([op, , made]) => op === "create" && made === tag)).toBe(true)
      }
      yield* t.emitTo(t.find("diff")!, "toggle", { file: 0, open: false })
      yield* t.emitTo(t.find("table")!, "toggle", { key: "src", open: true })
      yield* t.emitTo(t.find("split")!, "dismiss", { reason: "overlay" })
      yield* t.emitTo(t.find("callout")!, "dismiss", { reason: "close" })
      expect(t.text("log")).toBe("file:0:false row:src:true dismiss:overlay dismiss:close")
    }).pipe(Effect.scoped))

  it.effect("findMarkdown passes its dialect to the host", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Kit, {})
      t.answerContent(() => [[[5, 6]]])
      yield* t.press("find")
      expect(t.text("log")).toBe("found:[[[5,6]]]")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([["findMarkdown", -1, { source: "a <b>b</b>", query: "b", dialect: { htmlAsText: true } }]])
    }).pipe(Effect.scoped))
})
