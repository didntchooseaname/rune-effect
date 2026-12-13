import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Autocomplete, Combobox, Select } from "@effect/ui-rune-kit"
import { button, card } from "./ui.ts"

const themes = [
  { value: "system", label: "Match the system" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "contrast", label: "High contrast", disabled: true }
]

const languages = ["Elixir", "Erlang", "Gleam", "Go", "Haskell", "OCaml", "Rust", "Scala", "TypeScript", "Zig"].map((l) => ({
  value: l.toLowerCase(),
  label: l
}))

const cities = [
  "Amsterdam",
  "Athens",
  "Berlin",
  "Bern",
  "Genève",
  "Kraków",
  "Lisbon",
  "London",
  "Madrid",
  "Málaga",
  "Oslo",
  "Paris",
  "Prague",
  "Rome",
  "Vienna",
  "Zürich"
].map((c) => ({ value: c }))

const PickersMessage = UiSchema.TaggedEnum({
  RequestedOpenThemeSelect: {},
  RequestedCloseThemeSelect: {},
  PickedThemeSelect: { value: Schema.String },
  RequestedOpenLanguageCombobox: {},
  RequestedCloseLanguageCombobox: {},
  RequestedInputLanguageCombobox: { text: Schema.String },
  PickedLanguageCombobox: { value: Schema.NullOr(Schema.String) },
  RequestedOpenCityAutocomplete: {},
  RequestedCloseCityAutocomplete: {},
  UpdatedCityAutocomplete: { value: Schema.String }
})

const field = { h: 30, px: 8, radius: 6, border: "separator", fill: "bg", w: 220 } as const
const popup = { pad: 4, gap: 2, radius: 8, fill: "card", border: "card-border", minW: 220, maxH: 220 } as const
const option = <Msg>(h: Rune.H<Msg>, on: boolean) => h.row.style({ px: 8, py: 5, radius: 5, hover: "hover", gap: 6, align: "center", ...(on ? { fill: "press" } : {}) })

