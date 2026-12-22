import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Button, Checkbox, Collapsible, Dialog, Progress, RadioGroup, Slider, Switch, Tabs } from "../src/index.ts"

const SettingsMessage = UiSchema.TaggedEnum({
  ToggledNotifySwitch: { checked: Schema.Boolean },
  ToggledAgreeCheckbox: { checked: Schema.Boolean },
  MovedVolumeSlider: { value: Schema.Number },
  CommittedVolumeSlider: { value: Schema.Number },
  PickedSizeRadioGroup: { value: Schema.String },
  SelectedTabs: { value: Schema.String, direction: Schema.String },
  RequestedOpenDialog: { triggerId: Schema.NullOr(Schema.String) },
  RequestedCloseDialog: { reason: Schema.String },
  ToggledMoreCollapsible: { open: Schema.Boolean }
})

const sizes = [{ value: "small" }, { value: "large" }, { value: "huge", disabled: true }]
const tabs = [{ value: "a" }, { value: "b" }, { value: "c", disabled: true }]

const Settings = Rune.component({
  name: "Settings",
  model: Schema.Struct({
    notify: Schema.Boolean,
    agree: Schema.Boolean,
    volume: Schema.Number,
    size: Schema.NullOr(Schema.String),
    tab: Schema.String,
    direction: Schema.String,
    dialog: Schema.Boolean,
    reason: Schema.String,
    committed: Schema.Number,
    more: Schema.Boolean
  }),
  message: SettingsMessage
}).make({
  init: () => ({
    notify: false,
    agree: false,
    volume: 50,
    size: null,
    tab: "a",
    direction: "",
    dialog: false,
    reason: "",
    committed: 0,
    more: false
  }),
  update: {
    ToggledNotifySwitch: ($, { checked }) => $.evolve({ notify: checked }),
    ToggledAgreeCheckbox: ($, { checked }) => $.evolve({ agree: checked }),
    MovedVolumeSlider: ($, { value }) => $.evolve({ volume: value }),
    CommittedVolumeSlider: ($) => $.evolve({ committed: (n) => n + 1 }),
    PickedSizeRadioGroup: ($, { value }) => $.evolve({ size: value }),
    SelectedTabs: ($, { direction, value }) => $.evolve({ tab: value, direction }),
    RequestedOpenDialog: ($) => $.evolve({ dialog: true }),
    RequestedCloseDialog: ($, { reason }) => $.evolve({ dialog: false, reason }),
    ToggledMoreCollapsible: ($, { open }) => $.evolve({ more: open })
  },
  view: (h, model) =>
    h.col.children(
      Switch(h, {
        props: { checked: model.notify },
        onToggle: ({ checked }) => SettingsMessage.ToggledNotifySwitch({ checked }),
        view: (parts) => parts.root(h.row.style({ id: "notify" })).children(parts.thumb(h.view))
      }),
      Checkbox(h, {
        props: { checked: model.agree, id: "agree" },
        onEmit: { Toggled: ({ checked }) => SettingsMessage.ToggledAgreeCheckbox({ checked }) },
        view: (checkbox) => checkbox.root(h.row)
      }),
      Slider(h, {
        props: { value: model.volume, step: 10, id: "volume" },
        onEmit: {
          Moved: ({ value }) => SettingsMessage.MovedVolumeSlider({ value: value as number }),
          Committed: ({ value }) => SettingsMessage.CommittedVolumeSlider({ value: value as number })
        },
        view: (slider) =>
          slider.root(h.col).children(
            slider.control(h.row).children(slider.track(h.row).children(slider.indicator(h.view), slider.thumb(h.view)))
          )
      }),
      RadioGroup(h, {
        props: { value: model.size, items: sizes },
        onEmit: { Picked: ({ value }) => SettingsMessage.PickedSizeRadioGroup({ value }) },
        view: (radioGroup) =>
          radioGroup.root(h.col).children(
            sizes.map(({ value }) =>
              radioGroup.radio({ element: h.row.style({ id: value }), value }).children(
                radioGroup.indicator({ element: h.view.style({ id: `${value}-dot` }), value }),
                h.text(value)
              )
            )
          )
      }),
      Tabs(h, {
        props: { value: model.tab, tabs, id: "tabs" },
        onEmit: { Selected: ({ activationDirection, value }) => SettingsMessage.SelectedTabs({ value, direction: activationDirection }) },
        view: (settingsTabs) =>
          settingsTabs.root(h.col).children(
            settingsTabs.list(h.row.style({ id: "tabs-list" })).children(
              tabs.map(({ value }) => settingsTabs.tab({ element: h.row, value }).children(
                settingsTabs.value === value && settingsTabs.indicator(h.view.style({ id: `mark-${value}`, fill: "accent" })),
                h.text(value)
              ))
            ),
            tabs.map(({ value }) =>
              settingsTabs.panel({ element: h.col, value })?.children(h.text.style({ id: "panel-text" }).children(`panel ${value}`))
            )
          )
      }),
      Collapsible(h, {
        props: { open: model.more, id: "more" },
        onEmit: { Toggled: ({ open }) => SettingsMessage.ToggledMoreCollapsible({ open }) },
        view: (c) =>
          c.root(h.col).children(
            c.trigger(h.row.style({ id: "more-trigger" })).children(h.text("More")),
            c.panel(h.col)?.children(h.text.style({ id: "more-text" }).children("Details"))
          )
      }),
      Dialog(h, {
        props: { open: model.dialog, id: "confirm" },
        onEmit: {
          RequestedOpen: ({ triggerId }) => SettingsMessage.RequestedOpenDialog({ triggerId }),
          RequestedClose: ({ reason }) => SettingsMessage.RequestedCloseDialog({ reason })
        },
        view: (dialog) =>
          h.col.children(
            dialog.trigger(h.row.style({ id: "open" })).children(h.text("Open")),
            dialog.open &&
              dialog.backdrop(h.view.style({ id: "backdrop" })).children(
                dialog.viewport(h.col).children(
                  dialog.popup(h.col).children(
                    dialog.title(h.text).children("Confirm"),
                    dialog.close(h.row.style({ id: "close" })).children(h.text("Close"))
                  )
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
      ),
      h.text.style({ id: "reports" }).children(`${model.direction || "-"} ${model.committed}`)
    )
})

const key = (k: string) => ({ key: k, shift: false, ctrl: false, alt: false, meta: false, mod: false })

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
      const control = t.find("volume-control")!
      yield* t.emitTo(control, "drag", { phase: "move", x: 25, y: 0, width: 100, height: 10, dx: 0, dy: 0 })
      expect(t.prop("progress", "range")).toEqual([30, 0, 100])
      yield* t.emitTo(control, "drag", { phase: "up", x: 25, y: 0, width: 100, height: 10, dx: 0, dy: 0 })
      expect(t.find("small-dot")).toBeUndefined()
      yield* t.press("large")
      expect(t.prop("large", "checked")).toBe(true)
      expect(t.prop("small", "checked")).toBe(false)
      expect(t.find("large-dot")).toBeDefined()
      expect(t.prop("huge", "disabled")).toBe(true)
      yield* t.press("tabs-tab-b")
      expect(t.text("panel-text")).toBe("panel b")
      expect(t.prop("tabs-tab-b", "selected")).toBe(true)
      expect(t.find("tabs-panel-a")).toBeUndefined()
      expect(t.find("more-text")).toBeUndefined()
      yield* t.press("more-trigger")
      expect(t.text("more-text")).toBe("Details")
      yield* t.press("open")
      expect(t.prop("backdrop", "layer")).toBe(true)
      expect(t.prop("confirm-popup", "modal")).toBe(true)
      expect(t.prop("confirm-popup", "role")).toBe("dialog")
      yield* t.emitTo(t.find("confirm-popup")!, "dismiss", { reason: "escape" })
      expect(t.find("backdrop")).toBeUndefined()
      expect(t.text("state")).toBe("true true 30 large b false escape-key true")
    }).pipe(Effect.scoped))

  it.effect("reports where the active tab moved and ignores a disabled tab", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Settings, {})
      yield* t.press("tabs-tab-b")
      expect(t.text("reports")).toBe("right 0")
      yield* t.press("tabs-tab-c")
      expect(t.prop("tabs-tab-c", "disabled")).toBe(true)
      expect(t.text("panel-text")).toBe("panel b")
      // Focus alone activates nothing: Rune must not press the tab either.
      expect(t.prop("tabs-list", "focusFollows")).toBe(false)
      yield* t.emitTo(t.find("tabs-tab-a")!, "focus")
      expect(t.text("panel-text")).toBe("panel b")
      yield* t.press("tabs-tab-a")
      expect(t.text("reports")).toBe("left 0")
    }).pipe(Effect.scoped))

  it.effect("moves the mark of the active tab under one name, so that it slides", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Settings, {})
      const name = t.prop("mark-a", "matched")
      expect(name).toBe("tabs-indicator")
      yield* t.press("tabs-tab-b")
      expect(t.find("mark-a")).toBeUndefined()
      expect([t.prop("mark-b", "matched"), t.prop("mark-b", "matchedInPlace")]).toEqual([name, true])
    }).pipe(Effect.scoped))

  it.effect("picks the next enabled radio with the arrow keys, wrapping at the ends", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Settings, {})
      yield* t.press("small")
      yield* t.emitTo(t.find("small")!, "keydown", key("ArrowDown"))
      expect(t.prop("large", "checked")).toBe(true)
      yield* t.emitTo(t.find("large")!, "keydown", key("ArrowRight"))
      expect(t.prop("small", "checked")).toBe(true)
      yield* t.emitTo(t.find("small")!, "keydown", key("ArrowUp"))
      expect(t.prop("large", "checked")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("commits a slider value after a key and when a drag ends", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Settings, {})
      yield* t.emitTo(t.find("volume-thumb")!, "step", { delta: -1 })
      expect(t.text("reports")).toBe("- 1")
      const drag = { x: 70, y: 0, width: 100, height: 10, dx: 0, dy: 0 }
      yield* t.emitTo(t.find("volume-control")!, "drag", { ...drag, phase: "move" })
      expect(t.text("reports")).toBe("- 1")
      yield* t.emitTo(t.find("volume-control")!, "drag", { ...drag, phase: "up" })
      expect(t.text("reports")).toBe("- 2")
      expect(t.prop("volume-thumb", "range")).toEqual([70, 0, 100])
    }).pipe(Effect.scoped))

  it.effect("asks to close the dialog on a press outside its popup", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Settings, {})
      yield* t.press("open")
      yield* t.emitTo(t.find("confirm-popup")!, "dismiss", { reason: "outside" })
      expect(t.find("confirm-popup")).toBeUndefined()
      expect(t.text("state")).toContain("false outside-press")
    }).pipe(Effect.scoped))

  it.effect("lets a button take Return and stay focusable while disabled", () =>
    Effect.gen(function*() {
      const Pressed = UiSchema.TaggedEnum({ Pressed: {} })
      const Buttons = Rune.component({ name: "Buttons", model: Schema.Number, message: Pressed }).make({
        init: () => 0,
        update: { Pressed: ($) => $.model + 1 },
        view: (h) =>
          h.col.children(
            Button(h, { element: h.row.style({ id: "send" }), props: { pressOnReturn: true }, onPress: Pressed.Pressed() }),
            Button(h, { element: h.row.style({ id: "plain" }) }),
            Button(h, { element: h.row.style({ id: "off" }), props: { disabled: true, focusableWhenDisabled: true, pressOnReturn: true } })
          )
      })
      const t = yield* RuneTest.mount(Buttons, {})
      expect(t.prop("send", "pressOnReturn")).toBe(true)
      expect(t.prop("plain", "pressOnReturn")).toBeUndefined()
      expect(t.prop("off", "pressOnReturn")).toBeUndefined()
      expect(t.prop("off", "focusable")).toBe(true)
      expect(t.prop("off", "disabled")).toBe(true)
    }).pipe(Effect.scoped))
})
