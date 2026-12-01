import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { NavigationLinks } from "../src/NavigationLinks.ts"

const HeaderMessage = UiSchema.TaggedEnum({ PressedLink: { path: Schema.String } })

const pages = ["home", "docs", "blog"]

const Header = Rune.component({
  name: "Header",
  model: Schema.Struct({ path: Schema.String }),
  message: HeaderMessage
}).make({
  init: () => ({ path: "docs" }),
  update: { PressedLink: ($, { path }) => $.evolve({ path }) },
  view: (h, model) =>
    NavigationLinks(h, {
      props: { orientation: "vertical" },
      view: (navigationLinks) =>
        navigationLinks.root(h.col.style({ id: "nav", label: "Main" })).children(
          navigationLinks.list(h.col.style({ id: "list" })).children(
            pages.map((page) =>
              navigationLinks.item(h.row).children(
                navigationLinks.link({
                  element: h.row.style({ id: page }).on("press", HeaderMessage.PressedLink({ path: page })),
                  active: page === model.path
                }).children(h.text(page))
              )
            )
          )
        )
    })
})

describe("NavigationLinks", () => {
  it.effect("marks the link to the page shown as the current one", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Header, {})
      expect(t.prop("nav", "role")).toBe("navigation")
      expect(t.prop("list", "role")).toBe("list")
      expect(t.prop("list", "directionalFocus")).toBe(true)
      expect(t.prop("list", "orientation")).toBe("vertical")
      expect(t.prop("docs", "role")).toBe("link")
      expect(t.prop("docs", "current")).toBe("page")
      expect(t.prop("home", "current")).toBeUndefined()
      expect(t.prop("home", "focusable")).toBe(true)
      yield* t.press("blog")
      expect(t.prop("blog", "current")).toBe("page")
      expect(t.prop("docs", "current")).toBeUndefined()
    }).pipe(Effect.scoped))
})
