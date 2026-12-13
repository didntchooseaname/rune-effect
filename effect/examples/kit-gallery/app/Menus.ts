import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { ContextMenu } from "@effect/ui-rune-kit/ContextMenu"
import { Drawer } from "@effect/ui-rune-kit/Drawer"
import { Menu, type MenuEvents, type MenuItem } from "@effect/ui-rune-kit/Menu"
import { Menubar } from "@effect/ui-rune-kit/Menubar"
import { NavigationMenu } from "@effect/ui-rune-kit/NavigationMenu"
import { PreviewCard } from "@effect/ui-rune-kit/PreviewCard"
import { button, card } from "./ui.ts"

// The page draws several menus and overlays, so a message names which one with `menu`.
const MenusMessage = UiSchema.TaggedEnum({
  RequestedOpenMenu: { menu: Schema.String },
  RequestedCloseMenu: { menu: Schema.String },
  PickedMenuItem: { value: Schema.String, checked: Schema.NullOr(Schema.Boolean) },
  RequestedOpenNavigationMenu: { value: Schema.String },
  RequestedCloseNavigationMenu: {}
})

const on = (menu: string) => (e: MenuEvents) =>
  e._tag === "RequestedOpen"
    ? MenusMessage.RequestedOpenMenu({ menu })
    : e._tag === "RequestedClose"
    ? MenusMessage.RequestedCloseMenu({ menu })
    : e._tag === "Picked"
    ? MenusMessage.PickedMenuItem({ value: e.value, checked: e.checked ?? null })
    : undefined

const opened = (menu: string) => ({
  RequestedOpen: () => MenusMessage.RequestedOpenMenu({ menu }),
  RequestedClose: () => MenusMessage.RequestedCloseMenu({ menu })
})

const popup = <Msg>(h: Rune.H<Msg>, id: string) =>
  h.col.style({ id, pad: 4, gap: 1, radius: 8, fill: "card", border: "card-border", minW: 160 })

const entry = <Msg>(h: Rune.H<Msg>, id: string) => h.row.style({ id, px: 10, py: 5, radius: 5, gap: 8, align: "center", hover: "hover" })

const actions: ReadonlyArray<MenuItem> = [
  { value: "duplicate", label: "Duplicate" },
  { value: "share", label: "Share" },
  { value: "archive", label: "Archive", disabled: true }
]

const panels: Record<string, ReadonlyArray<string>> = { products: ["Editor", "Runtime"], docs: ["Guides", "Reference"] }

