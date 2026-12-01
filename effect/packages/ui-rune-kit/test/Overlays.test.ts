import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { UiSchema } from "effect/ui"
import { AlertDialog } from "../src/AlertDialog.ts"
import { DirectionProvider } from "../src/DirectionProvider.ts"
import { Popover } from "../src/Popover.ts"
import { Tooltip } from "../src/Tooltip.ts"

const wait = (ms: number) => Effect.andThen(TestClock.adjust(`${ms} millis`), RuneTest.settle)

const ConfirmMessage = UiSchema.TaggedEnum({
  RequestedOpenConfirmAlertDialog: {},
  RequestedCloseConfirmAlertDialog: { reason: Schema.String }
})

const Confirm = Rune.component({
  name: "Confirm",
  model: Schema.Struct({ open: Schema.Boolean, reason: Schema.String }),
  message: ConfirmMessage
}).make({
  init: () => ({ open: false, reason: "" }),
  update: {
    RequestedOpenConfirmAlertDialog: ($) => $.evolve({ open: true }),
    RequestedCloseConfirmAlertDialog: ($, { reason }) => $.evolve({ open: false, reason })
  },
  view: (h, model) =>
    h.col.children(
      AlertDialog(h, {
        props: { open: model.open, id: "confirm" },
        onEmit: {
          RequestedOpen: () => ConfirmMessage.RequestedOpenConfirmAlertDialog(),
          RequestedClose: ({ reason }) => ConfirmMessage.RequestedCloseConfirmAlertDialog({ reason })
        },
        view: (alertDialog) =>
          h.col.children(
            alertDialog.trigger(h.row.style({ id: "open" })),
            alertDialog.portal(h.view)?.children(
              alertDialog.backdrop(h.view).children(
                alertDialog.popup(h.col.style({ role: "dialog" })).children(
                  alertDialog.title(h.text).children("Discard?"),
                  alertDialog.initialFocus(alertDialog.close(h.row.style({ id: "cancel" })))
                )
              )
            )
          )
      }),
      h.text.style({ id: "reason" }).children(model.reason)
    )
})

describe("AlertDialog", () => {
  it.effect("is a modal alertdialog that a press outside doesn't close", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Confirm, {})
      yield* t.press("open")
      expect(t.prop("confirm-popup", "role")).toBe("alertdialog")
      expect(t.prop("confirm-popup", "modal")).toBe(true)
      expect(t.prop("confirm-popup", "labelledBy")).toBe("confirm-title")
      expect(t.prop("cancel", "autofocus")).toBe(true)
      yield* t.emitTo(t.find("confirm-popup")!, "dismiss", { reason: "outside" })
      expect(t.find("confirm-popup")).toBeDefined()
      yield* t.emitTo(t.find("confirm-popup")!, "dismiss", { reason: "escape" })
      expect(t.find("confirm-popup")).toBeUndefined()
      expect(t.text("reason")).toBe("escape-key")
      yield* t.press("open")
      yield* t.press("cancel")
      expect(t.text("reason")).toBe("close-press")
    }).pipe(Effect.scoped))
})

const TipMessage = UiSchema.TaggedEnum({
  RequestedOpenTooltip: {},
  RequestedCloseTooltip: {},
  PressedBold: {}
})

