import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneSystem } from "../src/index.ts"
import { answer, events, props } from "../src/internal/protocol.ts"
import { RuneLocator, RuneScene, RuneTest } from "../src/testing/index.ts"

const Heard = UiSchema.TaggedEnum({ Tapped: { by: Schema.String } })

const Player = Rune.component({ name: "Player", model: Schema.Array(Schema.String), message: Heard }).make({
  init: () => [],
  update: { Tapped: ($, m) => [...$.model, m.by] },
  subscriptions: () => [RuneSystem.onMagicTap(Heard.Tapped({ by: "app" }))],
  view: (h, log) =>
    h.col.style({ id: "root", role: "main", label: "Player" }).children(
      h.row.style({ id: "tabs", role: "tablist", focusGroup: true, focusFollows: false }).children(
        h.row.style({ id: "queue", role: "tab", focusable: true, landmarkEntry: true }).children(h.text("Queue"))
      ),
      h.view.style({ id: "transport", role: "group", label: "Transport" }).on("magictap", Heard.Tapped({ by: "transport" })),
      h.view.style({ id: "trash", role: "button", help: "Delete" }),
      h.view.style({ id: "more", role: "button", help: "More", helpWhenTruncated: true }),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("focus and accessibility", () => {
  it.effect("sends manual activation and the landmark entry", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Player, {})
      expect(t.prop("tabs", "focusFollows")).toBe(false)
      expect(t.prop("queue", "landmarkEntry")).toBe(true)
      expect(props.landmarkEntry).toBeGreaterThan(props.escapeBand)
      expect(events.magictap).toBeGreaterThan(events.rotate)
    }).pipe(Effect.scoped))

  it.effect("hands Magic Tap to the element that handles it, then to the app, which claims it", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Player, {})
      const taken = yield* t.emitTo(t.find("transport")!, "magictap", {})
      expect(taken & answer.handled).toBe(answer.handled)
      expect((yield* t.emit("magictap", {})) & answer.prevented).toBe(answer.prevented)
      expect(t.text("log")).toBe("transport app")
    }).pipe(Effect.scoped))

  it.effect("names an unlabelled button by its tooltip, as Rune does", () =>
    Effect.gen(function*() {
      const s = yield* RuneScene.make(Player, {})
      s.expect(RuneLocator.role("button", { name: "Delete" })).toHaveCount(1)
        .expect(RuneLocator.id("trash")).toHaveAccessibleName("Delete")
        .expect(RuneLocator.role("button", { name: "More" })).toHaveCount(0)
        .expect(RuneLocator.role("tab", { name: "Queue" })).toHaveCount(1)
    }))
})
