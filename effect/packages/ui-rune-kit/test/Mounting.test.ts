import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Accordion, AccordionItem } from "../src/Accordion.ts"
import { Collapsible } from "../src/Collapsible.ts"
import { Dialog } from "../src/Dialog.ts"
import { Popover } from "../src/Popover.ts"
import { Tabs } from "../src/Tabs.ts"

const KeptMessage = UiSchema.TaggedEnum({
  ToggledMoreCollapsible: { open: Schema.Boolean },
  SelectedTabs: { value: Schema.String },
  ToggledFaqAccordion: { value: Schema.Array(Schema.String) },
  RequestedOpenDialog: {},
  RequestedCloseDialog: {},
  RequestedOpenPopover: {},
  RequestedClosePopover: {}
})

const tabs = [{ value: "a" }, { value: "b" }]

const Kept = Rune.component({
  name: "Kept",
  model: Schema.Struct({
    more: Schema.Boolean,
    tab: Schema.String,
    faq: Schema.Array(Schema.String),
    dialog: Schema.Boolean,
    popover: Schema.Boolean
  }),
  message: KeptMessage
}).make({
  init: () => ({ more: false, tab: "a", faq: [], dialog: false, popover: false }),
  update: {
    ToggledMoreCollapsible: ($, { open }) => $.evolve({ more: open }),
    SelectedTabs: ($, { value }) => $.evolve({ tab: value }),
    ToggledFaqAccordion: ($, { value }) => $.evolve({ faq: value }),
    RequestedOpenDialog: ($) => $.evolve({ dialog: true }),
    RequestedCloseDialog: ($) => $.evolve({ dialog: false }),
    RequestedOpenPopover: ($) => $.evolve({ popover: true }),
    RequestedClosePopover: ($) => $.evolve({ popover: false })
  },
  view: (h, model) =>
    h.col.children(
      Collapsible(h, {
        props: { open: model.more, keepMounted: true, id: "more" },
        onEmit: { Toggled: ({ open }) => KeptMessage.ToggledMoreCollapsible({ open }) },
        view: (collapsible) =>
          collapsible.root(h.col).children(
            collapsible.trigger(h.row.style({ id: "more-trigger" })),
            collapsible.panel(h.col)?.children(h.text.style({ id: "more-text" }).children("Details"))
          )
      }),
      Tabs(h, {
        props: { value: model.tab, tabs, id: "tabs" },
        onEmit: { Selected: ({ value }) => KeptMessage.SelectedTabs({ value }) },
        view: (t) =>
          t.root(h.col).children(
            t.list(h.row).children(tabs.map(({ value }) => t.tab({ element: h.row, value }))),
            t.panel({ element: h.col, value: "a" }),
            t.panel({ element: h.col, value: "b", keepMounted: true })
          )
      }),
      Accordion(h, {
        props: { value: model.faq, keepMounted: true },
        onEmit: { Toggled: ({ value }) => KeptMessage.ToggledFaqAccordion({ value }) },
        view: (accordion) =>
          accordion.root(h.col).children(
            AccordionItem(h, {
              props: { value: "ship" },
              view: (item) =>
                item.root(h.col).children(
                  item.trigger(h.row.style({ id: "ship" })),
                  item.panel(h.col)?.children(h.text.style({ id: "ship-text" }).children("Soon"))
                )
            })
          )
      }),
      Dialog(h, {
        props: { open: model.dialog, keepMounted: true, id: "confirm" },
        onEmit: { RequestedOpen: () => KeptMessage.RequestedOpenDialog(), RequestedClose: () => KeptMessage.RequestedCloseDialog() },
        view: (dialog) =>
          h.col.children(
            dialog.trigger(h.row.style({ id: "open" })),
            dialog.portal(h.view.style({ id: "portal" }))?.children(
              dialog.backdrop(h.view).children(dialog.popup(h.col).children(dialog.close(h.row.style({ id: "close" }))))
            )
          )
      }),
      Popover(h, {
        props: { open: model.popover, id: "info" },
        onEmit: { RequestedOpen: () => KeptMessage.RequestedOpenPopover(), RequestedClose: () => KeptMessage.RequestedClosePopover() },
        view: (popover) =>
          h.col.children(
            popover.trigger({ element: h.row.style({ id: "info-trigger" }) }),
            popover.portal(h.view.style({ id: "info-portal" }))?.children(popover.positioner(h.view).children(popover.popup(h.col)))
          )
      })
    )
})

describe("keepMounted", () => {
  it.effect("keeps closed panels drawn and hidden", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Kept, {})
      expect(t.prop("more-panel", "hidden")).toBe(true)
      expect(t.text("more-text")).toBe("Details")
      yield* t.press("more-trigger")
      expect(t.prop("more-panel", "hidden")).toBe(false)
      expect(t.find("tabs-panel-a")).toBeDefined()
      expect(t.prop("tabs-panel-b", "hidden")).toBe(true)
      yield* t.press("tabs-tab-b")
      expect(t.find("tabs-panel-a")).toBeUndefined()
      expect(t.prop("tabs-panel-b", "hidden")).toBe(false)
      expect(t.prop("ship-panel", "hidden")).toBe(true)
      yield* t.press("ship")
      expect(t.prop("ship-panel", "hidden")).toBe(false)
    }).pipe(Effect.scoped))

  it.effect("keeps a closed dialog's portal hidden, and drops a popover's that isn't kept", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Kept, {})
      expect(t.prop("portal", "hidden")).toBe(true)
      expect(t.find("close")).toBeDefined()
      yield* t.press("open")
      expect(t.prop("portal", "hidden")).toBe(false)
      yield* t.press("close")
      expect(t.prop("portal", "hidden")).toBe(true)
      expect(t.find("info-portal")).toBeUndefined()
      yield* t.press("info-trigger")
      expect(t.prop("info-portal", "hidden")).toBe(false)
    }).pipe(Effect.scoped))
})
