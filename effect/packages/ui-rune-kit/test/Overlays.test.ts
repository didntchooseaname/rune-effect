import { describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay, RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { AlertDialog } from "../src/AlertDialog.ts"
import { DirectionProvider } from "../src/DirectionProvider.ts"
import { Drawer, DrawerSnapPoint } from "../src/Drawer.ts"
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

layer(TestHost.layer(), { buildPerTest: true })("AlertDialog in a Play", (it) => {
  it.effect("focuses its initial focus control as it opens and gives focus back to the trigger as it closes", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Confirm, {})
      yield* play.click(RuneLocator.id("open"))
      yield* play.expect(RuneLocator.id("cancel")).toBeFocused()
      yield* play.pressKey(" ")
      yield* play.expect(RuneLocator.id("reason")).toHaveText("close-press")
      yield* play.expect(RuneLocator.id("open")).toBeFocused()
    }))
})

const TipMessage = UiSchema.TaggedEnum({
  RequestedOpenTooltip: {},
  RequestedCloseTooltip: {},
  PressedBold: {}
})

const Tip = Rune.component({
  name: "Tip",
  props: Schema.Struct({
    closeDelay: Schema.optional(Schema.Number),
    keepOpenWhenFocused: Schema.optional(Schema.Boolean)
  }),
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
          props: { open: model.open, describesTrigger: true, side: "inline-start", id: "bold", ...h.props },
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

  it.effect("stays open while focus the pointer didn't bring is on the trigger, unless keepOpenWhenFocused is false", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Tip, { closeDelay: 100 })
      const trigger = t.find("bold-button")!
      yield* t.emitTo(trigger, "focus")
      yield* t.emitTo(trigger, "hover", { inside: true })
      yield* t.emitTo(trigger, "hover", { inside: false })
      yield* t.emitTo(t.find("bold-positioner")!, "hover", { inside: true })
      yield* t.emitTo(t.find("bold-positioner")!, "hover", { inside: false })
      yield* wait(100)
      expect(t.prop("bold-positioner", "hidden")).toBe(false)
      yield* t.emitTo(trigger, "blur")
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      expect(t.text("requests")).toBe("open close 0")
    }).pipe(Effect.scoped))

  it.effect("closes after closeDelay with focus on the trigger when keepOpenWhenFocused is false", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Tip, { closeDelay: 100, keepOpenWhenFocused: false })
      const trigger = t.find("bold-button")!
      yield* t.emitTo(trigger, "focus")
      yield* t.emitTo(trigger, "hover", { inside: true })
      yield* t.emitTo(trigger, "hover", { inside: false })
      yield* wait(100)
      expect(t.prop("bold-positioner", "hidden")).toBe(true)
      expect(t.text("requests")).toBe("open close 0")
    }).pipe(Effect.scoped))
})

const RowMessage = UiSchema.TaggedEnum({
  RequestedCloseTooltip: {},
  PressedRow: {}
})

const Row = Rune.component({
  name: "Row",
  props: Schema.Struct({ closeOnClick: Schema.optional(Schema.Boolean) }),
  model: Schema.Struct({ open: Schema.Boolean, rows: Schema.Number }),
  message: RowMessage
}).make({
  init: () => ({ open: true, rows: 0 }),
  update: {
    RequestedCloseTooltip: ($) => $.evolve({ open: () => false }),
    PressedRow: ($) => $.evolve({ rows: (n) => n + 1 })
  },
  view: (h, model) =>
    Tooltip(h, {
      props: { open: model.open, id: "row-tip", ...h.props },
      onEmit: { RequestedOpen: () => undefined, RequestedClose: () => RowMessage.RequestedCloseTooltip() },
      view: (tooltip) =>
        h.col.children(
          h.row.style({ id: "row" }).on("press", RowMessage.PressedRow()).children(
            tooltip.trigger(h.row.style({ id: "label" })).children(h.text("Bold"))
          ),
          tooltip.positioner(h.view.style({ id: "row-positioner" })).children(tooltip.popup(h.view).children(h.text("Bold"))),
          h.text.style({ id: "rows" }).children(`${model.open} ${model.rows}`)
        )
    })
})

