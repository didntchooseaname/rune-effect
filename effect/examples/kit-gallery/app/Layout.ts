import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { DirectionProvider, NavigationLinks, RadioGroup, Slider, VirtualKeyboard } from "@effect/ui-rune-kit"
import { button, card } from "./ui.ts"

const LayoutMessage = UiSchema.TaggedEnum({
  ToggledDirection: {},
  PickedAlignRadioGroup: { value: Schema.String },
  MovedBalanceSlider: { value: Schema.Number },
  PressedSectionLink: { section: Schema.String },
  MovedKeyboard: { inset: Schema.Number }
})

const sections = ["overview", "guides", "reference"]

const aligns = ["start", "middle", "end"].map((value) => ({ value }))

export const Layout = Rune.component({
  name: "Layout",
  model: Schema.Struct({ rtl: Schema.Boolean, align: Schema.String, balance: Schema.Number, section: Schema.String, keyboard: Schema.Number }),
  message: LayoutMessage
}).make({
  init: () => ({ rtl: true, align: "start", balance: 50, section: "overview", keyboard: 0 }),
  update: {
    ToggledDirection: ($) => $.evolve({ rtl: (rtl) => !rtl }),
    PickedAlignRadioGroup: ($, { value }) => $.evolve({ align: value }),
    MovedBalanceSlider: ($, { value }) => $.evolve({ balance: value }),
    PressedSectionLink: ($, { section }) => $.evolve({ section }),
    MovedKeyboard: ($, { inset }) => $.evolve({ keyboard: inset })
  },
  subscriptions: () => [VirtualKeyboard.TrackKeyboard((band) => LayoutMessage.MovedKeyboard({ inset: band?.inset ?? 0 }))],
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "NAVIGATION LINKS").children(
        NavigationLinks(h, {
          view: (navigationLinks) =>
            navigationLinks.root(h.row.style({ label: "Sections" })).children(
              navigationLinks.list(h.row.style({ gap: 4 })).children(
                sections.map((section) =>
                  navigationLinks.item(h.row).children(
                    navigationLinks.link({
                      element: h.row.style({ id: `section-${section}`, px: 10, py: 5, radius: 6, hover: "hover", ...(section === model.section ? { fill: "press" } : {}) })
                        .on("press", LayoutMessage.PressedSectionLink({ section })),
                      active: section === model.section
                    }).children(h.text(section[0]!.toUpperCase() + section.slice(1)))
                  ))
              )
            )
        }),
        h.text.style({ id: "section-state", size: 11, color: "text-secondary" }).children(`Showing ${model.section}`)
      ),
      card(h, "VIRTUAL KEYBOARD").children(
        h.text.style({ id: "keyboard-state", color: "text-secondary" }).children(
          model.keyboard === 0 ? "No software keyboard" : `The keyboard covers ${model.keyboard} points`
        ),
        h.view.style({ id: "keyboard-room", h: model.keyboard })
      ),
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
                        h.view.style({ w: 14, h: 14, radius: 7, border: radioGroup.value === value ? "accent" : "text-secondary", borderWidth: 1.5 }),
                        h.text(value)
                      ))
                  )
              }),
              Slider(h, {
                props: { value: model.balance, step: 10, id: "balance" },
                onEmit: { Moved: ({ value }) => LayoutMessage.MovedBalanceSlider({ value: typeof value === "number" ? value : value[0]! }), Committed: () => undefined },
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
