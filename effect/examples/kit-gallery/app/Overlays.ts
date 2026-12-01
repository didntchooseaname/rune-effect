import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { AlertDialog, Drawer, DrawerSnapPoint, Popover } from "@effect/ui-rune-kit"
import { button, card } from "./ui.ts"

const OverlaysMessage = UiSchema.TaggedEnum({
  RequestedOpenDiscardAlertDialog: {},
  RequestedCloseDiscardAlertDialog: { reason: Schema.String },
  PressedDiscard: {},
  RequestedOpenShortcutsPopover: {},
  RequestedCloseShortcutsPopover: {},
  RequestedOpenSheetDrawer: {},
  RequestedCloseSheetDrawer: {},
  SnappedSheetDrawer: { snapPoint: DrawerSnapPoint }
})

export const Overlays = Rune.component({
  name: "Overlays",
  model: Schema.Struct({
    confirming: Schema.Boolean,
    draft: Schema.String,
    shortcuts: Schema.Boolean,
    sheet: Schema.Boolean,
    snap: DrawerSnapPoint
  }),
  message: OverlaysMessage
}).make({
  init: () => ({ confirming: false, draft: "Draft kept", shortcuts: false, sheet: false, snap: 0.4 }),
  update: {
    RequestedOpenDiscardAlertDialog: ($) => $.evolve({ confirming: true }),
    RequestedCloseDiscardAlertDialog: ($, { reason }) => $.evolve({ confirming: false, draft: `Draft kept (${reason})` }),
    PressedDiscard: ($) => $.evolve({ confirming: false, draft: "Draft discarded" }),
    RequestedOpenShortcutsPopover: ($) => $.evolve({ shortcuts: true }),
    RequestedCloseShortcutsPopover: ($) => $.evolve({ shortcuts: false }),
    RequestedOpenSheetDrawer: ($) => $.evolve({ sheet: true, snap: 0.4 }),
    RequestedCloseSheetDrawer: ($) => $.evolve({ sheet: false }),
    SnappedSheetDrawer: ($, { snapPoint }) => $.evolve({ snap: snapPoint })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "POPOVER ON HOVER").children(
        Popover(h, {
          props: { open: model.shortcuts, side: "bottom", align: "start", id: "shortcuts-popup" },
          onEmit: {
            RequestedOpen: () => OverlaysMessage.RequestedOpenShortcutsPopover(),
            RequestedClose: () => OverlaysMessage.RequestedCloseShortcutsPopover()
          },
          view: (popover) =>
            h.row.children(
              popover.trigger({ element: button(h, "shortcuts-trigger"), openOnHover: true, closeDelay: 150 }).children(h.text("Shortcuts")),
              popover.portal(h.view)?.children(
                popover.positioner(h.view).children(
                  popover.popup(h.col.style({ pad: 12, gap: 4, radius: 8, fill: "card", border: "card-border", w: 200 })).children(
                    popover.title(h.text.style({ weight: "semibold" })).children("Shortcuts"),
                    popover.description(h.text.style({ color: "text-secondary" })).children("Ctrl+K opens the palette.")
                  )
                )
              )
            )
        })
      ),
      card(h, "DRAWER WITH SNAP POINTS").children(
        Drawer(h, {
          props: { open: model.sheet, snapPoints: [0.4, 0.9], snapPoint: model.snap, id: "sheet-popup" },
          onEmit: {
            RequestedOpen: () => OverlaysMessage.RequestedOpenSheetDrawer(),
            RequestedClose: () => OverlaysMessage.RequestedCloseSheetDrawer(),
            Snapped: ({ snapPoint }) => OverlaysMessage.SnappedSheetDrawer({ snapPoint })
          },
          view: (drawer) =>
            h.row.children(
              drawer.trigger(button(h, "sheet-trigger")).children(h.text("Open sheet")),
              drawer.portal(h.view)?.children(
                drawer.backdrop(h.view.style({ fill: "#00000044" })).children(
                  drawer.popup(h.col.style({ pad: 18, gap: 10, fill: "card", radius: 14, h: 480 })).children(
                    h.view.style({ w: 36, h: 4, radius: 2, fill: "separator", mx: 2 }),
                    drawer.title(h.text.style({ size: 15, weight: "semibold" })).children("Route details"),
                    h.row.style({ gap: 8, align: "center" }).children(
                      drawer.snapTrigger(button(h, "sheet-snap")).children(h.text(drawer.expanded ? "Less" : "More")),
                      drawer.snapStatus(h.text.style({ id: "sheet-status", color: "text-secondary" })).children(
                        drawer.snapPoint === 0.9 ? "Expanded" : "Peeking"
                      )
                    ),
                    drawer.description(h.text.style({ color: "text-secondary" })).children("Drag the sheet up to see every stop.")
                  )
                )
              )
            )
        })
      ),
      card(h, "ALERT DIALOG").children(
        AlertDialog(h, {
          props: { open: model.confirming, id: "discard" },
          onEmit: {
            RequestedOpen: () => OverlaysMessage.RequestedOpenDiscardAlertDialog(),
            RequestedClose: ({ reason }) => OverlaysMessage.RequestedCloseDiscardAlertDialog({ reason })
          },
          view: (alertDialog) =>
            h.row.style({ gap: 10, align: "center" }).children(
              alertDialog.trigger(button(h, "discard-trigger")).children(h.text("Discard draft")),
              h.text.style({ id: "draft-state", color: "text-secondary" }).children(model.draft),
              alertDialog.portal(h.view)?.children(
                alertDialog.backdrop(h.view.style({ fill: "#00000066" })).children(
                  alertDialog.viewport(h.col).children(
                    alertDialog.popup(h.col.style({ pad: 18, gap: 10, radius: 12, fill: "card", border: "card-border", w: 280 })).children(
                      alertDialog.title(h.text.style({ size: 15, weight: "semibold" })).children("Discard draft?"),
                      alertDialog.description(h.text.style({ color: "text-secondary" })).children("You can't undo this."),
                      h.row.style({ gap: 8, justify: "end" }).children(
                        alertDialog.initialFocus(alertDialog.close(button(h, "discard-cancel"))).children(h.text("Cancel")),
                        button(h, "discard-confirm").style({ role: "button", focusable: true })
                          .on("press", OverlaysMessage.PressedDiscard())
                          .children(h.text.style({ color: "#e5484d" }).children("Discard"))
                      )
                    )
                  )
                )
              )
            )
        })
      )
    )
})
