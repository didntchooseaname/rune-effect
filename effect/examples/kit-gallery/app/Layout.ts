import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { DirectionProvider, RadioGroup, Slider } from "@effect/ui-rune-kit"
import { button, card } from "./ui.ts"

const LayoutMessage = UiSchema.TaggedEnum({
  ToggledDirection: {},
  PickedAlignRadioGroup: { value: Schema.String },
  MovedBalanceSlider: { value: Schema.Number }
})

const aligns = ["start", "middle", "end"].map((value) => ({ value }))

export const Layout = Rune.component({
  name: "Layout",
  model: Schema.Struct({ rtl: Schema.Boolean, align: Schema.String, balance: Schema.Number }),
  message: LayoutMessage
}).make({
  init: () => ({ rtl: true, align: "start", balance: 50 }),
  update: {
    ToggledDirection: ($) => $.evolve({ rtl: (rtl) => !rtl }),
    PickedAlignRadioGroup: ($, { value }) => $.evolve({ align: value }),
    MovedBalanceSlider: ($, { value }) => $.evolve({ balance: value })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "DIRECTION PROVIDER").children(
        button(h, "direction-toggle").on("press", LayoutMessage.ToggledDirection()).children(
          h.text(model.rtl ? "Right to left" : "Left to right")
        ),
        DirectionProvider(h, {
          props: { direction: model.rtl ? "rtl" : "ltr" },
          view: (direction) =>
            h.col.style({ id: "direction-region", dir: direction.direction, gap: 10 }).children(
              h.row.style({ gap: 8 }).children(
                h.text.style({ id: "direction-first", weight: "medium" }).children("First"),
                h.text.style({ id: "direction-second", color: "text-secondary" }).children("Second")
              ),
              RadioGroup(h, {
                props: { value: model.align, items: aligns },
                onEmit: { Picked: ({ value }) => LayoutMessage.PickedAlignRadioGroup({ value }) },
                view: (radioGroup) =>
                  radioGroup.root(h.row.style({ gap: 12 })).children(
                    aligns.map(({ value }) =>
                      radioGroup.radio({ element: h.row.style({ id: `flow-${value}`, label: value, gap: 6, align: "center" }), value }).children(
                        h.view.style({ w: 14, h: 14, radius: 7, border: radioGroup.value === value ? "accent" : "separator", borderWidth: 1.5 }),
                        h.text(value)
                      ))
                  )
              }),
              Slider(h, {
                props: { value: model.balance, step: 10, id: "balance" },
                onEmit: { Moved: ({ value }) => LayoutMessage.MovedBalanceSlider({ value }), Committed: () => undefined },
                view: (slider) =>
                  slider.root(h.col.style({ gap: 6 })).children(
                    h.text.style({ id: "balance-text", size: 11, color: "text-secondary" }).children(`Balance ${slider.values[0]}`),
                    slider.control(h.row.style({ h: 20, align: "center", w: "full" })).children(
                      slider.track(h.row.style({ h: 20, align: "center", w: "full" })).children(
                        slider.indicator(h.view.style({ h: 4, radius: 2, fill: "accent" })),
                        slider.thumb(h.view.style({ label: "Balance", w: 16, h: 16, radius: 8, fill: "white", border: "separator", ml: -8 }))
                      )
                    )
                  )
              })
            )
        })
      )
    )
})
