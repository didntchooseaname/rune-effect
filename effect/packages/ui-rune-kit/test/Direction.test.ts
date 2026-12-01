import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { DirectionProvider } from "../src/DirectionProvider.ts"
import { OTPField } from "../src/OTPField.ts"
import { RadioGroup } from "../src/RadioGroup.ts"

const RegionMessage = UiSchema.TaggedEnum({
  PickedSizeRadioGroup: { value: Schema.String },
  ToggledDirection: {}
})

const sizes = [{ value: "s" }, { value: "m" }, { value: "l" }]

const Region = Rune.component({
  name: "Region",
  model: Schema.Struct({ size: Schema.String, rtl: Schema.Boolean }),
  message: RegionMessage
}).make({
  init: () => ({ size: "m", rtl: true }),
  update: {
    PickedSizeRadioGroup: ($, { value }) => $.evolve({ size: value }),
    ToggledDirection: ($) => $.evolve({ rtl: (rtl) => !rtl })
  },
  view: (h, model) =>
    h.col.children(
      h.row.style({ id: "flip" }).on("press", RegionMessage.ToggledDirection()),
      DirectionProvider(h, {
        props: { direction: model.rtl ? "rtl" : "ltr" },
        view: (direction) =>
          h.col.style({ id: "region", dir: direction.direction }).children(
            h.text.style({ id: "direction" }).children(direction.direction),
            RadioGroup(h, {
              props: { value: model.size, items: sizes },
              onEmit: { Picked: ({ value }) => RegionMessage.PickedSizeRadioGroup({ value }) },
              view: (radioGroup) =>
                radioGroup.root(h.row).children(
                  sizes.map(({ value }) => radioGroup.radio({ element: h.row.style({ id: `size-${value}` }), value }))
                )
            }),
            OTPField(h, {
              props: { value: Redacted.make("12"), length: 4, id: "code" },
              view: (otp) =>
                otp.root(h.row).children(
                  Array.from({ length: otp.length }, (_, index) => otp.input({ element: h.input, index }))
                )
            })
          )
      })
    )
})

const key = (k: string) => ({ key: k, shift: false, ctrl: false, alt: false, meta: false, mod: false })

describe("DirectionProvider", () => {
  it.effect("shares the direction, which the consumer lays the region out in", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Region, {})
      expect(t.text("direction")).toBe("rtl")
      expect(t.prop("region", "dir")).toBe("rtl")
      yield* t.press("flip")
      expect(t.text("direction")).toBe("ltr")
      expect(t.prop("region", "dir")).toBe("ltr")
    }).pipe(Effect.scoped))

  it.effect("swaps Left and Right for the keys components handle themselves", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Region, {})
      yield* t.emitTo(t.find("size-m")!, "keydown", key("ArrowLeft"))
      expect(t.prop("size-l", "checked")).toBe(true)
      yield* t.emitTo(t.find("code")!, "focus")
      yield* t.emitTo(t.find("code")!, "keydown", key("ArrowLeft"))
      expect(t.prop("code-1", "focused")).toBe(true)
      yield* t.press("flip")
      yield* t.emitTo(t.find("size-l")!, "keydown", key("ArrowLeft"))
      expect(t.prop("size-m", "checked")).toBe(true)
      yield* t.emitTo(t.find("code-1")!, "keydown", key("ArrowLeft"))
      expect(t.prop("code", "focused")).toBe(true)
    }).pipe(Effect.scoped))
})
