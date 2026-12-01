import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import * as VirtualKeyboard from "../src/VirtualKeyboard.ts"

const ComposerMessage = UiSchema.TaggedEnum({
  MovedKeyboard: { inset: Schema.Number, bottom: Schema.NullOr(Schema.Number) },
  ToggledComposer: {}
})

const Inset = Rune.component({
  name: "Inset",
  model: Schema.Struct({ log: Schema.Array(Schema.String), tracking: Schema.Boolean }),
  message: ComposerMessage
}).make({
  init: () => ({ log: [], tracking: true }),
  update: {
    MovedKeyboard: ($, { bottom, inset }) => $.evolve({ log: (l) => [...l, bottom === null ? "none" : `${inset}@${bottom}`] }),
    ToggledComposer: ($) => $.evolve({ tracking: (t) => !t })
  },
  subscriptions: ({ model }) =>
    model.tracking
      ? [
        VirtualKeyboard.TrackKeyboard((band) =>
          ComposerMessage.MovedKeyboard({ inset: band?.inset ?? 0, bottom: band === null ? null : band.bottom })
        )
      ]
      : [],
  view: (h, model) =>
    h.col.children(
      h.row.style({ id: "toggle" }).on("press", ComposerMessage.ToggledComposer()),
      h.text.style({ id: "log" }).children(model.log.join(" "))
    )
})

describe("VirtualKeyboard", () => {
  it("reuses step: a keyboard over the bottom of the window leaves a band above it", () => {
    const closed = VirtualKeyboard.sampleOf({ inset: 0, width: 400, height: 800 })
    const state = VirtualKeyboard.initialState(closed)
    expect(VirtualKeyboard.step(state, closed).band).toBeNull()
    const { band } = VirtualKeyboard.step(state, VirtualKeyboard.sampleOf({ inset: 300, width: 400, height: 800 }))
    expect(band).toEqual({ top: 0, bottom: 500, inset: 300, resizing: false })
    expect(VirtualKeyboard.step(state, VirtualKeyboard.sampleOf({ inset: 40, width: 400, height: 800 })).band).toBeNull()
  })

  it.effect("reports the band on start and each time it changes", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Inset, {})
      yield* t.emit("keyboard", { inset: 0, width: 400, height: 800 })
      yield* t.emit("keyboard", { inset: 320, width: 400, height: 800 })
      yield* t.emit("keyboard", { inset: 320, width: 400, height: 800 })
      yield* t.emit("keyboard", { inset: 0, width: 400, height: 800 })
      expect(t.text("log")).toBe("none 320@480 none")
    }).pipe(Effect.scoped))

  it.effect("sends a keyboard already up to a subscription that starts after it", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Inset, {})
      yield* t.press("toggle")
      yield* t.emit("keyboard", { inset: 300, width: 400, height: 800 })
      expect(t.text("log")).toBe("")
      yield* t.press("toggle")
      expect(t.text("log")).toBe("300@500")
    }).pipe(Effect.scoped))
})
