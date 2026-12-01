import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { ContextMenu } from "../src/ContextMenu.ts"
import { Menu, type MenuEvents } from "../src/Menu.ts"
import { Menubar } from "../src/Menubar.ts"

const Msg = UiSchema.TaggedEnum({
  Open: { menu: Schema.String, open: Schema.Boolean, reason: Schema.String },
  Picked: { value: Schema.String, checked: Schema.NullOr(Schema.Boolean) }
})

const Model = Schema.Struct({
  open: Schema.Array(Schema.String),
  wrap: Schema.Boolean,
  log: Schema.Array(Schema.String)
})

const on = (menu: string) => (e: MenuEvents) =>
  e._tag === "RequestedOpen"
    ? Msg.Open({ menu, open: true, reason: e.reason })
    : e._tag === "RequestedClose"
    ? Msg.Open({ menu, open: false, reason: e.reason })
    : e._tag === "Picked"
    ? Msg.Picked({ value: e.value, checked: e.checked ?? null })
    : undefined

const row = (h: Rune.H<any>, id: string) => h.row.style({ id })

const Page = Rune.component({ name: "Page", model: Model, message: Msg }).make({
  init: () => ({ open: [], wrap: false, log: [] }),
  update: {
    Open: ($, m) =>
      $.evolve({
        open: (o) => (m.open ? [...o.filter((x) => x !== m.menu), m.menu] : o.filter((x) => x !== m.menu)),
        log: (l) => [...l, `${m.menu}:${m.open ? "open" : "close"}:${m.reason}`]
      }),
    Picked: ($, m) =>
      $.evolve({ wrap: (w) => (m.value === "wrap" ? m.checked === true : w), log: (l) => [...l, `picked:${m.value}`] })
  },
  view: (h, model) => {
    const isOpen = (m: string) => model.open.includes(m)
    return h.col.children(
      Menu(h, {
        key: "file",
        props: {
          open: isOpen("file"),
          id: "file-menu",
          items: [
            { value: "new", label: "New" },
            { value: "share", label: "Share" },
            { value: "wrap", label: "Wrap", checked: model.wrap },
            { value: "delete", label: "Delete", disabled: true }
          ]
        },
        onEmit: on("file"),
        view: (menu) =>
          h.col.children(
            menu.trigger({ element: row(h, "file") }).children(h.text("File")),
            menu.open && menu.positioner(h.view.style({ id: "file-positioner" })).children(
              menu.popup(h.col).children(
                menu.item({ element: row(h, "new"), value: "new" }).children(h.text("New")),
                Menu(h, {
                  key: "share",
                  props: { open: isOpen("share"), parentItem: "share", items: [{ value: "mail", label: "Mail" }] },
                  onEmit: on("share"),
                  view: (sub) =>
                    h.col.children(
                      sub.submenuTrigger(menu.item({ element: row(h, "share"), value: "share" })).children(h.text("Share")),
                      sub.open && sub.positioner(h.view.style({ id: "share-positioner" })).children(
                        sub.popup(h.col.style({ id: "share-popup" })).children(
                          sub.item({ element: row(h, "mail"), value: "mail" }).children(h.text("Mail"))
                        )
                      )
                    )
                }),
                menu.checkboxItem({ element: row(h, "wrap"), value: "wrap" }).children(
                  menu.checkboxItemIndicator({ element: h.view.style({ id: "wrap-tick" }), value: "wrap" })
                ),
                menu.separator(h.view.style({ id: "file-separator" })),
                menu.item({ element: row(h, "delete"), value: "delete" }).children(h.text("Delete"))
              )
            )
          )
      }),
      ContextMenu(h, {
        key: "context",
        props: { open: isOpen("context"), items: [{ value: "copy", label: "Copy" }] },
        onEmit: on("context"),
        view: (menu) =>
          menu.trigger(h.view.style({ id: "area", w: 200, h: 100 })).children(
            menu.open && menu.positioner(h.view.style({ id: "context-point" })).children(
              menu.popup(h.col.style({ id: "context-popup" })).children(menu.item({ element: row(h, "copy"), value: "copy" }))
            )
          )
      }),
      Menubar(h, {
        props: { modal: false },
        view: (bar) =>
          bar.root(h.row.style({ id: "bar" })).children(
            ...["edit", "view"].map((name) =>
              Menu(h, {
                key: name,
                props: { open: isOpen(name), items: [{ value: `${name}-a`, label: "A" }] },
                onEmit: on(name),
                view: (menu) =>
                  h.row.children(
                    menu.trigger({ element: row(h, `bar-${name}`) }).children(h.text(name)),
                    menu.open && menu.positioner(h.view.style({ id: `${name}-positioner` })).children(menu.popup(h.col.style({ id: `${name}-popup` })))
                  )
              })
            )
          )
      }),
      h.text.style({ id: "log" }).children(model.log.join(" "))
    )
  }
})

const logOf = (t: { readonly text: (id: string) => string | undefined }) => t.text("log")!.split(" ").filter((s) => s !== "")

