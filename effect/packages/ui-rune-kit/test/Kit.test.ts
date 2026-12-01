import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Checkbox, Collapsible, Dialog, Progress, RadioGroup, Slider, Switch, Tabs } from "../src/index.ts"

const Msg = UiSchema.TaggedEnum({
  Notify: { checked: Schema.Boolean },
  Agree: { checked: Schema.Boolean },
  Volume: { value: Schema.Number },
  Size: { value: Schema.String },
  Tab: { value: Schema.String },
  Dialog: { open: Schema.Boolean, reason: Schema.String },
  More: { open: Schema.Boolean }
})

const Settings = Rune.component({
  name: "Settings",
  model: Schema.Struct({
    notify: Schema.Boolean,
    agree: Schema.Boolean,
    volume: Schema.Number,
    size: Schema.NullOr(Schema.String),
    tab: Schema.String,
    dialog: Schema.Boolean,
    reason: Schema.String,
    more: Schema.Boolean
  }),
  message: Msg
}).make({
  init: () => ({ notify: false, agree: false, volume: 50, size: null, tab: "a", dialog: false, reason: "", more: false }),
  update: {
    Notify: ($, m) => $.evolve({ notify: () => m.checked }),
    Agree: ($, m) => $.evolve({ agree: () => m.checked }),
    Volume: ($, m) => $.evolve({ volume: () => m.value }),
    Size: ($, m) => $.evolve({ size: () => m.value }),
    Tab: ($, m) => $.evolve({ tab: () => m.value }),
    Dialog: ($, m) => $.evolve({ dialog: () => m.open, reason: () => m.reason }),
    More: ($, m) => $.evolve({ more: () => m.open })
  },
  view: (h, model) =>
    h.col.children(
      Switch(h, {
        props: { checked: model.notify },
        onToggle: ({ checked }) => Msg.Notify({ checked }),
        view: (parts) => parts.root(h.row.style({ id: "notify" })).children(parts.thumb(h.view))
      }),
      Checkbox(h, {
        props: { checked: model.agree, id: "agree" },
        onEmit: { Toggled: ({ checked }) => Msg.Agree({ checked }) },
        view: (checkbox) => checkbox.root(h.row)
      }),
      Slider(h, {
        props: { value: model.volume, step: 10, id: "volume" },
        onEmit: { ValueChanged: ({ value }) => Msg.Volume({ value }), ValueCommitted: () => undefined },
        view: (slider) =>
          slider.root(h.col).children(
            slider.track(h.row).children(slider.indicator(h.view), slider.thumb(h.view))
          )
      }),
      RadioGroup(h, {
        props: { value: model.size },
        onEmit: { ValueChanged: ({ value }) => Msg.Size({ value }) },
        view: (radio) =>
          radio.root(h.col).children(
            radio.item(h.row.style({ id: "small" }), "small").children(h.text("Small")),
            radio.item(h.row.style({ id: "large" }), "large").children(h.text("Large"))
          )
      }),
      Tabs(h, {
        props: { value: model.tab, id: "tabs" },
        onEmit: { ValueChanged: ({ value }) => Msg.Tab({ value }) },
        view: (tabs) =>
          tabs.root(h.col).children(
            tabs.list(h.row).children(tabs.tab(h.row, "a").children(h.text("A")), tabs.tab(h.row, "b").children(h.text("B"))),
            tabs.panel(h.col, tabs.value).children(h.text.style({ id: "panel-text" }).children(`panel ${tabs.value}`))
          )
      }),
      Collapsible(h, {
        props: { open: model.more, id: "more" },
        onEmit: { Toggled: ({ open }) => Msg.More({ open }) },
        view: (c) =>
          c.root(h.col).children(
            c.trigger(h.row.style({ id: "more-trigger" })).children(h.text("More")),
            c.open && c.panel(h.col).children(h.text.style({ id: "more-text" }).children("Details"))
          )
      }),
      Dialog(h, {
        props: { open: model.dialog, id: "confirm" },
        onEmit: { OpenChanged: ({ open, reason }) => Msg.Dialog({ open, reason }) },
        view: (dialog) =>
          h.col.children(
            dialog.trigger(h.row.style({ id: "open" })).children(h.text("Open")),
            dialog.open &&
              dialog.backdrop(h.view.style({ id: "backdrop" })).children(
                dialog.popup(h.col).children(
                  dialog.title(h.text).children("Confirm"),
                  dialog.close(h.row.style({ id: "close" })).children(h.text("Close"))
                )
              )
          )
      }),
      Progress(h, {
        props: { value: model.volume, id: "progress" },
        view: (progress) => progress.root(h.col.style({ id: "progress" })).children(progress.label(h.text).children("Volume"))
      }),
      h.text.style({ id: "state" }).children(
        `${model.notify} ${model.agree} ${model.volume} ${model.size} ${model.tab} ${model.dialog} ${model.reason} ${model.more}`
      )
    )
})

describe("ui-rune-kit", () => {
  it.effect("drives every first-wave component through events", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Settings, {})
      expect(t.prop("notify", "role")).toBe("switch")
      yield* t.press("notify")
      yield* t.press("agree")
      expect(t.prop("agree", "checked")).toBe(true)
      expect(t.prop("volume-thumb", "range")).toEqual([50, 0, 100])
      const thumb = t.find("volume-thumb")!
      yield* t.emitTo(thumb, "step", { delta: 1 })
      expect(t.prop("volume-thumb", "range")).toEqual([60, 0, 100])
      yield* t.emitTo(t.find("volume-track")!, "drag", { phase: "move", x: 25, y: 0, width: 100, height: 10, dx: 0, dy: 0 })
      expect(t.prop("progress", "range")).toEqual([30, 0, 100])
      yield* t.press("large")
      expect(t.prop("large", "checked")).toBe(true)
      expect(t.prop("small", "checked")).toBe(false)
      yield* t.press("tabs-tab-b")
      expect(t.text("panel-text")).toBe("panel b")
      expect(t.prop("tabs-tab-b", "selected")).toBe(true)
      expect(t.find("more-text")).toBeUndefined()
      yield* t.press("more-trigger")
      expect(t.text("more-text")).toBe("Details")
      yield* t.press("open")
      expect(t.prop("backdrop", "modal")).toBe(true)
      expect(t.prop("confirm-popup", "role")).toBe("dialog")
      yield* t.emitTo(t.find("backdrop")!, "dismiss", { reason: "escape" })
      expect(t.find("backdrop")).toBeUndefined()
      expect(t.text("state")).toBe("true true 30 large b false escape-key true")
    }).pipe(Effect.scoped))
})