const Tip = Rune.component({
  name: "Tip",
  props: Schema.Struct({ closeDelay: Schema.optional(Schema.Number) }),
  model: Schema.Struct({ open: Schema.Boolean, requests: Schema.Array(Schema.String), bold: Schema.Number }),
  message: TipMessage
}).make({
  init: () => ({ open: false, requests: [], bold: 0 }),
  update: {
    RequestedOpenTooltip: ($) => $.evolve({ open: true, requests: (r) => [...r, "open"] }),
    RequestedCloseTooltip: ($) => $.evolve({ open: false, requests: (r) => [...r, "close"] }),
    PressedBold: ($) => $.evolve({ bold: (n) => n + 1 })
  },
  view: (h, model) =>
    DirectionProvider(h, {
      props: { direction: "rtl" },
      view: () =>
        Tooltip(h, {
          props: { open: model.open, describesTrigger: true, side: "inline-start", id: "bold", ...(h.props.closeDelay === undefined ? {} : { closeDelay: h.props.closeDelay }) },
          onEmit: { RequestedOpen: () => TipMessage.RequestedOpenTooltip(), RequestedClose: () => TipMessage.RequestedCloseTooltip() },
          view: (tooltip) =>
            h.col.children(
              tooltip.trigger(h.row.style({ id: "bold-button" }).on("press", TipMessage.PressedBold())),
              tooltip.positioner(h.view.style({ id: "bold-positioner" })).children(
                tooltip.popup(h.view).children(tooltip.arrow(h.view), h.text("Bold"))
              ),
              h.text.style({ id: "requests" }).children(`${model.requests.join(" ")} ${model.bold}`)
            )
        })
    })
})

describe("Tooltip", () => {
  it.effect("asks to open after the hover delay and to close when the pointer leaves", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Tip, {})
      const trigger = t.find("bold-button")!
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      expect(t.prop("bold-button", "describedBy")).toBe("bold-popup")
      expect(t.prop("bold-popup", "role")).toBe("tooltip")
      expect(t.prop("bold-positioner", "side")).toBe("right")
      yield* t.emitTo(trigger, "hover", { inside: true })
      yield* wait(500)
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      yield* wait(100)
      expect(t.prop("bold-positioner", "hidden")).toBe(false)
      expect(t.prop("bold-positioner", "anchor")).toBe("bold-button")
      yield* t.emitTo(trigger, "hover", { inside: false })
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      expect(t.text("requests")).toBe("open close 0")
    }).pipe(Effect.scoped))

  it.effect("waits closeDelay, which the popup holds open, and closes on a press", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Tip, { closeDelay: 200 })
      const trigger = t.find("bold-button")!
      yield* t.emitTo(trigger, "hover", { inside: true })
      yield* wait(600)
      yield* t.emitTo(trigger, "hover", { inside: false })
      yield* t.emitTo(t.find("bold-positioner")!, "hover", { inside: true })
      yield* wait(300)
      expect(t.prop("bold-positioner", "hidden")).toBe(false)
      yield* t.emitTo(t.find("bold-positioner")!, "hover", { inside: false })
      yield* wait(200)
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      yield* t.emitTo(trigger, "hover", { inside: true })
      yield* wait(600)
      yield* t.press("bold-button")
      expect(t.text("requests")).toBe("open close open close 1")
    }).pipe(Effect.scoped))

  it.effect("opens on focus the pointer didn't bring, and closes on Escape", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Tip, {})
      const trigger = t.find("bold-button")!
      yield* t.emitTo(trigger, "focus")
      expect(t.prop("bold-positioner", "hidden")).toBe(false)
      yield* t.emitTo(trigger, "keydown", { key: "Escape", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      yield* t.emitTo(trigger, "hover", { inside: true })
      yield* t.emitTo(trigger, "blur")
      yield* t.emitTo(trigger, "focus")
      expect(t.text("requests")).toBe("open close 0")
    }).pipe(Effect.scoped))
})

const HoverMessage = UiSchema.TaggedEnum({
  RequestedOpenPopover: { triggerId: Schema.NullOr(Schema.String), reason: Schema.String },
  RequestedClosePopover: { reason: Schema.String }
})

