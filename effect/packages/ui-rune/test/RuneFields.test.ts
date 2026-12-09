import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "../src/index.ts"
import { events, props } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  Pressed: { offset: Schema.Number, clicks: Schema.Number, mod: Schema.Boolean },
  Sent: { value: Schema.String }
})

const Composer = Rune.component({ name: "Composer", model: Schema.Array(Schema.String), message: Msg }).make({
  init: () => [],
  update: {
    Pressed: ($, m) => [...$.model, `press:${m.offset}:${m.clicks}${m.mod ? ":mod" : ""}`],
    Sent: ($, m) => [...$.model, `sent:${m.value}`]
  },
  view: (h, log) =>
    h.col.children(
      h.input.style({ id: "search", selectAllOnFocus: true, caretStyle: { width: 2, radius: 1, pulse: 1000 } })
        .on("inputpress", (p) => Msg.Pressed({ offset: p.offset ?? -1, clicks: p.clicks, mod: p.mod })),
      h.textarea.style({
        id: "message",
        returnInsertsNewline: false,
        lineLayouts: [{ firstLineX: -12, wrapX: 0 }, null, { nowrap: true }]
      }).on("submit", (p) => Msg.Sent({ value: p.value })),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("field keys, carets and presses", () => {
  it.effect("sends the props and routes inputpress and a textarea's submit", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Composer, {})
      expect(t.prop("search", "selectAllOnFocus")).toBe(true)
      expect(t.prop("search", "caretStyle")).toEqual({ width: 2, radius: 1, pulse: 1000 })
      expect(t.prop("message", "returnInsertsNewline")).toBe(false)
      expect(t.prop("message", "lineLayouts")).toEqual([{ firstLineX: -12, wrapX: 0 }, null, { nowrap: true }])
      expect(events.inputpress).toBeGreaterThan(events.keyup)
      expect(props.lineLayouts).toBeGreaterThan(props.selectAllOnFocus)
      const press = { x: 4, y: 4, width: 100, height: 20, windowX: 4, windowY: 4, clicks: 2, touch: false }
      const mods = { shift: false, ctrl: false, alt: false, meta: false, mod: true }
      yield* t.emitTo(t.find("search")!, "inputpress", { ...press, ...mods, offset: 3, glyphOffset: 2 })
      yield* t.emitTo(t.find("message")!, "submit", { value: "hello" })
      expect(t.text("log")).toBe("press:3:2:mod sent:hello")
    }).pipe(Effect.scoped))
})
