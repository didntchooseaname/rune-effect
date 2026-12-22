import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Button, Checkbox, Collapsible, Dialog, Meter, Motion, Popover, Progress, RadioGroup, Separator, Slider, Switch, Tabs, Tooltip } from "@effect/ui-rune-kit"
import { Content } from "./Content.ts"
import { Data } from "./Data.ts"
import { Dates } from "./Dates.ts"
import { Forms } from "./Forms.ts"
import { Groups } from "./Groups.ts"
import { Layout } from "./Layout.ts"
import { Menus } from "./Menus.ts"
import { Overlays } from "./Overlays.ts"
import { Pickers } from "./Pickers.ts"
import { Surface } from "./Surface.ts"
import { button, card, chevron, icon, popup, primary } from "./ui.ts"

const GalleryMessage = UiSchema.TaggedEnum({
  ToggledNotifySwitch: { checked: Schema.Boolean },
  ToggledAgreeCheckbox: { checked: Schema.Boolean },
  MovedVolumeSlider: { value: Schema.Number },
  MovedBandSlider: { value: Schema.Array(Schema.Number) },
  PickedSizeRadioGroup: { value: Schema.String },
  SelectedPageTabs: { value: Schema.String },
  RequestedOpenSaveDialog: {},
  RequestedCloseSaveDialog: {},
  RequestedOpenInfoPopover: {},
  RequestedCloseInfoPopover: {},
  RequestedOpenInfoTooltip: {},
  RequestedCloseInfoTooltip: {},
  ToggledMoreCollapsible: { open: Schema.Boolean },
  PressedConfirmSave: {}
})
type GalleryMessage = typeof GalleryMessage.Type

const pages = ["general", "audio", "about", "groups", "forms", "pickers", "dates", "menus", "data", "layout", "overlays", "content", "surface"]
const tabs = pages.map((value) => ({ value }))
const sizes = ["small", "medium", "large"].map((value) => ({ value }))

const label = (h: Rune.H<GalleryMessage>, s: string) => h.text.style({ grow: 1 }).children(s)