export const Menus = Rune.component({
  name: "Menus",
  model: Schema.Struct({ open: Schema.Array(Schema.String), pinned: Schema.Boolean, last: Schema.String, nav: Schema.NullOr(Schema.String) }),
  message: MenusMessage
}).make({
  init: () => ({ open: [], pinned: false, last: "", nav: null }),
  update: {
    RequestedOpenMenu: ($, { menu }) => $.evolve({ open: (o) => [...o.filter((x) => x !== menu), menu] }),
    RequestedCloseMenu: ($, { menu }) =>
      $.evolve({ open: (o) => o.filter((x) => x !== menu && !(menu === "actions" && x === "share")) }),
    PickedMenuItem: ($, { checked, value }) => $.evolve({ pinned: (p) => (value === "pin" ? checked === true : p), last: value }),
    RequestedOpenNavigationMenu: ($, { value }) => $.evolve({ nav: value }),
    RequestedCloseNavigationMenu: ($) => $.evolve({ nav: null })
  },
  view: (h, model) => {
    const isOpen = (m: string) => model.open.includes(m)
    return h.col.style({ gap: 14 }).children(
      card(h, "NAVIGATION, PREVIEW CARD AND DRAWER").children(
        h.row.style({ gap: 8, align: "center" }).children(
          NavigationMenu(h, {
            props: { value: model.nav },
            onEmit: {
              RequestedOpen: ({ value }) => MenusMessage.RequestedOpenNavigationMenu({ value }),
              RequestedClose: () => MenusMessage.RequestedCloseNavigationMenu()
            },
            view: (nav) =>
              nav.root(h.row.style({ label: "Site" })).children(
                nav.list(h.row.style({ gap: 2 })).children(
                  ...Object.keys(panels).map((v) =>
                    nav.item(h.row).children(nav.trigger({ element: entry(h, `nav-${v}`), value: v }).children(h.text(v[0]!.toUpperCase() + v.slice(1))))
                  )
                ),
                nav.open && nav.positioner(h.view).children(
                  nav.popup(popup(h, "nav-popup")).children(
                    ...(nav.value === null ? [] : panels[nav.value] ?? []).map((page) =>
                      nav.link({ element: entry(h, `nav-${page.toLowerCase()}`) }).children(h.text(page))
                    )
                  )
                )
              )
          }),
          h.spacer,
          PreviewCard(h, {
            props: { open: isOpen("preview"), id: "preview-card" },
            onEmit: opened("preview"),
            view: (preview) =>
              h.row.children(
                preview.trigger({ element: h.row.style({ id: "preview-link", px: 6, py: 5 }) }).children(h.text.style({ color: "accent" }).children("@rune")),
                preview.open && preview.positioner(h.view).children(
                  preview.popup(h.col.style({ pad: 12, gap: 4, radius: 8, fill: "card", border: "card-border", w: 200 })).children(
                    h.text.style({ weight: "semibold" }).children("Rune"),
                    h.text.style({ color: "text-secondary", wrap: true }).children("A GPU UI framework for native apps.")
                  )
                )
              )
          }),
          Drawer(h, {
            props: { open: isOpen("drawer") },
            onEmit: { ...opened("drawer"), Snapped: () => undefined },
            view: (drawer) =>
              h.row.children(
                drawer.trigger(button(h, "drawer-trigger")).children(h.text("Drawer")),
                drawer.open && drawer.backdrop(h.view.style({ fill: "#00000055" })).children(
                  drawer.popup(h.col.style({ id: "drawer-popup", pad: 18, gap: 8, fill: "card", radius: 14, h: 200 })).children(
                    h.view.style({ w: 36, h: 4, radius: 2, fill: "separator" }),
                    drawer.title(h.text.style({ size: 15, weight: "semibold" })).children("Quick settings"),
                    drawer.description(h.text.style({ color: "text-secondary" })).children("Swipe down or press Escape to close."),
                    drawer.close(button(h, "drawer-close")).children(h.text("Done"))
                  )
                )
              )
          })
        )
      ),
      card(h, "MENU AND MENUBAR").children(
        h.row.style({ gap: 12, align: "center" }).children(
          Menu(h, {
            key: "actions",
            props: { open: isOpen("actions"), items: [...actions, { value: "pin", label: "Pinned", checked: model.pinned }] },
            onEmit: on("actions"),
            view: (menu) =>
              h.row.children(
                menu.trigger({ element: button(h, "actions") }).children(h.text("Actions")),
                menu.open && menu.positioner(h.view).children(
                  menu.popup(popup(h, "actions-popup")).children(
                    menu.item({ element: entry(h, "duplicate"), value: "duplicate" }).children(h.text("Duplicate")),
                    Menu(h, {
                      key: "share",
                      props: { open: isOpen("share"), parentItem: "share", items: [{ value: "mail", label: "Mail" }, { value: "link", label: "Copy link" }] },
                      onEmit: on("share"),
                      view: (sub) =>
                        h.col.children(
                          sub.submenuTrigger(menu.item({ element: entry(h, "share"), value: "share" })).children(
                            h.text.style({ grow: 1 }).children("Share"),
                            h.text.style({ color: "text-secondary" }).children(">")
                          ),
                          sub.open && sub.positioner(h.view).children(
                            sub.popup(popup(h, "share-popup")).children(
                              sub.item({ element: entry(h, "mail"), value: "mail" }).children(h.text("Mail")),
                              sub.item({ element: entry(h, "link"), value: "link" }).children(h.text("Copy link"))
                            )
                          )
                        )
                    }),
                    menu.item({ element: entry(h, "archive").style({ opacity: 0.4 }), value: "archive" }).children(h.text("Archive")),
                    menu.separator(h.view.style({ h: 1, fill: "separator", my: 3 })),
                    menu.checkboxItem({ element: entry(h, "pin"), value: "pin" }).children(
                      h.view.style({ w: 12, h: 12, center: true }).children(
                        menu.checkboxItemIndicator({ element: h.view.style({ w: 8, h: 8, radius: 2, fill: "accent" }), value: "pin" })
                      ),
                      h.text("Pinned")
                    )
                  )
                )
              )
          }),
          Menubar(h, {
            props: { modal: false },
            view: (bar) =>
              bar.root(h.row.style({ gap: 2, label: "Main" })).children(
                ...["file", "edit"].map((name) =>
                  Menu(h, {
                    key: name,
                    props: { open: isOpen(name), items: [{ value: `${name}-undo`, label: "Undo" }, { value: `${name}-redo`, label: "Redo" }] },
                    onEmit: on(name),
                    view: (menu) =>
                      h.row.children(
                        menu.trigger({ element: entry(h, `bar-${name}`) }).children(h.text(name[0]!.toUpperCase() + name.slice(1))),
                        menu.open && menu.positioner(h.view).children(
                          menu.popup(popup(h, `${name}-popup`)).children(
                            menu.item({ element: entry(h, `${name}-undo`), value: `${name}-undo` }).children(h.text("Undo")),
                            menu.item({ element: entry(h, `${name}-redo`), value: `${name}-redo` }).children(h.text("Redo"))
                          )
                        )
                      )
                  })
                )
              )
          })
        )
      ),
      card(h, "CONTEXT MENU").children(
        ContextMenu(h, {
          key: "context",
          props: { open: isOpen("context"), items: [{ value: "cut", label: "Cut" }, { value: "copy", label: "Copy" }] },
          onEmit: on("context"),
          view: (menu) =>
            menu.trigger(h.col.style({ id: "canvas", h: 50, radius: 8, border: "separator", center: true, label: "Canvas" })).children(
              h.text.style({ color: "text-secondary" }).children("Right-click here"),
              menu.open && menu.positioner(h.view).children(
                menu.popup(popup(h, "context-popup")).children(
                  menu.item({ element: entry(h, "cut"), value: "cut" }).children(h.text("Cut")),
                  menu.item({ element: entry(h, "copy"), value: "copy" }).children(h.text("Copy"))
                )
              )
            )
        })
      ),
      h.text.style({ id: "menus-status", color: "text-secondary", size: 11 }).children(
        `${model.last === "" ? "Nothing picked" : `Picked ${model.last}`}${model.pinned ? ", pinned" : ""}`
      )
    )
  }
})
