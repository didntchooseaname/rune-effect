import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Button, Checkbox, Collapsible, Dialog, Meter, Popover, Progress, RadioGroup, Separator, Slider, Switch, Tabs, Tooltip } from "@effect/ui-rune-kit"
import { Data } from "./Data.ts"
import { Forms } from "./Forms.ts"
import { Groups } from "./Groups.ts"
import { Menus } from "./Menus.ts"
import { Pickers } from "./Pickers.ts"
import { card } from "./ui.ts"

const Msg = UiSchema.TaggedEnum({
  Notify: { checked: Schema.Boolean },
  Agree: { checked: Schema.Boolean },
  Volume: { value: Schema.Number },
  Size: { value: Schema.String },
  Tab: { value: Schema.String },
  Dialog: { open: Schema.Boolean },
  Popover: { open: Schema.Boolean },
  More: { open: Schema.Boolean },
  Saved: {}
})
type Msg = typeof Msg.Type

const pages = ["general", "audio", "about", "groups", "forms", "pickers", "menus", "data"]

const label = (h: Rune.H<Msg>, s: string) => h.text.style({ grow: 1 }).children(s)

export const Gallery = Rune.component({
  name: "Gallery",
  model: Schema.Struct({
    notify: Schema.Boolean,
    agree: Schema.Boolean,
    volume: Schema.Number,
    size: Schema.NullOr(Schema.String),
    tab: Schema.String,
    dialog: Schema.Boolean,
    popover: Schema.Boolean,
    more: Schema.Boolean,
    saved: Schema.Number
  }),
  message: Msg
}).make({
  init: () => ({ notify: true, agree: false, volume: 40, size: "medium", tab: "general", dialog: false, popover: false, more: false, saved: 0 }),
  update: {
    Notify: ($, m) => $.evolve({ notify: () => m.checked }),
    Agree: ($, m) => $.evolve({ agree: () => m.checked }),
    Volume: ($, m) => $.evolve({ volume: () => m.value }),
    Size: ($, m) => $.evolve({ size: () => m.value }),
    Tab: ($, m) => $.evolve({ tab: () => m.value }),
    Dialog: ($, m) => $.evolve({ dialog: () => m.open }),
    Popover: ($, m) => $.evolve({ popover: () => m.open }),
    More: ($, m) => $.evolve({ more: () => m.open }),
    Saved: ($) => $.evolve({ saved: (n) => n + 1, dialog: () => false })
  },
  view: (h, model) =>
    h.scroll.style({ w: "full", h: "full", fill: "bg" }).children(
      h.col.style({ pad: 20, gap: 14, maxW: 560, w: "full" }).children(
        Tabs(h, {
          props: { value: model.tab, id: "tabs" },
          onEmit: { ValueChanged: ({ value }) => Msg.Tab({ value }) },
          view: (tabs) =>
            tabs.root(h.col.style({ gap: 14 })).children(
              tabs.list(h.row.style({ gap: 4, pad: 3, radius: 8, fill: "card", border: "card-border", wrap: true })).children(
                ...pages.map((v) =>
                  tabs.tab(h.row.style({ px: 12, py: 6, radius: 6, hover: "hover", ...(tabs.value === v ? { fill: "press" } : {}) }), v)
                    .children(h.text.style({ weight: "medium" }).children(v[0]!.toUpperCase() + v.slice(1)))
                )
              ),
              tabs.panel(h.col.style({ gap: 14 }), tabs.value).children(
                tabs.value === "general" &&
                  card(h, "PREFERENCES").children(
                    Switch(h, {
                      props: { checked: model.notify },
                      onToggle: ({ checked }) => Msg.Notify({ checked }),
                      view: (s) =>
                        h.row.style({ align: "center", gap: 10 }).children(
                          label(h, "Notifications"),
                          s.root(h.row.style({ id: "notify", label: "Notifications", w: 38, h: 22, radius: 11, pad: 2, fill: s.checked ? "accent" : "control-off", justify: s.checked ? "end" : "start" }))
                            .children(s.thumb(h.view.style({ w: 18, h: 18, radius: 9, fill: "white" })))
                        )
                    }),
                    Separator(h),
                    Checkbox(h, {
                      props: { checked: model.agree, id: "agree" },
                      onEmit: { Toggled: ({ checked }) => Msg.Agree({ checked }) },
                      view: (c) =>
                        h.row.style({ align: "center", gap: 10 }).children(
                          c.root(h.row.style({ label: "Share usage data", w: 18, h: 18, radius: 4, border: "separator", borderWidth: 1.5, center: true, fill: c.checked ? "accent" : "transparent" }))
                            .children(c.checked && c.indicator(h.view.style({ w: 8, h: 8, radius: 2, fill: "white" }))),
                          label(h, "Share usage data")
                        )
                    }),
                    Separator(h),
                    RadioGroup(h, {
                      props: { value: model.size, orientation: "horizontal" },
                      onEmit: { ValueChanged: ({ value }) => Msg.Size({ value }) },
                      view: (r) =>
                        r.root(h.row.style({ gap: 14 })).children(
                          ...["small", "medium", "large"].map((v) =>
                            r.item(h.row.style({ id: `size-${v}`, label: v, align: "center", gap: 6 }), v).children(
                              h.view.style({ w: 16, h: 16, radius: 8, border: r.value === v ? "accent" : "separator", borderWidth: 1.5, center: true }).children(
                                r.indicator(h.view.style({ w: 8, h: 8, radius: 4, fill: "accent" }), v)
                              ),
                              h.text(v)
                            )
                          )
                        )
                    })
                  ),
                tabs.value === "audio" &&
                  card(h, "AUDIO").children(
                    Slider(h, {
                      props: { value: model.volume, step: 5, id: "volume", label: "Volume" },
                      onEmit: { ValueChanged: ({ value }) => Msg.Volume({ value }), ValueCommitted: () => undefined },
                      view: (s) =>
                        s.root(h.col.style({ gap: 6 })).children(
                          h.text.style({ id: "volume-text" }).children(`Volume ${s.value}`),
                          s.track(h.row.style({ h: 20, align: "center", w: "full" })).children(
                            s.indicator(h.view.style({ h: 4, radius: 2, fill: "accent" })),
                            s.thumb(h.view.style({ w: 16, h: 16, radius: 8, fill: "white", border: "separator", ml: -8 }))
                          )
                        )
                    }),
                    Meter(h, {
                      props: { value: model.volume, id: "level" },
                      view: (m) =>
                        m.root(h.col.style({ gap: 4 })).children(
                          m.label(h.text.style({ size: 11, color: "text-secondary" })).children(`Output ${m.valueText}`),
                          m.track(h.row.style({ h: 6, radius: 3, fill: "control-track", w: "full" })).children(m.indicator(h.view.style({ radius: 3, fill: "indicator" })))
                        )
                    }),
                    Progress(h, {
                      props: { value: null, id: "sync" },
                      view: (p) => p.root(h.row.style({ gap: 8, align: "center" })).children(p.label(h.text.style({ size: 11, color: "text-secondary" })).children("Syncing library"))
                    })
                  ),
                tabs.value === "groups" && Groups(h, {}),
                tabs.value === "forms" && Forms(h, {}),
                tabs.value === "pickers" && Pickers(h, {}),
                tabs.value === "menus" && Menus(h, {}),
                tabs.value === "data" && Data(h, {}),
                tabs.value === "about" &&
                  card(h, "ABOUT").children(
                    Collapsible(h, {
                      props: { open: model.more, id: "more" },
                      onEmit: { Toggled: ({ open }) => Msg.More({ open }) },
                      view: (c) =>
                        c.root(h.col.style({ gap: 6 })).children(
                          c.trigger(h.row.style({ id: "more-trigger", gap: 6 })).children(h.text(c.open ? "Hide details" : "Show details")),
                          c.open && c.panel(h.col).children(h.text.style({ id: "more-text", color: "text-secondary" }).children("Rendered by Rune, driven by Effect."))
                        )
                    })
                  )
              )
            )
        }),
        h.row.style({ gap: 8, justify: "end" }).children(
          Popover(h, {
            props: { open: model.popover, id: "info" },
            onEmit: { OpenChanged: ({ open }) => Msg.Popover({ open }) },
            view: (p) =>
              h.row.children(
                Tooltip(p.trigger(h.row.style({ px: 12, py: 6, radius: 6, fill: "card", border: "card-border", hover: "hover" })), "What is this?").children(h.text("Info")),
                p.open && p.popup(h.col.style({ pad: 12, gap: 6, radius: 8, fill: "card", border: "card-border", maxW: 240 })).children(
                  h.text.style({ id: "info-text" }).children("Settings save to this device."),
                  p.close(h.row.style({ id: "info-close" })).children(h.text.style({ color: "accent" }).children("Got it"))
                )
              )
          }),
          Dialog(h, {
            props: { open: model.dialog, id: "confirm" },
            onEmit: { OpenChanged: ({ open }) => Msg.Dialog({ open }) },
            view: (d) =>
              h.row.children(
                d.trigger(h.row.style({ id: "save", px: 12, py: 6, radius: 6, fill: "accent" })).children(h.text.style({ color: "white", weight: "medium" }).children(`Save${model.saved > 0 ? ` (${model.saved})` : ""}`)),
                d.open &&
                  d.backdrop(h.view.style({ id: "backdrop", fill: "#00000066" })).children(
                    d.popup(h.col.style({ pad: 18, gap: 12, radius: 12, fill: "card", border: "card-border", w: 300 })).children(
                      d.title(h.text.style({ size: 15, weight: "semibold" })).children("Save settings?"),
                      d.description(h.text.style({ color: "text-secondary" })).children("They apply to every window."),
                      h.row.style({ gap: 8, justify: "end" }).children(
                        d.close(h.row.style({ id: "cancel", px: 12, py: 6, radius: 6, hover: "hover" })).children(h.text("Cancel")),
                        Button(h, { element: h.row.style({ id: "confirm-save", px: 12, py: 6, radius: 6, fill: "accent" }), onPress: Msg.Saved() }).children(h.text.style({ color: "white" }).children("Save"))
                      )
                    )
                  )
              )
          })
        )
      )
    )
})
