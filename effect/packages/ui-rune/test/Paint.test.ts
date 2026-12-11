import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "../src/index.ts"
import { liveProps, props } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({ Flipped: {} })

const glass = { blur: 18, colorFilter: [{ saturate: 1.8 }, { brightness: 1.1 }] } as const
const tracks = ["min-content", { fitContent: 120 }, { minmax: [40, "1fr"] }] as const
const dashed = { d: "M0 0 H40", stroke: "accent", width: 2, cap: "square", join: "miter", dash: [6, 3], dashOffset: 1 } as const

const Painted = Rune.component({ name: "Painted", model: Schema.Number, message: Msg }).make({
  init: () => 0,
  update: { Flipped: ($) => $.model + 1 },
  view: (h, turns) =>
    h.col.style({ id: "root", gridRows: ["auto", "1fr"], alignContent: "between", justifyItems: "center", gridAutoFlow: "row-dense" })
      .children(
        h.view.style({
          id: "card",
          colorFilter: [{ grayscale: 1 }, { hueRotate: 90 }],
          blendMode: "multiply",
          backdropBlur: glass,
          mask: { stops: [1, [0.7, 1], [1, 0]], angle: 90 },
          motionBlur: { kind: "velocity", x: 300, shutterAngle: 90 },
          clip: "x",
          clipFadeX: [8, 16],
          shadowOutside: true,
          hoverScale: 1.05,
          hoverRadius: 12,
          scaleXY: [-1, 1],
          skew: [10, 0],
          transformMatrix: [1, 0, 0.2, 1, 0, 0],
          rotateY: 30,
          perspective: 800,
          scaleMode: "screen-units",
          pixelSnapOffset: false,
          motion: { rotateY: "spring:0.3" },
          liveRotateY: turns * 180,
          liveMotionBlur: [12, 0, 15, 0.1]
        }).on("press", Msg.Flipped()),
        h.view.style({ id: "grid", gridCols: tracks, stickyRight: 0, alignSelf: "baseline", hidden: true }),
        h.scroll.style({ id: "list", scrollFade: { width: 16, blur: 4, end: { width: 24, blur: 8 } } }),
        h.text.style({ id: "line", textDecoration: { line: "underline", style: "wavy", color: "accent", start: 2 } }).children(
          "Spelled ",
          h.span.style({ textDecoration: [{ line: "line-through", style: "double" }] }).children("wrnog")
        ),
        h.shape.style({ id: "chart", paths: [dashed] })
      )
})

describe("paint, transforms, filters and grids", () => {
  it.effect("sends the new props, and the live ones as live values", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Painted, {})
      expect(t.prop("card", "colorFilter")).toEqual([{ grayscale: 1 }, { hueRotate: 90 }])
      expect(t.prop("card", "backdropBlur")).toEqual(glass)
      expect(t.prop("card", "mask")).toEqual({ stops: [1, [0.7, 1], [1, 0]], angle: 90 })
      expect(t.prop("card", "motionBlur")).toEqual({ kind: "velocity", x: 300, shutterAngle: 90 })
      expect(t.prop("card", "clip")).toBe("x")
      expect(t.prop("card", "transformMatrix")).toEqual([1, 0, 0.2, 1, 0, 0])
      expect(t.prop("card", "motion")).toEqual({ rotateY: "spring:0.3" })
      expect(t.prop("root", "gridRows")).toEqual(["auto", "1fr"])
      expect(t.prop("grid", "gridCols")).toEqual(tracks)
      expect(t.prop("grid", "hidden")).toBe(true)
      expect(t.prop("list", "scrollFade")).toEqual({ width: 16, blur: 4, end: { width: 24, blur: 8 } })
      expect(t.prop("line", "textDecoration")).toEqual({ line: "underline", style: "wavy", color: "accent", start: 2 })
      expect(t.prop("chart", "paths")).toEqual([dashed])
      expect(liveProps.has(props.liveRotateY)).toBe(true)
      expect(liveProps.has(props.liveMotionBlur)).toBe(true)
      expect(t.ops).toContainEqual(["live", expect.any(Number), props.liveRotateY, 0])
      expect(t.ops).toContainEqual(["live", expect.any(Number), props.liveMotionBlur, [12, 0, 15, 0.1]])
      expect(t.ops).toContainEqual(["prop", expect.any(Number), props.blendMode, "multiply"])
      yield* t.emitTo(t.find("card")!, "press", { x: 1, y: 1 })
      expect(t.ops).toContainEqual(["live", expect.any(Number), props.liveRotateY, 180])
      expect(props.pixelSnapOffset).toBeGreaterThan(props.lineLayouts)
    }).pipe(Effect.scoped))
})
