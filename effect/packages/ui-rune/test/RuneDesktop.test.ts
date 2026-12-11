import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import {
  Rune,
  RuneClipboard,
  RuneMenu,
  RuneSubscription,
  RuneSystem,
  RuneTray,
  RuneWindow
} from "../src/index.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  Badge: { count: Schema.NullOr(Schema.Number) },
  Awake: { on: Schema.Boolean },
  Coverage: {},
  Revision: {},
  Drag: {},
  Cursor: {},
  Fade: {},
  Idle: {},
  Leave: { on: Schema.Boolean },
  Loud: {},
  Link: {},
  Info: {},
  Got: { text: Schema.String }
})
type Msg = typeof Msg.Type

const failed = (e: RuneSystem.ServiceError) => Msg.Got({ text: `${e._tag}:${e.service}` })
const done = { onSuccess: () => Msg.Got({ text: "done" }), onFailure: failed }

const App = Rune.component({
  name: "App",
  model: Schema.Array(Schema.String),
  message: Msg
}).make({
  init: () => [],
  update: {
    Badge: ($, { count }) => $.run(RuneSystem.setAppBadge(count, done)),
    Awake: ($, { on }) => $.run(RuneSystem.keepSystemAwake("export", on, { scope: "display", reason: "Exporting", ...done })),
    Coverage: ($) =>
      $.run(
        RuneSystem.fontCoverage("Inter", "abc", {
          onSuccess: (n) => Msg.Got({ text: `covered:${Option.getOrElse(n, () => -1)}` }),
          onFailure: failed
        })
      ),
    Revision: ($) =>
      $.run(
        RuneClipboard.revision({
          onSuccess: (r) => Msg.Got({ text: `revision:${Option.getOrElse(r, () => -1)}` }),
          onFailure: failed
        })
      ),
    Drag: ($) => $.run(RuneWindow.drag(RuneWindow.main), RuneWindow.drag(RuneWindow.main, { edge: "southEast", ...done })),
    Cursor: ($) => $.run(RuneWindow.setCursor(RuneWindow.main, "wait"), RuneWindow.setCursor(RuneWindow.main, null)),
    Fade: ($) =>
      $.run(
        RuneWindow.update(RuneWindow.main, {
          opacity: 0.5,
          frame: { x: 10, y: 20, width: 320, height: 240 },
          spring: "0.4:0.1"
        })
      ),
    Idle: ($) =>
      $.run(
        RuneSystem.idleTime({
          onSuccess: (ms) => Msg.Got({ text: `idle:${Option.getOrElse(ms, () => -1)}` }),
          onFailure: failed
        })
      ),
    Leave: ($, { on }) => $.run(RuneSystem.confirmLeave(on, done)),
    Loud: ($) => $.run(RuneWindow.requestAttention(RuneWindow.main, true, { level: "critical", ...done })),
    Link: ($) => $.run(RuneClipboard.write({ url: "https://example.com/docs", urlTitle: "Docs" }, done)),
    Info: ($) =>
      $.run(
        RuneSystem.info({ onSuccess: (i) => Msg.Got({ text: `tier:${i.renderTier ?? "-"}` }), onFailure: failed })
      ),
    Got: ($, { text }) => [...$.model, text]
  },
  subscriptions: () => [
    RuneSystem.onQuit(Msg.Got({ text: "quit" })),
    RuneClipboard.onChange((c) => Msg.Got({ text: `clipboard:${c.revision ?? "?"}` })),
    RuneSystem.onEdrHeadroom((e) => Msg.Got({ text: `edr:${e.current}/${e.potential}/${e.reference ?? "-"}` })),
    RuneMenu.onPopupClosed(Msg.Got({ text: "popupclosed" })),
    RuneSubscription.onKeyboard((k) =>
      k.visible === undefined ? undefined : Msg.Got({
        text: `keyboard:${k.visible.height}/${k.unoccludedHeight}/${k.resizesViewport}`
      })
    ),
    RuneWindow.onEvent((e) =>
      e.type === "framelanded" ? Msg.Got({ text: `landed:${e.width}x${e.height}:${e.superseded}` }) : undefined
    ),
    RuneTray.item({
      id: "status",
      title: "App",
      onFilesDropped: (files) => Msg.Got({ text: `dropped:${files.join(",")}` })
    })
  ],
  view: (h, log) => h.text.style({ id: "log" }).children(log.join(" "))
})

