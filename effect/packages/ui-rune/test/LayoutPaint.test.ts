import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "../src/index.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  LinkFocused: { width: Schema.Number },
  LinkBlurred: {}
})

const png = new Uint8Array([137, 80, 78, 71])
const lifted = [{ y: 4, blur: 8, color: "#00000066", drop: true }, { y: 1, blur: 2 }] as const
const sections = [{ count: 6, headerHeight: 20 }, { count: 3, sticky: true }] as const

const Reach = Rune.component({ name: "Reach", model: Schema.Array(Schema.String), message: Msg }).make({
  init: () => [],
  update: {
    LinkFocused: ($, m) => [...$.model, `focus:${m.width}`],
    LinkBlurred: ($) => [...$.model, "blur"]
  },
  view: (h, log) =>
    h.col.style({ id: "root", minW: "50%", maxW: 600, overscroll: "contain" }).children(
      h.text.style({ id: "log" }).children(log.join(" ")),
      h.view.style({ id: "card", basis: "25%", shadow: lifted, screenBox: true, loop: "spin:1:essential" }),
      h.view.style({
        id: "shaded",
        shader: "@fragment fn fs_main(in: RuneShaderIn) -> @location(0) vec4<f32> { return rune_tex0(in.uv); }",
        shaderTextures: ["icons/mark.png", { src: png, fit: "cover" }]
      }),
      h.scroll.style({ id: "inner", overscroll: ["auto", "none"] }).children(
        h.col.style({ id: "grid", virtual: { count: 0, size: 40, grid: { cell: [50, 40], cols: 4, sections } } })
      ),
      h.text.children(
        h.span.style({ id: "docs", href: "https://example.com/" })
          .on("focus", (p) => Msg.LinkFocused({ width: p.width ?? 0 }))
          .on("blur", Msg.LinkBlurred())
          .children("docs")
      ),
      h.input.style({ id: "field", spellcheck: true, spellcheckSkip: [[0, 4]] }),
      h.spinner.style({ id: "spinner", essential: true }),
      h.loader.style({ id: "loader", essential: true })
    )
})

describe("layout limits, drop shadows, shader pictures and link focus", () => {
  it.effect("sends the new props", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Reach, {})
      expect(t.prop("root", "minW")).toBe("50%")
      expect(t.prop("root", "overscroll")).toBe("contain")
      expect(t.prop("inner", "overscroll")).toEqual(["auto", "none"])
      expect(t.prop("card", "basis")).toBe("25%")
      expect(t.prop("card", "shadow")).toEqual(lifted)
      expect(t.prop("card", "screenBox")).toBe(true)
      expect(t.prop("card", "loop")).toBe("spin:1:essential")
      expect(t.prop("shaded", "shaderTextures")).toEqual(["icons/mark.png", { src: png, fit: "cover" }])
      expect(t.prop("grid", "virtual")).toEqual({ count: 0, size: 40, grid: { cell: [50, 40], cols: 4, sections } })
      expect(t.prop("field", "spellcheckSkip")).toEqual([[0, 4]])
      expect(t.prop("spinner", "essential")).toBe(true)
      expect(t.prop("loader", "essential")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("hears a link span take and lose keyboard focus", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Reach, {})
      yield* t.emitTo(t.find("docs")!, "focus", { x: 0, y: 0, width: 32, height: 16 })
      yield* t.emitTo(t.find("docs")!, "blur")
      expect(t.text("log")).toBe("focus:32 blur")
    }).pipe(Effect.scoped))
})
