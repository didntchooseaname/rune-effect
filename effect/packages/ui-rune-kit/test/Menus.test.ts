import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { UiSchema } from "effect/ui"
import { answer } from "../../ui-rune/src/internal/protocol.ts"
import { ContextMenu } from "../src/ContextMenu.ts"
import { Menu, type MenuEvents } from "../src/Menu.ts"
import { Drawer } from "../src/Drawer.ts"
import { Menubar } from "../src/Menubar.ts"
import { NavigationMenu } from "../src/NavigationMenu.ts"
import { PreviewCard } from "../src/PreviewCard.ts"
import { listens } from "./listens.ts"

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

const Page = Rune.component({ name: "Page", props: Schema.Struct({ hoverless: Schema.optional(Schema.Boolean) }), model: Model, message: Msg }).make({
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
          highlightItemOnHover: h.props.hoverless !== true,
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
  it.effect("opens from its trigger, picks items and keeps a checkbox item open", () =>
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

  it.effect("closes on Escape and outside presses", () =>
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

  it.effect("opens a submenu from its item and closes the whole tree on a pick", () =>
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

  it.effect("closes a submenu with ArrowLeft and when another parent item is highlighted", () =>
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
  it.effect("opens at the pointer and anchors its popup to that point", () =>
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
  it.effect("switches menus on hover while one is open", () =>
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

const Overlay = UiSchema.TaggedEnum({
  Opened: { what: Schema.String, open: Schema.Boolean, reason: Schema.String },
  Navigated: { value: Schema.NullOr(Schema.String), reason: Schema.String }
})

const Overlays = Rune.component({
  name: "Overlays",
  model: Schema.Struct({ drawer: Schema.Boolean, card: Schema.Boolean, nav: Schema.NullOr(Schema.String), log: Schema.Array(Schema.String) }),
  message: Overlay
}).make({
  init: () => ({ drawer: false, card: false, nav: null, log: [] }),
  update: {
    Opened: ($, m) =>
      $.evolve({
        drawer: (d) => (m.what === "drawer" ? m.open : d),
        card: (c) => (m.what === "card" ? m.open : c),
        log: (l) => [...l, `${m.what}:${m.open ? "open" : "close"}:${m.reason}`]
      }),
    Navigated: ($, m) => $.evolve({ nav: () => m.value, log: (l) => [...l, `nav:${m.value ?? "none"}:${m.reason}`] })
  },
  view: (h, model) =>
    h.col.children(
      Drawer(h, {
        props: { open: model.drawer, swipeDirection: "down" },
        onEmit: (e) => (e._tag === "Snapped" ? undefined : Overlay.Opened({ what: "drawer", open: e._tag === "RequestedOpen", reason: e.reason })),
        view: (drawer) =>
          h.col.children(
            drawer.trigger(h.row.style({ id: "drawer-trigger" })),
            drawer.swipeArea({ element: h.view.style({ id: "drawer-edge", h: 20 }) }),
            drawer.open && drawer.backdrop(h.view.style({ id: "drawer-backdrop" })).children(
              drawer.popup(h.col.style({ id: "drawer-popup" })).children(
                drawer.title(h.text.style({ id: "drawer-title" })).children("Settings"),
                drawer.close(h.row.style({ id: "drawer-close" }))
              )
            )
          )
      }),
      PreviewCard(h, {
        props: { open: model.card, id: "card-popup" },
        onEmit: (e) => Overlay.Opened({ what: "card", open: e._tag === "RequestedOpen", reason: e.reason }),
        view: (card) =>
          h.col.children(
            card.trigger({ element: h.row.style({ id: "card-link" }), delay: 0, closeDelay: 30 }),
            card.open && card.positioner(h.view.style({ id: "card-positioner" })).children(card.popup(h.col))
          )
      }),
      NavigationMenu(h, {
        props: { value: model.nav, delay: 0, closeDelay: 30 },
        onEmit: (e) => Overlay.Navigated({ value: e._tag === "RequestedOpen" ? e.value : null, reason: e.reason }),
        view: (nav) =>
          nav.root(h.col.style({ id: "nav" })).children(
            nav.list(h.row.style({ id: "nav-list" })).children(
              ...["products", "docs"].map((v) => nav.item(h.row).children(nav.trigger({ element: h.row.style({ id: `nav-${v}` }), value: v })))
            ),
            nav.open && nav.positioner(h.view.style({ id: "nav-positioner" })).children(
              nav.popup(h.col.style({ id: "nav-popup" })).children(nav.link({ element: h.row.style({ id: "nav-link" }) }))
            )
          )
      }),
      h.text.style({ id: "overlay-log" }).children(model.log.join(" "))
    )
})

const overlayLog = (t: { readonly text: (id: string) => string | undefined }) =>
  t.text("overlay-log")!.split(" ").filter((s) => s !== "")

const drag = (phase: "down" | "move" | "up", dy: number) => ({ phase, x: 0, y: 0, width: 300, height: 200, dx: 0, dy })

const wait = (ms: number) => Effect.andThen(TestClock.adjust(`${ms} millis`), RuneTest.settle)

describe("Drawer", () => {
  it.effect("opens from its trigger and follows a swipe that closes it past a threshold", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Overlays, {})
      expect(t.prop("drawer-trigger", "hasPopup")).toBe("dialog")
      yield* t.press("drawer-trigger")
      expect(t.prop("drawer-popup", "modal")).toBe(true)
      expect(t.prop("drawer-backdrop", "justify")).toBe("end")
      expect(t.prop("drawer-popup", "role")).toBe("dialog")
      expect(t.prop("drawer-popup", "labelledBy")).toMatch(/-title$/)
      const popup = t.find("drawer-popup")!
      yield* t.emitTo(popup, "drag", drag("move", 50))
      expect(t.prop("drawer-popup", "translate")).toEqual([0, 50])
      expect(t.prop("drawer-popup", "gesture")).toEqual({ axis: "y", follow: [0, Infinity] })
      yield* t.emitTo(popup, "drag", drag("up", 50))
      expect(t.prop("drawer-popup", "translate")).toEqual([0, 0])
      yield* t.emitTo(popup, "drag", drag("up", 120))
      expect(t.find("drawer-popup")).toBeUndefined()
      yield* t.emitTo(t.find("drawer-edge")!, "drag", drag("up", -60))
      yield* t.emitTo(t.find("drawer-popup")!, "dismiss", { reason: "escape" })
      expect(overlayLog(t)).toEqual(["drawer:open:trigger-press", "drawer:close:swipe", "drawer:open:swipe", "drawer:close:escape-key"])
    }).pipe(Effect.scoped))
})

describe("PreviewCard", () => {
  it.effect("opens on hover, stays open while the pointer is on the card, and closes after it leaves", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Overlays, {})
      expect(t.prop("card-link", "role")).toBe("link")
      yield* t.emitTo(t.find("card-link")!, "hover", { inside: true })
      yield* wait(10)
      expect(t.prop("card-positioner", "anchor")).toBe("card-link")
      expect(t.prop("card-positioner", "modal")).toBeUndefined()
      expect(t.prop("card-link", "describedBy")).toBe("card-popup")
      yield* t.emitTo(t.find("card-link")!, "hover", { inside: false })
      yield* t.emitTo(t.find("card-positioner")!, "hover", { inside: true })
      yield* wait(60)
      expect(t.find("card-popup")).toBeDefined()
      yield* t.emitTo(t.find("card-positioner")!, "hover", { inside: false })
      yield* wait(60)
      expect(t.find("card-popup")).toBeUndefined()
      expect(overlayLog(t)).toEqual(["card:open:trigger-hover", "card:close:trigger-hover"])
    }).pipe(Effect.scoped))
})

describe("NavigationMenu", () => {
  it.effect("opens panels on press and hover, switches between triggers and closes on a link", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Overlays, {})
      expect(t.prop("nav", "role")).toBe("navigation")
      expect(t.prop("nav-list", "focusGroup")).toBe(true)
      yield* t.press("nav-products")
      expect(t.prop("nav-products", "expanded")).toBe(true)
      expect(t.prop("nav-positioner", "anchor")).toBe("nav-products")
      yield* t.emitTo(t.find("nav-docs")!, "hover", { inside: true })
      expect(t.prop("nav-positioner", "anchor")).toBe("nav-docs")
      yield* t.press("nav-link")
      expect(t.find("nav-popup")).toBeUndefined()
      yield* t.emitTo(t.find("nav-products")!, "keydown", { key: "ArrowDown", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      yield* t.emitTo(t.find("nav-positioner")!, "dismiss", { reason: "escape" })
      yield* t.press("nav-docs")
      yield* t.emitTo(t.find("nav-docs")!, "keydown", { key: "Escape", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      expect(overlayLog(t)).toEqual([
        "nav:products:trigger-press",
        "nav:docs:trigger-hover",
        "nav:none:link-press",
        "nav:products:list-navigation",
        "nav:none:escape-key",
        "nav:docs:trigger-press",
        "nav:none:escape-key"
      ])
    }).pipe(Effect.scoped))
})

const key = (k: string, chord: object = {}) => ({ key: k, shift: false, ctrl: false, alt: false, meta: false, mod: false, ...chord })

describe("Menu keys and hover", () => {
  it.effect("listens for hover on items while hover highlights them", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      yield* t.press("file")
      expect(listens(t, "new", "hover")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("takes no hover on items with highlightItemOnHover false", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, { hoverless: true })
      yield* t.press("file")
      expect(listens(t, "new", "hover")).toBe(false)
      expect(listens(t, "new", "press")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("moves focus into a submenu the pointer opened on ArrowRight, Enter or Space", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      yield* t.press("file")
      yield* t.emitTo(t.find("share")!, "hover", { inside: true })
      yield* wait(100)
      expect(t.find("share-popup")).toBeDefined()
      for (const k of ["Enter", " ", "ArrowRight"]) {
        yield* t.emitTo(t.find("mail")!, "hover", { inside: true })
        expect(t.prop("mail", "focused")).not.toBe(true)
        // Prevented, so Rune's own Return and Space don't press the trigger, which closes it.
        expect(yield* t.emitTo(t.find("share")!, "keydown", key(k))).toBe(answer.handled | answer.prevented)
        expect(t.prop("mail", "focused")).toBe(true)
      }
      expect(logOf(t)).toEqual(["file:open:trigger-press", "share:open:trigger-hover"])
    }).pipe(Effect.scoped))

  it.effect("leaves keys held with Alt, Ctrl or Meta to the app", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      for (const chord of [{ alt: true }, { ctrl: true }, { meta: true }]) {
        expect(yield* t.emitTo(t.find("file")!, "keydown", key("ArrowDown", chord))).toBe(0)
      }
      yield* t.press("file")
      expect(yield* t.emitTo(t.find("share")!, "keydown", key("ArrowRight", { alt: true }))).toBe(0)
      expect(t.find("share-popup")).toBeUndefined()
      expect(logOf(t)).toEqual(["file:open:trigger-press"])
    }).pipe(Effect.scoped))
})
