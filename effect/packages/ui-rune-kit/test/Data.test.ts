import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Command, Component, UiSchema } from "effect/ui"
import { Avatar } from "../src/Avatar.ts"
import { accepts, FileDrop } from "../src/FileDrop.ts"
import { ScrollArea } from "../src/ScrollArea.ts"
import { ToastProvider } from "../src/Toast.ts"
import { Toaster, ToasterRelay } from "../src/Toaster.ts"

const Profile = Rune.component({
  name: "Profile",
  props: Schema.Struct({ src: Schema.optional(Schema.String), fallbackDelay: Schema.optional(Schema.Number) }),
  model: Schema.Null,
  message: Schema.Never
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) =>
    Avatar(h, {
      props: { ...(h.props.src === undefined ? {} : { src: h.props.src }), ...(h.props.fallbackDelay === undefined ? {} : { fallbackDelay: h.props.fallbackDelay }) },
      view: (avatar) =>
        avatar.root(h.row.style({ id: "avatar", w: 40, h: 40 })).children(
          avatar.image(h.image.style({ id: "photo", w: 40, h: 40 })),
          avatar.fallback(h.text.style({ id: "initials" }))?.children("AB"),
          h.text.style({ id: "status" }).children(avatar.imageLoadingStatus)
        )
    })
})

const DropMsg = UiSchema.TaggedEnum({ Picked: { files: Schema.Array(Schema.String) }, Rejected: { files: Schema.Array(Schema.String), reason: Schema.String } })

const Uploads = Rune.component({
  name: "Uploads",
  props: Schema.Struct({ multiple: Schema.Boolean }),
  model: Schema.Array(Schema.String),
  message: DropMsg
}).make({
  init: () => [],
  update: {
    Picked: ($, m) => [...$.model, `picked:${m.files.join("+")}`],
    Rejected: ($, m) => [...$.model, `${m.reason}:${m.files.join("+")}`]
  },
  view: (h, log) =>
    FileDrop(h, {
      props: { accept: ["image/*", ".md"], multiple: h.props.multiple },
      onEmit: { Picked: ({ files }) => DropMsg.Picked({ files }), Rejected: ({ files, reason }) => DropMsg.Rejected({ files, reason }) },
      view: (drop) =>
        drop.root(h.col.style({ id: "zone" })).children(
          h.text.style({ id: "over" }).children(String(drop.dragOver)),
          h.text.style({ id: "log" }).children(log.join(" "))
        )
    })
})

describe("FileDrop", () => {
  it("matches extensions and MIME types guessed from them", () => {
    expect(accepts(["image/*"], "/a/photo.JPG")).toBe(true)
    expect(accepts([".md"], "notes.md")).toBe(true)
    expect(accepts(["application/pdf"], "doc.pdf")).toBe(true)
    expect(accepts(["image/png"], "doc.pdf")).toBe(false)
    expect(accepts(undefined, "anything")).toBe(true)
  })

  it.effect("tracks drag-over and sorts drops into picked and rejected", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Uploads, { multiple: true })
      const zone = t.find("zone")!
      yield* t.emitTo(zone, "drophover", { inside: true })
      expect(t.text("over")).toBe("true")
      yield* t.emitTo(zone, "drop", { paths: ["/a.png", "/b.exe", "/c.md"] })
      expect(t.text("over")).toBe("false")
      expect(t.text("log")).toBe("picked:/a.png+/c.md invalid-type:/b.exe")
      const single = yield* RuneTest.mount(Uploads, { multiple: false })
      yield* single.emitTo(single.find("zone")!, "drop", { paths: ["/a.png", "/b.png"] })
      expect(single.text("log")).toBe("too-many-files:/a.png+/b.png")
    }).pipe(Effect.scoped))
})

describe("Avatar", () => {
  it.effect("hides the image while it loads and shows the fallback until it settles", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Profile, { src: "photo.png" })
      expect(t.text("status")).toBe("loading")
      expect(t.prop("photo", "src")).toBe("photo.png")
      expect(t.prop("photo", "opacity")).toBe(0)
      expect(t.text("initials")).toBe("AB")
      yield* t.emitTo(t.find("photo")!, "load", { status: "loaded", width: 64, height: 64 })
      expect(t.text("status")).toBe("loaded")
      expect(t.prop("photo", "opacity")).toBeUndefined()
      expect(t.prop("photo", "at")).toBeUndefined()
      expect(t.find("initials")).toBeUndefined()
    }).pipe(Effect.scoped))

  it.effect("falls back on an error, without a source, and after the delay", () =>
    Effect.gen(function*() {
      const failing = yield* RuneTest.mount(Profile, { src: "missing.png" })
      yield* failing.emitTo(failing.find("photo")!, "load", { status: "error", width: 0, height: 0 })
      expect(failing.text("status")).toBe("error")
      expect(failing.text("initials")).toBe("AB")
      const empty = yield* RuneTest.mount(Profile, {})
      expect(empty.text("status")).toBe("error")
      expect(empty.find("photo")).toBeUndefined()
      const slow = yield* RuneTest.mount(Profile, { src: "slow.png", fallbackDelay: 30 })
      expect(slow.find("initials")).toBeUndefined()
      yield* TestClock.adjust("60 millis")
      yield* slow.settle
      expect(slow.text("initials")).toBe("AB")
    }).pipe(Effect.scoped))
})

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
  it.effect("adds, announces, updates and closes toasts", () =>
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

  it.effect("limits the stack, and Escape and a swipe dismiss", () =>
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

  it.effect("times out, and pauses while a toast is hovered", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shell, {})
      yield* t.press("add-quick")
      yield* t.emitTo(t.find("toast-quick")!, "hover", { inside: true })
      expect(t.text("expanded")).toBe("true")
      yield* TestClock.adjust("80 millis")
      yield* t.settle
      expect(t.find("toast-quick")).toBeDefined()
      yield* t.emitTo(t.find("toast-quick")!, "hover", { inside: false })
      yield* TestClock.adjust("80 millis")
      yield* t.settle
      expect(t.find("toast-quick")).toBeUndefined()
      expect(t.text("dismissed")).toBe("quick")
    }).pipe(Effect.scoped))

  it.effect("relays toasts a service posts through Toaster", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shell, {})
      yield* t.press("post")
      yield* t.settle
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
  it.effect("tracks overflow and draws a thumb sized and placed by the scroll", () =>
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
      expect(t.prop("thumb", "translate")).toEqual([0, 37.5])
      expect(t.prop("thumb", "gesture")).toEqual({ axis: "y", scroll: "viewport", ratio: 4 })
      expect(t.text("flags")).toBe("true,true,true,true,false")
      yield* t.emitTo(t.find("area")!, "hover", { inside: true })
      expect(t.text("flags")!.endsWith("true")).toBe(true)
    }).pipe(Effect.scoped))

  it.effect("scrolls the viewport when the thumb drags or the track is pressed", () =>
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
