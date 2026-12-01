import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { ScrollArea } from "@effect/ui-rune-kit/ScrollArea"
import { ToastProvider } from "@effect/ui-rune-kit/Toast"
import { Lists } from "./Lists.ts"
import { Media } from "./Media.ts"
import { button, card } from "./ui.ts"

const NotifierMessage = UiSchema.TaggedEnum({ PressedSaveDraft: {}, PressedSync: {} })

const Notifier = Rune.component({ name: "Notifier", model: Schema.Number, message: NotifierMessage }).make({
  init: () => 0,
  update: {
    PressedSaveDraft: ($) =>
      $.set($.model + 1).send(ToastProvider, {
        _tag: "RequestedAdd",
        toast: { id: `saved-${$.model}`, title: "Saved", description: `Draft ${$.model + 1} is on this device.`, timeout: 2000 }
      }),
    PressedSync: ($) =>
      $.send(ToastProvider, {
        _tag: "RequestedAdd",
        toast: { id: "failed", title: "Couldn't sync", description: "Try again when you're online.", type: "error", priority: "high", timeout: 0 }
      })
  },
  view: (h) =>
    card(h, "TOASTS").children(
      h.row.style({ gap: 8 }).children(
        button(h, "toast-save").on("press", NotifierMessage.PressedSaveDraft()).children(h.text("Save draft")),
        button(h, "toast-fail").on("press", NotifierMessage.PressedSync()).children(h.text("Sync"))
      ),
      h.text.style({ color: "text-secondary", size: 11 }).children("Hover a toast to keep it; Escape or a swipe right closes it.")
    )
})

const rows = Array.from({ length: 30 }, (_, i) => `Message ${i + 1}`)

const Inbox = (h: Rune.H<never>) =>
  ScrollArea(h, {
    props: {},
    view: (area) =>
      card(h, "SCROLL AREA").children(
        area.root(h.row.style({ id: "inbox", h: 150, gap: 4 })).children(
          area.viewport(h.scroll.style({ id: "inbox-viewport", grow: 1, h: "full" })).children(
            area.content(h.col).children(...rows.map((r, i) => h.text.style({ id: `inbox-${i}`, py: 4 }).children(r)))
          ),
          area.scrollbar({
            element: h.col.style({ id: "inbox-track", w: 6, h: "full", radius: 3, fill: area.hovering ? "control-track" : "transparent" }),
            thumb: h.view.style({ id: "inbox-thumb", w: 6, radius: 3, fill: area.scrolling ? "text-secondary" : "separator" })
          })
        ),
        h.text.style({ id: "inbox-edges", color: "text-secondary", size: 11 }).children(
          area.overflowYStart && area.overflowYEnd ? "More above and below" : area.overflowYStart ? "More above" : "More below"
        )
      )
  })

export const Data = Rune.component({ name: "Data", model: Schema.Struct({}), message: Schema.Never }).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    ToastProvider(h, {
      props: { limit: 3, swipeDirections: ["right"] },
      view: (provider) =>
        h.col.style({ gap: 14 }).children(
          Notifier(h, {}),
          Inbox(h),
          Media(h, {}),
          Lists(h, {}),
          provider.viewport(h.col.style({ id: "toasts", w: "full", h: "full", pad: 16, gap: 8, justify: "end", align: "end" })).children(
            ...provider.toasts.filter((toast) => !toast.limited).map((toast) =>
              provider.root({
                element: h.col.style({
                  id: `toast-${toast.id}`,
                  w: 260,
                  pad: 12,
                  gap: 4,
                  radius: 10,
                  fill: "card",
                  border: toast.type === "error" ? "#e5484d" : "card-border"
                }),
                toast
              }).children(
                h.row.style({ gap: 8, align: "center" }).children(
                  provider.title({ element: h.text.style({ grow: 1, weight: "semibold" }), toast }).children(toast.title ?? ""),
                  provider.close({ element: h.row.style({ id: `toast-${toast.id}-close`, px: 6, radius: 4, hover: "hover", label: "Dismiss" }), toast })
                    .children(h.text.style({ color: "text-secondary" }).children("x"))
                ),
                toast.description !== undefined &&
                  provider.description({ element: h.text.style({ color: "text-secondary" }), toast }).children(toast.description)
              )
            )
          )
        )
    })
})
