import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { ToastProvider } from "../src/Toast.ts"
import { ScrollArea } from "../src/ScrollArea.ts"
import { Toaster, ToasterRelay } from "../src/Toaster.ts"

const NotifyMsg = UiSchema.TaggedEnum({ Add: { id: Schema.String, timeout: Schema.Number }, Post: {}, Update: {} })

class Notify extends Command.Service<Notify>()("test/Notify", { args: {} }) {
  static readonly layer = this.toLayer(Effect.gen(function*() {
    const toaster = yield* Toaster
    return () => Effect.as(toaster.add({ id: "service", title: "From a service" }), Component.noop)
  }))
}

const Sender = Rune.component({ name: "Sender", model: Schema.Null, message: NotifyMsg }).make({
  init: () => null,
  update: {
    Add: ($, m) => $.send(ToastProvider, { _tag: "RequestedAdd", toast: { id: m.id, title: `Toast ${m.id}`, description: "Saved", timeout: m.timeout } }),
    Post: ($) => $.run(Notify.make({})),
    Update: ($) => $.send(ToastProvider, { _tag: "RequestedUpdate", id: "a", title: "Toast a, updated" })
  },
  view: (h) =>
    h.col.children(
      h.row.style({ id: "add-a" }).on("press", NotifyMsg.Add({ id: "a", timeout: 0 })),
      h.row.style({ id: "add-b" }).on("press", NotifyMsg.Add({ id: "b", timeout: 0 })),
      h.row.style({ id: "add-c" }).on("press", NotifyMsg.Add({ id: "c", timeout: 0 })),
      h.row.style({ id: "add-quick" }).on("press", NotifyMsg.Add({ id: "quick", timeout: 40 })),
      h.row.style({ id: "post" }).on("press", NotifyMsg.Post()),
      h.row.style({ id: "update" }).on("press", NotifyMsg.Update())
    )
})

const ShellMsg = UiSchema.TaggedEnum({ Dismissed: { id: Schema.String } })

const Shell = Rune.component({
  name: "Shell",
  model: Schema.Struct({ dismissed: Schema.Array(Schema.String) }),
  message: ShellMsg
}).make({
  init: () => ({ dismissed: [] }),
  update: { Dismissed: ($, m) => $.evolve({ dismissed: (d) => [...d, m.id] }) },
  view: (h, model) =>
    ToastProvider(h, {
      props: { limit: 2, swipeDirections: ["right"] },
      onEmit: { Dismissed: ({ id }) => ShellMsg.Dismissed({ id }) },
      view: (provider) =>
        h.col.children(
          Sender(h, {}),
          ToasterRelay(h, {}),
          h.text.style({ id: "dismissed" }).children(model.dismissed.join(",")),
          h.text.style({ id: "expanded" }).children(String(provider.expanded)),
          provider.viewport(h.col.style({ id: "toasts" })).children(
            ...provider.toasts.map((toast) =>
              provider.root({ element: h.col.style({ id: `toast-${toast.id}` }), toast }).children(
                provider.title({ element: h.text, toast }).children(toast.title ?? ""),
                provider.close({ element: h.row.style({ id: `close-${toast.id}` }), toast }),
                h.text.style({ id: `limited-${toast.id}` }).children(String(toast.limited))
              )
            )
          )
        )
    })
}).pipe(Component.provide(Layer.provideMerge(Notify.layer, Toaster.layer)))

const titleOf = (t: RuneTest.Harness<any, any>, id: string) => t.text(String(t.prop(`toast-${id}`, "labelledBy")))