export const Gallery = Rune.component({
  name: "Gallery",
  model: Schema.Struct({
    notify: Schema.Boolean,
    agree: Schema.Boolean,
    volume: Schema.Number,
    band: Schema.Array(Schema.Number),
    size: Schema.NullOr(Schema.String),
    page: Schema.String,
    saving: Schema.Boolean,
    info: Schema.Boolean,
    tip: Schema.Boolean,
    more: Schema.Boolean,
    saved: Schema.Number
  }),
  message: GalleryMessage
}).make({
  init: () => ({ notify: true, agree: false, volume: 40, band: [200, 2000], size: "medium", page: "general", saving: false, info: false, tip: false, more: false, saved: 0 }),
  update: {
    ToggledNotifySwitch: ($, { checked }) => $.evolve({ notify: checked }),
    ToggledAgreeCheckbox: ($, { checked }) => $.evolve({ agree: checked }),
    MovedVolumeSlider: ($, { value }) => $.evolve({ volume: value }),
    MovedBandSlider: ($, { value }) => $.evolve({ band: value }),
    PickedSizeRadioGroup: ($, { value }) => $.evolve({ size: value }),
    SelectedPageTabs: ($, { value }) => $.evolve({ page: value }),
    RequestedOpenSaveDialog: ($) => $.evolve({ saving: true }),
    RequestedCloseSaveDialog: ($) => $.evolve({ saving: false }),
    RequestedOpenInfoPopover: ($) => $.evolve({ info: true }),
    RequestedCloseInfoPopover: ($) => $.evolve({ info: false }),
    RequestedOpenInfoTooltip: ($) => $.evolve({ tip: true }),
    RequestedCloseInfoTooltip: ($) => $.evolve({ tip: false }),
    ToggledMoreCollapsible: ($, { open }) => $.evolve({ more: open }),
    PressedConfirmSave: ($) => $.evolve({ saved: (n) => n + 1, saving: false })
  },
  view: (h, model) =>
    h.scroll.style({ w: "full", h: "full", fill: "bg" }).children(
      h.col.style({ pad: 20, gap: 14, maxW: 560, w: "full" }).children(
        Tabs(h, {
          props: { value: model.page, tabs, id: "tabs" },
          onEmit: { Selected: ({ value }) => GalleryMessage.SelectedPageTabs({ value }) },
          view: (pageTabs) =>
            pageTabs.root(h.col.style({ gap: 14 })).children(
              pageTabs.list(h.row.style({ gap: 2, pad: 4, radius: 12, fill: "card", border: "card-border", wrap: true })).children(
                ...pages.map((value) =>
                  pageTabs.tab({
                    element: h.row.style({ px: 12, py: 6, radius: 8, ...(pageTabs.value === value ? {} : Motion.feedback) }),
                    value
                  }).children(
                    pageTabs.value === value && pageTabs.indicator(h.view.style({ radius: 8, fill: "accent" })),
                    h.text.style({ weight: "medium", ...(pageTabs.value === value ? { color: "white" } : {}) }).children(value[0]!.toUpperCase() + value.slice(1))
                  )
                )
              ),
              pageTabs.panel({ element: h.col.style({ gap: 14 }), value: model.page })?.children(
                model.page === "general" &&
                  card(h, "PREFERENCES").children(
                    Switch(h, {
                      props: { checked: model.notify },
                      onToggle: ({ checked }) => GalleryMessage.ToggledNotifySwitch({ checked }),
                      view: (notifySwitch) =>
                        h.row.style({ align: "center", gap: 10 }).children(
                          label(h, "Notifications"),
                          notifySwitch.root(h.row.style({ id: "notify", label: "Notifications", w: 38, h: 22, radius: 11, pad: 2, fill: notifySwitch.checked ? "accent" : "control-off", justify: notifySwitch.checked ? "end" : "start" }))
                            .children(notifySwitch.thumb(h.view.style({ w: 18, h: 18, radius: 9, fill: "white" })))
                        )
                    }),
                    Separator(h),
                    Checkbox(h, {
                      props: { checked: model.agree, id: "agree" },
                      onEmit: { Toggled: ({ checked }) => GalleryMessage.ToggledAgreeCheckbox({ checked }) },
                      view: (checkbox) =>
                        h.row.style({ align: "center", gap: 10 }).children(
                          checkbox.root(h.row.style({ label: "Share usage data", w: 18, h: 18, radius: 4, border: "text-secondary", borderWidth: 1.5, center: true, fill: checkbox.checked ? "accent" : "transparent" }))
                            .children(checkbox.checked && checkbox.indicator(h.view).children(icon(h, "check", "white"))),
                          label(h, "Share usage data")
                        )
                    }),
                    Separator(h),
                    RadioGroup(h, {
                      props: { value: model.size, items: sizes },
                      onEmit: { Picked: ({ value }) => GalleryMessage.PickedSizeRadioGroup({ value }) },
                      view: (radioGroup) =>
                        radioGroup.root(h.row.style({ gap: 14, orientation: "horizontal" })).children(
                          ...sizes.map(({ value }) =>
                            radioGroup.radio({ element: h.row.style({ id: `size-${value}`, label: value, align: "center", gap: 6 }), value }).children(
                              h.view.style({ w: 16, h: 16, radius: 8, border: radioGroup.value === value ? "accent" : "text-secondary", borderWidth: 1.5, center: true }).children(
                                radioGroup.indicator({ element: h.view.style({ w: 8, h: 8, radius: 4, fill: "accent" }), value })
                              ),
                              h.text(value)
                            )
                          )
                        )
                    })
                  ),
                model.page === "audio" &&
                  card(h, "AUDIO").children(
                    Slider(h, {
                      key: "volume",
                      props: { value: model.volume, step: 5, id: "volume" },
                      onEmit: { Moved: ({ value }) => GalleryMessage.MovedVolumeSlider({ value: typeof value === "number" ? value : value[0]! }), Committed: () => undefined },
                      view: (slider) =>
                        slider.root(h.col.style({ gap: 6 })).children(
                          slider.value(h.text.style({ id: "volume-text" })).children(`Volume ${slider.values[0]}`),
                          slider.control(h.row.style({ h: 20, align: "center", w: "full" })).children(
                            slider.track(h.row.style({ h: 20, align: "center", w: "full" })).children(
                              slider.indicator(h.view.style({ h: 4, radius: 2, fill: "accent" })),
                              slider.thumb(h.view.style({ label: "Volume", w: 16, h: 16, radius: 8, fill: "white", border: "separator", ml: -8 }))
                            )
                          )
                        )
                    }),
                    Slider(h, {
                      key: "band",
                      props: { value: model.band, min: 0, max: 5000, step: 100, minStepsBetweenValues: 5, id: "band" },
                      onEmit: {
                        Moved: ({ value }) => GalleryMessage.MovedBandSlider({ value: typeof value === "number" ? [value] : value }),
                        Committed: () => undefined
                      },
                      view: (slider) =>
                        slider.root(h.col.style({ gap: 6 })).children(
                          slider.value(h.text.style({ id: "band-text" })).children(`Band ${slider.values.join(" to ")} Hz`),
                          slider.control(h.row.style({ h: 20, align: "center", w: "full" })).children(
                            slider.track(h.row.style({ h: 20, align: "center", w: "full" })).children(
                              h.view.style({ w: `${slider.indicatorStart}%` }),
                              slider.thumb({ element: h.view.style({ label: "Lowest", w: 16, h: 16, radius: 8, fill: "white", border: "separator", ml: -8, mr: -8 }), index: 0 }),
                              slider.indicator(h.view.style({ h: 4, radius: 2, fill: "accent" })),
                              slider.thumb({ element: h.view.style({ label: "Highest", w: 16, h: 16, radius: 8, fill: "white", border: "separator", ml: -8, mr: -8 }), index: 1 })
                            )
                          )
                        )
                    }),
                    Meter(h, {
                      props: { value: model.volume, id: "level" },
                      view: (meter) =>
                        meter.root(h.col.style({ gap: 4 })).children(
                          meter.label(h.text.style({ size: 11, color: "text-secondary" })).children(`Output ${meter.valueText}`),
                          meter.track(h.row.style({ h: 6, radius: 3, fill: "control-track", w: "full" })).children(meter.indicator(h.view.style({ radius: 3, fill: "indicator" })))
                        )
                    }),
                    Progress(h, {
                      props: { value: null, id: "sync" },
                      view: (progress) =>
                        progress.root(h.row.style({ gap: 8, align: "center" })).children(
                          progress.label(h.text.style({ size: 11, color: "text-secondary" })).children("Syncing library")
                        )
                    })
                  ),
                model.page === "groups" && Groups(h, {}),
                model.page === "forms" && Forms(h, {}),
                model.page === "pickers" && Pickers(h, {}),
                model.page === "dates" && Dates(h, {}),
                model.page === "menus" && Menus(h, {}),
                model.page === "data" && Data(h, {}),
                model.page === "layout" && Layout(h, {}),
                model.page === "overlays" && Overlays(h, {}),
                model.page === "content" && Content(h, {}),
                model.page === "surface" && Surface(h, {}),
                model.page === "about" &&
                  card(h, "ABOUT").children(
                    Collapsible(h, {
                      props: { open: model.more, id: "more", keepMounted: true },
                      onEmit: { Toggled: ({ open }) => GalleryMessage.ToggledMoreCollapsible({ open }) },
                      view: (collapsible) =>
                        collapsible.root(h.col.style({ gap: 6 })).children(
                          collapsible.trigger(h.row.style({ id: "more-trigger", gap: 6, px: 6, py: 4, radius: 6, align: "center", ...Motion.feedback })).children(chevron(h, collapsible.open), h.text("Details")),
                          collapsible.panel(h.col)?.children(h.text.style({ id: "more-text", color: "text-secondary" }).children("Rendered by Rune, driven by Effect."))
                        )
                    })
                  )
              )
            )
        }),
        h.row.style({ gap: 8, justify: "end" }).children(
          Popover(h, {
            props: { open: model.info, id: "info-popup" },
            onEmit: {
              RequestedOpen: () => GalleryMessage.RequestedOpenInfoPopover(),
              RequestedClose: () => GalleryMessage.RequestedCloseInfoPopover()
            },
            view: (popover) =>
              h.row.children(
                Tooltip(h, {
                  props: { open: model.tip, describesTrigger: true, id: "info-tooltip" },
                  onEmit: {
                    RequestedOpen: () => GalleryMessage.RequestedOpenInfoTooltip(),
                    RequestedClose: () => GalleryMessage.RequestedCloseInfoTooltip()
                  },
                  view: (tooltip) =>
                    h.row.children(
                      tooltip.trigger(popover.trigger({ element: button(h, "info-trigger") })).children(h.text("Info")),
                      tooltip.positioner(h.view).children(
                        tooltip.popup(h.view.style({ px: 8, py: 4, radius: 6, fill: "text" })).children(h.text.style({ color: "bg", size: 11 }).children("What is this?"))
                      )
                    )
                }),
                popover.portal(h.view)?.children(
                  popover.positioner(h.view).children(
                    popover.popup(h.col.style({ ...popup, pad: 12, gap: 6, maxW: 240 })).children(
                      popover.description(h.text.style({ id: "info-text" })).children("Settings save to this device."),
                      popover.close(h.row.style({ id: "info-close" })).children(h.text.style({ color: "accent" }).children("Got it"))
                    )
                  )
                )
              )
          }),
          Dialog(h, {
            props: { open: model.saving, id: "confirm", keepMounted: true },
            onEmit: {
              RequestedOpen: () => GalleryMessage.RequestedOpenSaveDialog(),
              RequestedClose: () => GalleryMessage.RequestedCloseSaveDialog()
            },
            view: (dialog) =>
              h.row.children(
                dialog.trigger(primary(h, "save")).children(h.text.style({ color: "white", weight: "medium" }).children(`Save${model.saved > 0 ? ` (${model.saved})` : ""}`)),
                dialog.portal(h.view)?.children(
                  dialog.backdrop(h.view.style({ id: "backdrop", fill: "#00000066" })).children(
                    dialog.viewport(h.col).children(
                      dialog.popup(h.col.style({ pad: 18, gap: 12, radius: 14, fill: "card", border: "card-border", w: 300 })).children(
                        dialog.title(h.text.style({ size: 15, weight: "semibold" })).children("Save settings?"),
                        dialog.description(h.text.style({ color: "text-secondary" })).children("They apply to every window."),
                        h.row.style({ gap: 8, justify: "end" }).children(
                          dialog.close(h.row.style({ id: "cancel", px: 12, py: 6, radius: 8, ...Motion.feedback })).children(h.text("Cancel")),
                          Button(h, { element: primary(h, "confirm-save"), onPress: GalleryMessage.PressedConfirmSave() }).children(h.text.style({ color: "white" }).children("Save"))
                        )
                      )
                    )
                  )
                )
              )
          })
        )
      )
    )
})