describe("Menu", () => {
  it.live("opens from its trigger, picks items and keeps a checkbox item open", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      expect(t.prop("file", "hasPopup")).toBe("menu")
      expect(t.prop("file", "expanded")).toBe(false)
      yield* t.press("file")
      expect(t.prop("file", "expanded")).toBe(true)
      expect(t.prop("file", "controls")).toBe("file-menu")
      expect(t.prop("file-positioner", "modal")).toBe(true)
      expect(t.prop("file-positioner", "anchor")).toBe("file")
      expect(t.prop("file-menu", "role")).toBe("menu")
      expect(t.prop("file-menu", "focusGroup")).toBe(true)
      expect(t.prop("file-menu", "labelledBy")).toBe("file")
      expect(t.prop("new", "role")).toBe("menuitem")
      expect(t.prop("new", "focused")).toBe(true)
      expect(t.prop("file-separator", "role")).toBe("separator")
      expect(t.prop("delete", "disabled")).toBe(true)
      expect(t.prop("delete", "focusable")).toBe(true)
      expect(t.find("wrap-tick")).toBeUndefined()
      yield* t.press("wrap")
      expect(t.prop("wrap", "checked")).toBe(true)
      expect(t.find("wrap-tick")).toBeDefined()
      expect(t.find("file-positioner")).toBeDefined()
      yield* t.press("delete")
      yield* t.press("new")
      expect(t.find("file-positioner")).toBeUndefined()
      expect(logOf(t)).toEqual(["file:open:trigger-press", "picked:wrap", "picked:new", "file:close:item-press"])
      expect(t.prop("file", "focused")).toBe(true)
    }).pipe(Effect.scoped))

  it.live("closes on Escape and outside presses", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      yield* t.press("file")
      yield* t.emitTo(t.find("file-positioner")!, "dismiss", { reason: "escape" })
      yield* t.press("file")
      yield* t.emitTo(t.find("file-positioner")!, "dismiss", { reason: "outside" })
      yield* t.emitTo(t.find("file")!, "keydown", { key: "ArrowDown", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      expect(logOf(t)).toEqual([
        "file:open:trigger-press",
        "file:close:escape-key",
        "file:open:trigger-press",
        "file:close:outside-press",
        "file:open:list-navigation"
      ])
    }).pipe(Effect.scoped))

  it.live("opens a submenu from its item and closes the whole tree on a pick", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      yield* t.press("file")
      expect(t.prop("share", "hasPopup")).toBe("menu")
      yield* t.press("share")
      expect(t.prop("share", "expanded")).toBe(true)
      expect(t.prop("share-positioner", "anchor")).toBe("share")
      expect(t.prop("share-positioner", "side")).toBe("right")
      expect(t.prop("share-positioner", "layer")).toBeUndefined()
      expect(t.prop("mail", "focused")).toBe(true)
      expect(t.prop("share", "focused")).toBeUndefined()
      yield* t.press("mail")
      expect(logOf(t)).toEqual([
        "file:open:trigger-press",
        "share:open:trigger-press",
        "file:close:item-press",
        "picked:mail",
        "share:close:item-press"
      ])
    }).pipe(Effect.scoped))

  it.live("closes a submenu with ArrowLeft and when another parent item is highlighted", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      yield* t.press("file")
      yield* t.emitTo(t.find("share")!, "keydown", { key: "ArrowRight", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      yield* t.emitTo(t.find("share-popup")!, "keydown", { key: "ArrowLeft", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      expect(t.find("share-popup")).toBeUndefined()
      expect(t.prop("share", "focused")).toBe(true)
      yield* t.press("share")
      yield* t.emitTo(t.find("share")!, "focus", {})
      yield* t.emitTo(t.find("new")!, "hover", { inside: true })
      expect(t.find("share-popup")).toBeUndefined()
      expect(logOf(t).slice(1)).toEqual([
        "share:open:list-navigation",
        "share:close:list-navigation",
        "share:open:trigger-press",
        "share:close:sibling-open"
      ])
    }).pipe(Effect.scoped))
})

describe("ContextMenu", () => {
  it.live("opens at the pointer and anchors its popup to that point", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      expect(t.prop("area", "focusable")).toBe(true)
      yield* t.emitTo(t.find("area")!, "contextmenu", { x: 40, y: 50 })
      expect(t.prop("context-point", "at")).toEqual([40, 50])
      expect(t.prop("context-point", "layer")).toBe(true)
      const point = t.prop("context-point", "id")
      expect(t.prop("context-popup", "anchor")).toBe(point)
      expect(t.prop("context-popup", "modal")).toBe(true)
      expect(t.prop("context-popup", "layer")).toBe(true)
      yield* t.press("copy")
      expect(logOf(t)).toEqual(["context:open:trigger-press", "picked:copy", "context:close:item-press"])
    }).pipe(Effect.scoped))
})

describe("Menubar", () => {
  it.live("switches menus on hover while one is open", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      expect(t.prop("bar", "role")).toBe("menubar")
      expect(t.prop("bar", "focusGroup")).toBe(true)
      expect(t.prop("bar-edit", "role")).toBe("menuitem")
      yield* t.emitTo(t.find("bar-view")!, "hover", { inside: true })
      yield* t.emitTo(t.find("bar-view")!, "hover", { inside: false })
      yield* t.press("bar-edit")
      yield* t.emitTo(t.find("bar-view")!, "hover", { inside: true })
      expect(t.find("edit-popup")).toBeUndefined()
      expect(t.find("view-popup")).toBeDefined()
      expect(t.prop("view-positioner", "modal")).toBe(false)
      expect(logOf(t)).toEqual(["edit:open:trigger-press", "view:open:trigger-hover", "edit:close:sibling-open"])
    }).pipe(Effect.scoped))
})