layer(TestHost.layer(), { buildPerTest: true })("Tooltip in a Play", (it) => {
  it.effect("a press on the trigger closes it and stops there by default", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Row, {})
      yield* play.hover(RuneLocator.id("label"))
      yield* play.click(RuneLocator.id("label"))
      yield* play.expect(RuneLocator.id("rows")).toHaveText("false 0")
    }))

  it.effect("with closeOnClick false a press on the trigger keeps it open and reaches the row around it", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Row, { closeOnClick: false })
      yield* play.hover(RuneLocator.id("label"))
      yield* play.click(RuneLocator.id("label"))
      yield* play.expect(RuneLocator.id("rows")).toHaveText("true 1")
      yield* play.expect(RuneLocator.id("row-positioner")).toHaveProp("hidden", false)
    }))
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

const SheetMessage = UiSchema.TaggedEnum({
  SnappedSheetDrawer: { snapPoint: DrawerSnapPoint },
  RequestedCloseSheetDrawer: { reason: Schema.String }
})

const Sheet = Rune.component({
  name: "Sheet",
  model: Schema.Struct({ open: Schema.Boolean, snap: DrawerSnapPoint, log: Schema.Array(Schema.String) }),
  message: SheetMessage
}).make({
  init: () => ({ open: true, snap: 0.5, log: [] }),
  update: {
    SnappedSheetDrawer: ($, { snapPoint }) => $.evolve({ snap: snapPoint, log: (l) => [...l, `snap:${snapPoint}`] }),
    RequestedCloseSheetDrawer: ($, { reason }) => $.evolve({ open: false, log: (l) => [...l, `close:${reason}`] })
  },
  view: (h, model) =>
    Drawer(h, {
      props: { open: model.open, snapPoints: [0.5, "100px", 1], snapPoint: model.snap, id: "sheet" },
      onEmit: {
        Snapped: ({ snapPoint }) => SheetMessage.SnappedSheetDrawer({ snapPoint }),
        RequestedClose: ({ reason }) => SheetMessage.RequestedCloseSheetDrawer({ reason }),
        RequestedOpen: () => undefined
      },
      view: (drawer) =>
        h.col.children(
          drawer.portal(h.view)?.children(
            drawer.backdrop(h.view.style({ id: "sheet-backdrop" })).children(
              drawer.popup(h.col).children(
                drawer.snapTrigger(h.row.style({ id: "sheet-snap" })),
                drawer.snapStatus(h.text.style({ id: "sheet-status" })).children(String(drawer.snapPoint))
              )
            )
          ),
          h.text.style({ id: "log" }).children(model.log.join(" "))
        )
    })
})

const swipe = (phase: "down" | "move" | "up", dy: number) => ({ phase, x: 0, y: 0, width: 300, height: 400, dx: 0, dy })

describe("Drawer snap points", () => {
  it.effect("shows as much as its snap point and rests a swipe on the nearest one", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Sheet, {})
      expect(t.prop("sheet", "maxH")).toBeUndefined()
      yield* t.emitTo(t.find("sheet-backdrop")!, "layout", { x: 0, y: 0, width: 300, height: 400 })
      expect(t.prop("sheet", "maxH")).toBe(200)
      expect(t.prop("sheet", "clip")).toBe(true)
      expect(t.prop("sheet-status", "role")).toBe("status")
      const popup = t.find("sheet")!
      yield* t.emitTo(popup, "drag", swipe("down", 0))
      yield* t.emitTo(popup, "drag", swipe("move", -150))
      expect(t.prop("sheet", "maxH")).toBe(350)
      yield* t.emitTo(popup, "drag", swipe("up", -150))
      expect(t.prop("sheet", "maxH")).toBe(400)
      yield* t.emitTo(popup, "drag", swipe("up", 240))
      expect(t.prop("sheet", "maxH")).toBe(200)
      yield* t.emitTo(popup, "drag", swipe("up", 120))
      expect(t.prop("sheet", "maxH")).toBe(100)
      yield* t.emitTo(popup, "drag", swipe("up", 90))
      expect(t.find("sheet")).toBeUndefined()
      expect(t.text("log")).toBe("snap:1 snap:0.5 snap:100px close:swipe")
    }).pipe(Effect.scoped))

  it.effect("steps to the next snap point by height from its trigger, wrapping", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Sheet, {})
      yield* t.emitTo(t.find("sheet-backdrop")!, "layout", { x: 0, y: 0, width: 300, height: 400 })
      yield* t.press("sheet-snap")
      yield* t.press("sheet-snap")
      yield* t.press("sheet-snap")
      expect(t.text("log")).toBe("snap:1 snap:100px snap:0.5")
      expect(t.text("sheet-status")).toBe("0.5")
    }).pipe(Effect.scoped))
})