const Hover = Rune.component({
  name: "Hover",
  model: Schema.Struct({ open: Schema.Boolean, trigger: Schema.NullOr(Schema.String), log: Schema.Array(Schema.String) }),
  message: HoverMessage
}).make({
  init: () => ({ open: false, trigger: null, log: [] }),
  update: {
    RequestedOpenPopover: ($, { reason, triggerId }) =>
      $.evolve({ open: true, trigger: triggerId, log: (l) => [...l, `open:${triggerId}:${reason}`] }),
    RequestedClosePopover: ($, { reason }) => $.evolve({ open: false, log: (l) => [...l, `close:${reason}`] })
  },
  view: (h, model) =>
    Popover(h, {
      props: { open: model.open, triggerId: model.trigger, modal: true, id: "card" },
      onEmit: {
        RequestedOpen: ({ reason, triggerId }) => HoverMessage.RequestedOpenPopover({ triggerId, reason }),
        RequestedClose: ({ reason }) => HoverMessage.RequestedClosePopover({ reason })
      },
      view: (popover) =>
        h.col.children(
          popover.trigger({ element: h.row.style({ id: "a" }), openOnHover: true }),
          popover.trigger({ element: h.row.style({ id: "b" }), openOnHover: true, closeDelay: 100 }),
          popover.trigger({ element: h.row.style({ id: "c" }) }),
          popover.portal(h.view)?.children(popover.positioner(h.view.style({ id: "positioner" })).children(popover.popup(h.col))),
          h.text.style({ id: "log" }).children(`${popover.openReason} ${model.log.join(" ")}`)
        )
    })
})

describe("Popover hover", () => {
  it.effect("opens after the delay, never modal, and closes when the pointer leaves", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Hover, {})
      yield* t.emitTo(t.find("a")!, "hover", { inside: true })
      yield* wait(200)
      expect(t.find("positioner")).toBeUndefined()
      yield* wait(100)
      expect(t.prop("positioner", "modal")).toBe(false)
      expect(t.prop("positioner", "anchor")).toBe("a")
      yield* t.emitTo(t.find("a")!, "hover", { inside: false })
      expect(t.find("positioner")).toBeUndefined()
      yield* t.emitTo(t.find("c")!, "hover", { inside: true })
      yield* wait(400)
      expect(t.find("positioner")).toBeUndefined()
      expect(t.text("log")).toBe("null open:a:trigger-hover close:trigger-hover")
    }).pipe(Effect.scoped))

  it.effect("moves to another hovered trigger and holds open while the pointer is on the popup", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Hover, {})
      yield* t.emitTo(t.find("b")!, "hover", { inside: true })
      yield* wait(300)
      yield* t.emitTo(t.find("b")!, "hover", { inside: false })
      yield* t.emitTo(t.find("a")!, "hover", { inside: true })
      expect(t.prop("positioner", "anchor")).toBe("a")
      yield* t.emitTo(t.find("a")!, "hover", { inside: false })
      expect(t.find("positioner")).toBeUndefined()
      yield* t.emitTo(t.find("b")!, "hover", { inside: true })
      yield* wait(300)
      yield* t.emitTo(t.find("b")!, "hover", { inside: false })
      yield* t.emitTo(t.find("positioner")!, "hover", { inside: true })
      yield* wait(200)
      expect(t.find("positioner")).toBeDefined()
      yield* t.emitTo(t.find("positioner")!, "hover", { inside: false })
      yield* wait(100)
      expect(t.find("positioner")).toBeUndefined()
      expect(t.text("log")).toBe(
        "null open:b:trigger-hover open:a:trigger-hover close:trigger-hover open:b:trigger-hover close:trigger-hover"
      )
    }).pipe(Effect.scoped))

  it.effect("keeps a popover a press reaches during the grace period open, as a press would", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Hover, {})
      yield* t.emitTo(t.find("a")!, "hover", { inside: true })
      yield* wait(300)
      yield* t.press("a")
      expect(t.text("log")).toBe("trigger-press open:a:trigger-hover")
      expect(t.prop("positioner", "modal")).toBe(true)
      yield* t.emitTo(t.find("a")!, "hover", { inside: false })
      expect(t.find("positioner")).toBeDefined()
      yield* t.press("a")
      expect(t.find("positioner")).toBeUndefined()
      yield* t.emitTo(t.find("a")!, "hover", { inside: true })
      yield* wait(300)
      yield* wait(500)
      yield* t.press("a")
      expect(t.find("positioner")).toBeUndefined()
    }).pipe(Effect.scoped))
})
