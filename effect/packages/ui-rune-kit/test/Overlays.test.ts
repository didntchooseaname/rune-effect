import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { AlertDialog } from "../src/AlertDialog.ts"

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
