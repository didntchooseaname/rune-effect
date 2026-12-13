import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneMenu, RuneNotification, RuneTray } from "@effect/ui-rune"

export const DesktopMessage = UiSchema.TaggedEnum({
  ToggledInspector: {},
  ClosedInspector: {},
  PressedMenu: {},
  PressedNotify: {},
  PickedMenuItem: { item: Schema.String },
  HeardNotificationResponse: { what: Schema.String },
  SucceededNotifyDesktop: {},
  FailedNotifyDesktop: { reason: Schema.String }
})
export type DesktopMessage = typeof DesktopMessage.Type

const menu: ReadonlyArray<RuneMenu.MenuItem<DesktopMessage>> = [
  { id: "inspector", label: "Toggle inspector", message: DesktopMessage.ToggledInspector(), shortcut: "mod+i" },
  { separator: true },
  { id: "hello", label: "Say hello", message: DesktopMessage.PickedMenuItem({ item: "hello" }) }
]

const button = (h: Rune.H<DesktopMessage>, id: string, label: string, message: DesktopMessage) =>
  h.row
    .style({ id, px: 14, py: 8, radius: 8, fill: "card", hover: "hover", press: "press", border: "card-border", role: "button", label, focusable: true })
    .on("press", message)
    .children(h.text.children(label))

export const Desktop = Rune.component({
  name: "Desktop",
  model: Schema.Struct({ inspector: Schema.Boolean, status: Schema.String, notified: Schema.Number }),
  message: DesktopMessage
}).make({
  init: () => ({ inspector: false, status: "Ready", notified: 0 }),
  update: {
    ToggledInspector: ($) => $.evolve({ inspector: (open) => !open }),
    ClosedInspector: ($) => $.evolve({ inspector: false, status: "Inspector closed" }),
    PressedMenu: ($) => $.run(RuneMenu.popup(menu, { anchor: "menu" })),
    PressedNotify: ($) =>
      $.run(
        RuneNotification.send(
          {
            id: "desktop",
            title: "Hello from Effect UI",
            body: `Notification ${$.model.notified + 1}`,
            actions: [{ id: "inspector", label: "Open inspector" }]
          },
          {
            onSuccess: () => DesktopMessage.SucceededNotifyDesktop(),
            onFailure: (error) => DesktopMessage.FailedNotifyDesktop({ reason: error._tag })
          }
        )
      ),
    PickedMenuItem: ($, { item }) => $.evolve({ status: `Picked ${item}` }),
    HeardNotificationResponse: ($, { what }) => $.evolve({ status: what }),
    SucceededNotifyDesktop: ($) => $.evolve({ notified: (n) => n + 1, status: "Notified" }),
    FailedNotifyDesktop: ($, { reason }) => $.evolve({ status: `Failed: ${reason}` })
  },
  subscriptions: () => [
    RuneTray.item({ id: "desktop", title: "Desktop", tooltip: "Effect UI desktop", menu, onActivate: DesktopMessage.ToggledInspector() }),
    RuneMenu.menuBar([{ title: "Window", items: menu }]),
    RuneNotification.onResponse((r) =>
      r.action === "inspector" ? DesktopMessage.ToggledInspector() : DesktopMessage.HeardNotificationResponse({ what: `Clicked ${r.id}` })
    )
  ],
  view: (h, model) =>
    h.col.style({ w: "full", h: "full", center: true, gap: 12, fill: "bg" }).children(
      h.text.style({ id: "status", role: "status" }).children(model.status),
      h.row.style({ gap: 8 }).children(
        button(h, "inspect", model.inspector ? "Close inspector" : "Open inspector", DesktopMessage.ToggledInspector()),
        button(h, "menu", "Menu", DesktopMessage.PressedMenu()),
        button(h, "notify", "Notify", DesktopMessage.PressedNotify())
      ),
      model.inspector &&
        h.window
          .style({ id: "inspector", window: { title: "Inspector", width: 320, height: 220 } })
          .on("window", (e) => e.type === "close" ? DesktopMessage.ClosedInspector() : undefined)
          .children(
            h.col.style({ w: "full", h: "full", pad: 16, gap: 8, fill: "bg" }).children(
              h.text.style({ id: "inspector-text" }).children(`Notifications sent: ${model.notified}`),
              button(h, "inspector-close", "Close", DesktopMessage.ClosedInspector())
            )
          )
    )
})