describe("ToastProvider", () => {
  it.live("adds, announces, updates and closes toasts", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shell, {})
      expect(t.prop("toasts", "role")).toBe("region")
      expect(t.prop("toasts", "label")).toBe("Notifications")
      expect(t.prop("toasts", "layer")).toBe(true)
      yield* t.press("add-a")
      expect(titleOf(t, "a")).toBe("Toast a")
      expect(t.prop("toast-a", "role")).toBe("dialog")
      expect(t.ops).toContainEqual(["announce", "Toast a. Saved", false])
      yield* t.press("update")
      expect(titleOf(t, "a")).toBe("Toast a, updated")
      yield* t.press("close-a")
      expect(t.find("toast-a")).toBeUndefined()
      expect(t.text("dismissed")).toBe("a")
    }).pipe(Effect.scoped))

  it.live("limits the stack, and Escape and a swipe dismiss", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shell, {})
      yield* t.press("add-a")
      yield* t.press("add-b")
      yield* t.press("add-c")
      expect([t.text("limited-c"), t.text("limited-b"), t.text("limited-a")]).toEqual(["false", "false", "true"])
      yield* t.emitTo(t.find("toast-c")!, "keydown", { key: "Escape", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      expect(t.find("toast-c")).toBeUndefined()
      expect(t.text("limited-a")).toBe("false")
      const b = t.find("toast-b")!
      yield* t.emitTo(b, "drag", { phase: "down", x: 0, y: 0, width: 100, height: 40, dx: 0, dy: 0 })
      yield* t.emitTo(b, "drag", { phase: "up", x: 60, y: 0, width: 100, height: 40, dx: 60, dy: 0 })
      expect(t.find("toast-b")).toBeUndefined()
      expect(t.text("dismissed")).toBe("c,b")
    }).pipe(Effect.scoped))

  it.live("times out, and pauses while a toast is hovered", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shell, {})
      yield* t.press("add-quick")
      yield* t.emitTo(t.find("toast-quick")!, "hover", { inside: true })
      expect(t.text("expanded")).toBe("true")
      yield* Effect.sleep("80 millis")
      expect(t.find("toast-quick")).toBeDefined()
      yield* t.emitTo(t.find("toast-quick")!, "hover", { inside: false })
      yield* Effect.sleep("80 millis")
      expect(t.find("toast-quick")).toBeUndefined()
      expect(t.text("dismissed")).toBe("quick")
    }).pipe(Effect.scoped))

  it.live("relays toasts a service posts through Toaster", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shell, {})
      yield* t.press("post")
      yield* Effect.sleep("10 millis")
      expect(titleOf(t, "service")).toBe("From a service")
    }).pipe(Effect.scoped))
})

const Feed = Rune.component({ name: "Feed", model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    ScrollArea(h, {
      props: { overflowEdgeThreshold: 10 },
      view: (area) =>
        area.root(h.row.style({ id: "area", h: 100 })).children(
          area.viewport(h.scroll.style({ id: "viewport", grow: 1 })).children(area.content(h.col.style({ h: 400 }))),
          area.scrollbar({ element: h.col.style({ id: "track", w: 8 }), thumb: h.view.style({ id: "thumb", w: 8 }) }),
          area.scrollbar({ element: h.row.style({ id: "track-x" }), thumb: h.view, orientation: "horizontal" }),
          h.text.style({ id: "flags" }).children(
            [area.hasOverflowY, area.overflowYStart, area.overflowYEnd, area.scrolling, area.hovering].map(String).join(",")
          )
        )
    })
})

const scrolled = (y: number) => ({ x: 0, y, viewportWidth: 200, viewportHeight: 100, contentWidth: 200, contentHeight: 400 })

describe("ScrollArea", () => {
  it.live("tracks overflow and draws a thumb sized and placed by the scroll", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Feed, {})
      expect(t.find("track")).toBeUndefined()
      yield* t.emitTo(t.find("viewport")!, "scroll", scrolled(0))
      expect(t.text("flags")).toBe("true,false,true,false,false")
      expect(t.prop("track", "role")).toBe("scrollbar")
      expect(t.find("track-x")).toBeUndefined()
      yield* t.emitTo(t.find("track")!, "layout", { x: 0, y: 0, width: 8, height: 100 })
      expect(t.prop("thumb", "h")).toBe(25)
      yield* t.emitTo(t.find("viewport")!, "scroll", scrolled(150))
      expect(t.prop("thumb", "at")).toEqual([0, 37.5])
      expect(t.text("flags")).toBe("true,true,true,true,false")
      yield* t.emitTo(t.find("area")!, "hover", { inside: true })
      expect(t.text("flags")!.endsWith("true")).toBe(true)
    }).pipe(Effect.scoped))

  it.live("scrolls the viewport when the thumb drags or the track is pressed", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Feed, {})
      const viewport = t.find("viewport")!
      yield* t.emitTo(viewport, "scroll", scrolled(0))
      yield* t.emitTo(t.find("track")!, "layout", { x: 0, y: 0, width: 8, height: 100 })
      const thumb = t.find("thumb")!
      yield* t.emitTo(thumb, "drag", { phase: "down", x: 4, y: 4, width: 8, height: 25, dx: 0, dy: 0 })
      yield* t.emitTo(thumb, "drag", { phase: "move", x: 4, y: 29, width: 8, height: 25, dx: 0, dy: 25 })
      expect(t.ops).toContainEqual(["scrollTo", viewport, 0, 100, false])
      yield* t.emitTo(t.find("track")!, "drag", { phase: "down", x: 4, y: 100, width: 8, height: 100, dx: 0, dy: 0 })
      expect(t.ops).toContainEqual(["scrollTo", viewport, 0, 300, false])
    }).pipe(Effect.scoped))
})
