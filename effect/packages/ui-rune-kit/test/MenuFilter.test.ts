import { describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Menu, menuFilter } from "../src/Menu.ts"

const commands = [
  { value: "copy", label: "Copier" },
  { value: "paste", label: "Coller" },
  { value: "folder", label: "Créer un dossier" },
  { value: "write", label: "Écrire" },
  { value: "summer", label: "Été", disabled: true },
  { value: "delete", label: "Supprimer" }
]

const Msg = UiSchema.TaggedEnum({
  Open: { open: Schema.Boolean },
  Query: { query: Schema.String, reason: Schema.String },
  Picked: { value: Schema.String }
})

const Page = Rune.component({
  name: "Page",
  props: Schema.Struct({ locale: Schema.String }),
  model: Schema.Struct({ open: Schema.Boolean, query: Schema.String, log: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: () => ({ open: false, query: "", log: [] }),
  update: {
    Open: ($, { open }) => $.evolve({ open: () => open }),
    Query: ($, { query, reason }) => $.evolve({ query: () => query, log: (log) => [...log, `query ${reason}`] }),
    Picked: ($, { value }) => $.evolve({ log: (log) => [...log, `picked ${value}`] })
  },
  view: (h, model) =>
    h.col.children(
      Menu(h, {
        props: { open: model.open, items: commands, query: model.query, locale: h.props.locale, autoHighlight: true, id: "commands" },
        onEmit: {
          RequestedOpen: () => Msg.Open({ open: true }),
          RequestedClose: () => Msg.Open({ open: false }),
          RequestedQuery: ({ query, reason }) => Msg.Query({ query, reason }),
          Picked: ({ value }) => Msg.Picked({ value }),
          Highlighted: () => undefined
        },
        view: (menu) =>
          h.col.children(
            menu.trigger({ element: h.row.style({ id: "open" }) }).children(h.text("Commands")),
            menu.open &&
              menu.positioner(h.col).children(
                menu.popup(h.col).children(
                  h.row.children(menu.input(h.input.style({ id: "search" })), menu.clear(h.row.style({ id: "clear" }))),
                  menu.list(h.col).children(
                    ...commands.map((c) => menu.item({ element: h.row, value: c.value }).children(h.text(c.label)))
                  ),
                  menu.empty(h.text.style({ id: "empty" }))?.children("No command")
                )
              ),
            h.text.style({ id: "highlighted" }).children(String(menu.highlighted))
          )
      }),
      h.text.style({ id: "log" }).children(model.log.join(","))
    )
})

const search = RuneLocator.id("search")
const highlighted = RuneLocator.id("highlighted")
const log = RuneLocator.id("log")
const item = (name: string) => RuneLocator.role("menuitem", { name })
const list = RuneLocator.id("commands-list")

describe("menuFilter", () => {
  it("matches as the locale compares, with collator options over the defaults", () => {
    expect(menuFilter({ locale: "fr-FR" }).startsWith("Été", "ete")).toBe(true)
    expect(menuFilter({ locale: "fr-FR", sensitivity: "accent" }).startsWith("Été", "ete")).toBe(false)
    expect(menuFilter({ locale: "fr-FR", sensitivity: "accent" }).startsWith("Été", "ÉTÉ")).toBe(true)
    expect(menuFilter().contains("Créer un dossier", "UN DOSS")).toBe(true)
  })
})

layer(TestHost.layer(), { buildPerTest: true })("a filtering Menu", (it) => {
  it.effect("keeps focus in its input, hides what the query leaves out and picks the highlighted item", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { locale: "fr-FR" })
      yield* play.click(RuneLocator.id("open"))
      yield* play.expect(search).toBeFocused()
      yield* play.expect(list).toHaveProp("role", "menu")
      yield* play.expect(search).toHaveProp("role", "searchbox")
      yield* play.type(search, "CREER")
      yield* play.expect(item("Créer un dossier")).toHaveProp("hidden", false)
      yield* play.expect(item("Copier")).toHaveProp("hidden", true)
      yield* play.expect(highlighted).toHaveText("folder")
      yield* play.expect(item("Créer un dossier")).toHaveProp("id", "commands-list-folder")
      yield* play.expect(search).toHaveProp("activeDescendant", "commands-list-folder")
      yield* play.keydown(search, "Enter")
      yield* play.expect(log).toHaveText("query input-change,picked folder,query none")
      yield* play.expect(list).toBeAbsent()
    }))

  it.effect("moves the highlight with the arrows over the items that match, and says when none do", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { locale: "fr-FR" })
      yield* play.click(RuneLocator.id("open"))
      yield* play.type(search, "co")
      yield* play.expect(highlighted).toHaveText("copy")
      yield* play.keydown(search, "ArrowDown")
      yield* play.expect(highlighted).toHaveText("paste")
      yield* play.keydown(search, "ArrowDown")
      yield* play.expect(highlighted).toHaveText("copy")
      yield* play.type(search, "ete")
      yield* play.expect(item("Été")).toHaveProp("hidden", false)
      yield* play.expect(highlighted).toHaveText("summer")
      yield* play.keydown(search, "Enter")
      yield* play.expect(log).toHaveText("query input-change,query input-change")
      yield* play.type(search, "zz")
      yield* play.expect(RuneLocator.id("empty")).toHaveText("No command")
      yield* play.click(RuneLocator.id("clear"))
      yield* play.expect(search).toHaveValue("")
      yield* play.expect(RuneLocator.id("empty")).toBeAbsent()
      yield* play.expect(log).toHaveText("query input-change,query input-change,query input-change,query clear-press")
    }))

  it.effect("compares letters as its locale does", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Page, { locale: "sv-SE" })
      yield* play.click(RuneLocator.id("open"))
      yield* play.type(search, "ecrire")
      yield* play.expect(item("Écrire")).toHaveProp("hidden", false)
      yield* play.type(search, "SUPPRIMER")
      yield* play.expect(item("Supprimer")).toHaveProp("hidden", false)
      yield* play.expect(item("Écrire")).toHaveProp("hidden", true)
    }))
})
