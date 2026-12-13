import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Accordion, AccordionItem, Checkbox, CheckboxGroup, ToggleGroup, Toolbar } from "@effect/ui-rune-kit"
import { card } from "./ui.ts"

const GroupsMessage = UiSchema.TaggedEnum({
  ToggledFaqAccordion: { value: Schema.Array(Schema.String) },
  ToggledAlignToggleGroup: { value: Schema.Array(Schema.String) },
  UpdatedToppingsCheckboxGroup: { value: Schema.Array(Schema.String) },
  PressedFormatButton: { action: Schema.String }
})

const questions = [
  { value: "shipping", question: "How long does shipping take?", answer: "Three to five days." },
  { value: "returns", question: "Can I return an item?", answer: "Within thirty days, unused." },
  { value: "warranty", question: "Is there a warranty?", answer: "Two years on every part." }
]
const toppings = ["cheese", "olives", "basil"]

const box = <Msg>(h: Rune.H<Msg>, on: boolean, mixed = false) =>
  h.view.style({ w: 16, h: 16, radius: 4, border: on || mixed ? "accent" : "separator", borderWidth: 1.5, center: true, fill: on ? "accent" : "transparent" })
    .children(mixed ? h.view.style({ w: 8, h: 2, fill: "accent" }) : on ? h.view.style({ w: 6, h: 6, radius: 1, fill: "white" }) : null)

const segment = <Msg>(h: Rune.H<Msg>, id: string, on: boolean) =>
  h.row.style({ id, px: 10, py: 5, radius: 6, hover: "hover", ...(on ? { fill: "press" } : {}) })

export const Groups = Rune.component({
  name: "Groups",
  model: Schema.Struct({
    faq: Schema.Array(Schema.String),
    align: Schema.Array(Schema.String),
    toppings: Schema.Array(Schema.String),
    last: Schema.String
  }),
  message: GroupsMessage
}).make({
  init: () => ({ faq: ["shipping"], align: ["left"], toppings: ["cheese"], last: "" }),
  update: {
    ToggledFaqAccordion: ($, m) => $.evolve({ faq: () => m.value }),
    ToggledAlignToggleGroup: ($, m) => $.evolve({ align: () => m.value }),
    UpdatedToppingsCheckboxGroup: ($, m) => $.evolve({ toppings: () => m.value }),
    PressedFormatButton: ($, m) => $.evolve({ last: () => m.action })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "ACCORDION").children(
        Accordion(h, {
          props: { value: model.faq },
          onEmit: { Toggled: ({ value }) => GroupsMessage.ToggledFaqAccordion({ value }) },
          view: (accordion) =>
            accordion.root(h.col.style({ gap: 2 })).children(
              ...questions.map((q, index) =>
                AccordionItem(h, {
                  key: q.value,
                  props: { value: q.value, index },
                  view: (item) =>
                    item.root(h.col).children(
                      item.header(h.row).children(
                        item.trigger(h.row.style({ id: `faq-${q.value}`, grow: 1, py: 6, gap: 8, align: "center", radius: 6, hover: "hover" })).children(
                          h.text.style({ grow: 1, weight: "medium" }).children(q.question),
                          h.text.style({ color: "text-secondary" }).children(item.open ? "-" : "+")
                        )
                      ),
                      item.panel(h.col.style({ pb: 8 }))?.children(h.text.style({ id: `faq-${q.value}-answer`, color: "text-secondary" }).children(q.answer))
                    )
                })
              )
            )
        })
      ),
      card(h, "TOOLBAR AND TOGGLE GROUP").children(
        Toolbar(h, {
          props: { items: [{ value: "bold" }, { value: "italic" }, { value: "strike", disabled: true, focusableWhenDisabled: true }] },
          view: (toolbar) =>
            toolbar.root(h.row.style({ id: "format", gap: 4, align: "center", label: "Formatting" })).children(
              ...["bold", "italic", "strike"].map((v) => {
                const b = toolbar.button({ element: segment(h, `format-${v}`, false), value: v }).children(h.text(v[0]!.toUpperCase() + v.slice(1)))
                return toolbar.isDisabled(v) ? b.style({ opacity: 0.4 }) : b.on("press", GroupsMessage.PressedFormatButton({ action: v }))
              }),
              toolbar.separator(h.view.style({ w: 1, h: 18, fill: "separator", mx: 4 })),
              ToggleGroup(h, {
                props: { value: model.align, items: [{ value: "left" }, { value: "center" }, { value: "right" }] },
                onEmit: { Toggled: ({ value }) => GroupsMessage.ToggledAlignToggleGroup({ value }) },
                view: (group) =>
                  group.root(h.row.style({ gap: 2, label: "Alignment" })).children(
                    ...["left", "center", "right"].map((v) =>
                      group.item({ element: segment(h, `align-${v}`, group.value.includes(v)).style({ label: v }), value: v }).children(h.text(v))
                    )
                  )
              })
            )
        }),
        h.text.style({ id: "format-status", color: "text-secondary", size: 11 }).children(
          `${model.last === "" ? "No action yet" : `Applied ${model.last}`}, aligned ${model.align[0] ?? "nowhere"}`
        )
      ),
      card(h, "CHECKBOX GROUP").children(
        CheckboxGroup(h, {
          props: { value: model.toppings, allValues: toppings },
          onEmit: { Updated: ({ value }) => GroupsMessage.UpdatedToppingsCheckboxGroup({ value }) },
          view: (group) =>
            group.root(h.col.style({ gap: 8, label: "Toppings" })).children(
              Checkbox(h, {
                props: { parent: true, id: "toppings-all" },
                view: (c) => c.root(h.row.style({ gap: 8, align: "center", label: "All toppings" })).children(box(h, c.checked, c.indeterminate), h.text("All toppings"))
              }),
              ...toppings.map((t) =>
                Checkbox(h, {
                  key: t,
                  props: { value: t, id: `topping-${t}` },
                  view: (c) => c.root(h.row.style({ gap: 8, align: "center", pl: 22, label: t })).children(box(h, c.checked), h.text(t))
                })
              )
            )
        }),
        h.text.style({ id: "toppings-status", color: "text-secondary", size: 11 }).children(
          model.toppings.length === 0 ? "No toppings" : `With ${model.toppings.join(", ")}`
        )
      )
    )
})