export const Pickers = Rune.component({
  name: "Pickers",
  model: Schema.Struct({
    themeOpen: Schema.Boolean,
    theme: Schema.String,
    languageOpen: Schema.Boolean,
    languageInput: Schema.String,
    language: Schema.NullOr(Schema.String),
    cityOpen: Schema.Boolean,
    city: Schema.String
  }),
  message: PickersMessage
}).make({
  init: () => ({ themeOpen: false, theme: "system", languageOpen: false, languageInput: "", language: null, cityOpen: false, city: "" }),
  update: {
    RequestedOpenThemeSelect: ($) => $.evolve({ themeOpen: true }),
    RequestedCloseThemeSelect: ($) => $.evolve({ themeOpen: false }),
    PickedThemeSelect: ($, m) => $.evolve({ theme: () => m.value }),
    RequestedOpenLanguageCombobox: ($) => $.evolve({ languageOpen: true }),
    RequestedCloseLanguageCombobox: ($) => $.evolve({ languageOpen: false }),
    RequestedInputLanguageCombobox: ($, m) => $.evolve({ languageInput: () => m.text }),
    PickedLanguageCombobox: ($, m) => $.evolve({ language: () => m.value }),
    RequestedOpenCityAutocomplete: ($) => $.evolve({ cityOpen: true }),
    RequestedCloseCityAutocomplete: ($) => $.evolve({ cityOpen: false }),
    UpdatedCityAutocomplete: ($, m) => $.evolve({ city: () => m.value })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "SELECT").children(
        Select(h, {
          props: { open: model.themeOpen, items: themes, value: model.theme, id: "theme" },
          onEmit: {
            RequestedOpen: () => PickersMessage.RequestedOpenThemeSelect(),
            RequestedClose: () => PickersMessage.RequestedCloseThemeSelect(),
            Picked: ({ value }) => (typeof value === "string" ? PickersMessage.PickedThemeSelect({ value }) : undefined)
          },
          view: (select) =>
            h.row.style({ gap: 10, align: "center" }).children(
              select.label(h.text.style({ w: 90 })).children("Appearance"),
              select.trigger(button(h, "theme").style({ w: 180, justify: "between" })).children(
                select.value(h.text).children(select.valueText),
                select.icon(h.text.style({ color: "text-secondary" })).children("v")
              ),
              select.open &&
                select.positioner(h.col.style(popup)).children(
                  select.list(h.col.style({ gap: 2 })).children(
                    ...themes.map((t) =>
                      select.item({ element: option(h, select.highlighted === t.value).style({ opacity: t.disabled === true ? 0.4 : 1 }), value: t.value }).children(
                        h.text.style({ w: 12, color: "accent" }).children(select.itemIndicator({ element: h.span, value: t.value })?.children("*") ?? ""),
                        select.itemText(h.text).children(t.label)
                      )
                    )
                  )
                )
            )
        }),
        h.text.style({ id: "theme-state", size: 11, color: "text-secondary" }).children(`Theme: ${model.theme}`)
      ),
      card(h, "COMBOBOX").children(
        Combobox(h, {
          props: { open: model.languageOpen, inputValue: model.languageInput, items: languages, value: model.language, id: "language", autoHighlight: true, placeholder: "Search languages" },
          onEmit: {
            RequestedOpen: () => PickersMessage.RequestedOpenLanguageCombobox(),
            RequestedClose: () => PickersMessage.RequestedCloseLanguageCombobox(),
            RequestedInputValue: ({ inputValue }) => PickersMessage.RequestedInputLanguageCombobox({ text: inputValue }),
            Picked: ({ value }) => (typeof value === "string" || value === null ? PickersMessage.PickedLanguageCombobox({ value }) : undefined),
            Highlighted: () => undefined
          },
          view: (combo) =>
            h.col.style({ gap: 6 }).children(
              combo.label(h.text).children("Favorite language"),
              combo.inputGroup(h.row.style({ gap: 4, align: "center" })).children(
                combo.input(h.input.style(field)),
                combo.trigger(button(h, "language-trigger")).children(h.text("v")),
                combo.clear({ element: button(h, "language-clear") })?.children(h.text("Clear"))
              ),
              combo.open &&
                combo.positioner(h.col.style(popup)).children(
                  combo.listEmpty
                    ? combo.empty(h.text.style({ pad: 8, color: "text-secondary" })).children("No language matches")
                    : combo.list(h.scroll.style({ gap: 2, shrink: 1, minH: 0 })).children(
                      ...combo.items.map((l) => combo.item({ element: option(h, combo.highlighted === l.value), value: l.value }).children(h.text(l.label)))
                    )
                )
            )
        }),
        h.text.style({ id: "language-state", size: 11, color: "text-secondary" }).children(`Language: ${model.language ?? "none"}`)
      ),
      card(h, "AUTOCOMPLETE").children(
        Autocomplete(h, {
          props: { open: model.cityOpen, value: model.city, items: cities, id: "city", filter: "startsWith", locale: "en-US", placeholder: "City" },
          onEmit: {
            RequestedOpen: () => PickersMessage.RequestedOpenCityAutocomplete(),
            RequestedClose: () => PickersMessage.RequestedCloseCityAutocomplete(),
            Updated: ({ value }) => PickersMessage.UpdatedCityAutocomplete({ value }),
            Highlighted: () => undefined
          },
          view: (auto) =>
            h.col.style({ gap: 6 }).children(
              auto.label(h.text).children("Destination"),
              auto.input(h.input.style(field)),
              auto.open && !auto.listEmpty &&
                auto.positioner(h.col.style(popup)).children(
                  auto.list(h.col.style({ gap: 2 })).children(
                    ...auto.items.map((c) => auto.item({ element: option(h, auto.highlighted === c.value), value: c.value }).children(h.text(c.label)))
                  )
                )
            )
        }),
        h.text.style({ id: "city-state", size: 11, color: "text-secondary" }).children(`Going to ${model.city === "" ? "nowhere yet" : model.city}`)
      )
    )
})