describe("desktop services", () => {
  it.effect("set the app badge, hold the system awake and ask about fonts", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("appBadge", () => undefined)
      t.answer("keepSystemAwake", () => undefined)
      t.answer("fontCoverage", (args) => args.text.length)
      t.answer("clipboardRevision", () => ({ revision: 7 }))
      for (const m of [Msg.Badge({ count: 3 }), Msg.Badge({ count: null }), Msg.Awake({ on: true }), Msg.Coverage(), Msg.Revision()]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe("done done done covered:3 revision:7")
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["appBadge", { count: 3 }])
      expect(calls).toContainEqual(["appBadge", { count: null }])
      expect(calls).toContainEqual(["keepSystemAwake", { id: "export", on: true, scope: "display", reason: "Exporting" }])
      expect(calls).toContainEqual(["fontCoverage", { family: "Inter", text: "abc" }])
    }).pipe(Effect.scoped))

  it.effect("read no font and no revision where the system has none", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("fontCoverage", () => null)
      t.answer("clipboardRevision", () => ({}))
      t.root.send(Msg.Coverage())
      yield* t.settle
      t.root.send(Msg.Revision())
      yield* t.settle
      t.root.send(Msg.Awake({ on: false }))
      yield* t.settle
      expect(t.text("log")).toBe("covered:-1 revision:-1 Unsupported:keepSystemAwake")
    }).pipe(Effect.scoped))

  it.effect("drag the window, set its cursor and move its frame on a spring", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("windowDrag", () => undefined)
      t.answer("windowCursor", () => undefined)
      t.answer("windowUpdate", () => undefined)
      for (const m of [Msg.Drag(), Msg.Cursor(), Msg.Fade()]) {
        t.root.send(m)
        yield* t.settle
      }
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["windowDrag", { window: "main" }])
      expect(calls).toContainEqual(["windowDrag", { window: "main", edge: "southEast" }])
      expect(calls).toContainEqual(["windowCursor", { window: "main", cursor: "wait" }])
      expect(calls).toContainEqual(["windowCursor", { window: "main", cursor: null }])
      expect(calls).toContainEqual([
        "windowUpdate",
        { opacity: 0.5, frame: { x: 10, y: 20, width: 320, height: 240 }, spring: "0.4:0.1", window: "main", center: false }
      ])
      yield* t.emit("window", { window: "main", type: "framelanded", x: 10, y: 20, width: 320, height: 240, superseded: false })
      expect(t.text("log")).toBe("done landed:320x240:false")
    }).pipe(Effect.scoped))
})

describe("presence, leaving and links", () => {
  it.effect("ask how long the person has been away, guard leaving, ask loudly and copy a link", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("systemIdle", () => 4200)
      t.answer("confirmLeave", () => undefined)
      t.answer("windowAttention", () => undefined)
      t.answer("clipboardWrite", () => undefined)
      t.answer("systemInfo", () => ({ dark: false, languages: [], renderTier: "softwareGpu" }))
      for (const m of [Msg.Idle(), Msg.Leave({ on: true }), Msg.Loud(), Msg.Link(), Msg.Info()]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe("idle:4200 done done done tier:softwareGpu")
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["confirmLeave", { on: true }])
      expect(calls).toContainEqual(["windowAttention", { window: "main", on: true, level: "critical" }])
      expect(calls).toContainEqual(["clipboardWrite", { url: "https://example.com/docs", urlTitle: "Docs" }])
      yield* t.emit("quit", {})
      expect(t.text("log")).toBe("idle:4200 done done done tier:softwareGpu quit")
    }).pipe(Effect.scoped))

  it.effect("read no idle time where the system keeps none, and no tier before it settles", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("systemIdle", () => null)
      t.answer("systemInfo", () => ({ dark: true, languages: [] }))
      for (const m of [Msg.Idle(), Msg.Info(), Msg.Leave({ on: false })]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe("idle:-1 tier:- Unsupported:confirmLeave")
    }).pipe(Effect.scoped))
})

describe("desktop events", () => {
  it.effect("watch the clipboard and the display only while subscribed", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["clipboardWatch", { on: true }])
      expect(calls).toContainEqual(["edrHeadroom", { on: true }])
      yield* t.emit("clipboardchange", { revision: 12 })
      yield* t.emit("clipboardchange", {})
      yield* t.emit("edrheadroom", { current: 2, potential: 4 })
      yield* t.emit("edrheadroom", { current: 3, potential: 4, reference: 2 })
      expect(t.text("log")).toBe("clipboard:12 clipboard:? edr:2/4/- edr:3/4/2")
    }).pipe(Effect.scoped))

  it.effect("hear a closed popup, the keyboard's viewport and files dropped on the tray", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      expect(t.serviceCalls()).toContainEqual(["tray", expect.objectContaining({ id: "status", acceptFileDrops: true })])
      yield* t.emit("popupmenuclosed", {})
      yield* t.emit("keyboard", {
        inset: 120,
        width: 400,
        height: 300,
        visible: { x: 0, y: 0, width: 400, height: 180 },
        unoccludedWidth: 400,
        unoccludedHeight: 300,
        resizesViewport: false
      })
      yield* t.emit("tray", { tray: "status", type: "files", files: ["/a.txt", "/b.png"] })
      expect(t.text("log")).toBe("popupclosed keyboard:180/300/false dropped:/a.txt,/b.png")
    }).pipe(Effect.scoped))
})
