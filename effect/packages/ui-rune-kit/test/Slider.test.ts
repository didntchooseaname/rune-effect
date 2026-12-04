import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Slider, SliderThumbCollisionBehavior } from "../src/Slider.ts"

const BandMessage = UiSchema.TaggedEnum({
  MovedBandSlider: { value: Schema.Array(Schema.Number) },
  CommittedBandSlider: {}
})

const Band = Rune.component({
  name: "Band",
  props: Schema.Struct({ collision: SliderThumbCollisionBehavior, gap: Schema.Number }),
  model: Schema.Struct({ band: Schema.Array(Schema.Number), commits: Schema.Number }),
  message: BandMessage
}).make({
  init: () => ({ band: [20, 60], commits: 0 }),
  update: {
    MovedBandSlider: ($, { value }) => $.evolve({ band: value }),
    CommittedBandSlider: ($) => $.evolve({ commits: (n) => n + 1 })
  },
  view: (h, model) =>
    Slider(h, {
      props: { value: model.band, step: 10, thumbCollisionBehavior: h.props.collision, minStepsBetweenValues: h.props.gap, id: "band" },
      onEmit: {
        Moved: ({ value }) => BandMessage.MovedBandSlider({ value: typeof value === "number" ? [value] : value }),
        Committed: () => BandMessage.CommittedBandSlider()
      },
      view: (slider) =>
        slider.root(h.col).children(
          slider.control(h.row).children(
            slider.track(h.row).children(
              h.view.style({ id: "spacer", w: `${slider.indicatorStart}%` }),
              slider.thumb({ element: h.view, index: 0 }),
              slider.indicator(h.view.style({ id: "fill" })),
              slider.thumb({ element: h.view, index: 1 })
            )
          ),
          h.text.style({ id: "state" }).children(`${slider.values.join("-")} ${model.commits} ${slider.activeThumbIndex}`)
        )
    })
})

const drag = (phase: "down" | "move" | "up", x: number, rtl = false) => ({ phase, x, y: 0, width: 100, height: 10, dx: 0, dy: 0, rtl })

describe("Slider with two thumbs", () => {
  it.effect("draws each thumb at its value and the indicator between them", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Band, { collision: "push", gap: 0 })
      expect(t.prop("band-thumb-0", "range")).toEqual([20, 0, 100])
      expect(t.prop("band-thumb-1", "range")).toEqual([60, 0, 100])
      expect(t.prop("spacer", "w")).toBe("20%")
      expect(t.prop("fill", "w")).toBe("40%")
      expect(t.prop("band-control", "gesture")).toEqual({ axis: "x", steps: 10 })
    }).pipe(Effect.scoped))

  it.effect("drags the nearest thumb, pushing the other along", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Band, { collision: "push", gap: 1 })
      const control = t.find("band-control")!
      yield* t.emitTo(control, "drag", drag("down", 70))
      expect(t.text("state")).toBe("20-70 0 -1")
      yield* t.emitTo(control, "drag", drag("move", 10))
      expect(t.text("state")).toBe("0-10 0 -1")
      yield* t.emitTo(control, "drag", drag("up", 10))
      expect(t.text("state")).toBe("0-10 1 -1")
    }).pipe(Effect.scoped))

  it.effect("swaps past the other thumb or stops at it", () =>
    Effect.gen(function*() {
      const swap = yield* RuneTest.mount(Band, { collision: "swap", gap: 0 })
      const control = swap.find("band-control")!
      yield* swap.emitTo(control, "drag", drag("down", 30))
      yield* swap.emitTo(control, "drag", drag("move", 80))
      expect(swap.text("state")).toBe("60-80 0 -1")
      yield* swap.emitTo(control, "drag", drag("move", 50))
      expect(swap.text("state")).toBe("50-60 0 -1")
      const none = yield* RuneTest.mount(Band, { collision: "none", gap: 0 })
      const stop = none.find("band-control")!
      yield* none.emitTo(stop, "drag", drag("down", 30))
      yield* none.emitTo(stop, "drag", drag("move", 90))
      expect(none.text("state")).toBe("60-60 0 -1")
    }).pipe(Effect.scoped))

  it.effect("steps a thumb by keys only as far as its neighbour allows, with Home and End", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Band, { collision: "push", gap: 1 })
      const low = t.find("band-thumb-0")!
      yield* t.emitTo(low, "focus")
      yield* t.emitTo(low, "step", { delta: Infinity })
      expect(t.text("state")).toBe("50-60 1 0")
      yield* t.emitTo(low, "step", { delta: 1 })
      expect(t.text("state")).toBe("50-60 1 0")
      yield* t.emitTo(low, "step", { delta: -Infinity })
      expect(t.text("state")).toBe("0-60 2 0")
      yield* t.emitTo(t.find("band-thumb-1")!, "step", { delta: 10 })
      expect(t.text("state")).toBe("0-70 3 0")
    }).pipe(Effect.scoped))

  it.effect("reads a right-to-left drag from the right", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Band, { collision: "push", gap: 0 })
      const control = t.find("band-control")!
      yield* t.emitTo(control, "drag", drag("down", 10, true))
      yield* t.emitTo(control, "drag", drag("up", 10, true))
      expect(t.text("state")).toBe("20-90 1 -1")
    }).pipe(Effect.scoped))
})
