import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { ContextMenu } from "@effect/ui-rune-kit/ContextMenu"
import { Menu, type MenuEvents, type MenuItem } from "@effect/ui-rune-kit/Menu"
import { Menubar } from "@effect/ui-rune-kit/Menubar"
import { button, card } from "./ui.ts"

const Msg = UiSchema.TaggedEnum({
  Open: { menu: Schema.String, open: Schema.Boolean },
  Picked: { value: Schema.String, checked: Schema.NullOr(Schema.Boolean) }
})

const on = (menu: string) => (e: MenuEvents) =>
  e._tag === "RequestedOpen"
    ? Msg.Open({ menu, open: true })
    : e._tag === "RequestedClose"
    ? Msg.Open({ menu, open: false })
    : e._tag === "Picked"
    ? Msg.Picked({ value: e.value, checked: e.checked ?? null })
    : undefined

const popup = (h: Rune.H<any>, id: string) =>
  h.col.style({ id, pad: 4, gap: 1, radius: 8, fill: "card", border: "card-border", minW: 160 })

const entry = (h: Rune.H<any>, id: string) => h.row.style({ id, px: 10, py: 5, radius: 5, gap: 8, align: "center", hover: "hover" })

const actions: ReadonlyArray<MenuItem> = [
  { value: "duplicate", label: "Duplicate" },
  { value: "share", label: "Share" },
  { value: "archive", label: "Archive", disabled: true }
]

export const Menus = Rune.component({
  name: "Menus",
  model: Schema.Struct({ open: Schema.Array(Schema.String), pinned: Schema.Boolean, last: Schema.String }),
  message: Msg
}).make({
  init: () => ({ open: [], pinned: false, last: "" }),
  update: {
    Open: ($, m) =>
      $.evolve({
        open: (o) =>
          m.open
            ? [...o.filter((x) => x !== m.menu), m.menu]
            : o.filter((x) => x !== m.menu && !(m.menu === "actions" && x === "share"))
      }),
    Picked: ($, m) => $.evolve({ pinned: (p) => (m.value === "pin" ? m.checked === true : p), last: () => m.value })
  },
  view: (h, model) => {
    const isOpen = (m: string) => model.open.includes(m)
    return h.col.style({ gap: 14 }).children(
      card(h, "MENU").children(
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
        })
      ),
      card(h, "CONTEXT MENU").children(
        ContextMenu(h, {
          key: "context",
          props: { open: isOpen("context"), items: [{ value: "cut", label: "Cut" }, { value: "copy", label: "Copy" }] },
          onEmit: on("context"),
          view: (menu) =>
            menu.trigger(h.col.style({ id: "canvas", h: 70, radius: 8, border: "separator", center: true, label: "Canvas" })).children(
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
      card(h, "MENUBAR").children(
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
      ),
      h.text.style({ id: "menus-status", color: "text-secondary", size: 11 }).children(
        `${model.last === "" ? "Nothing picked" : `Picked ${model.last}`}${model.pinned ? ", pinned" : ""}`
      )
    )
  }
})
