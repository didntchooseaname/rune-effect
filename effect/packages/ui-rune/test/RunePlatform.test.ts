import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneCredentials, RuneDialog, RuneSearch, RuneSystem, RuneTray, RuneWindow } from "../src/index.ts"
import { answer } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  Photos: {},
  Save: {},
  Presence: {},
  Replace: {},
  Host: {},
  Tabs: {},
  Zoom: {},
  Pointer: {},
  Canvas: {},
  Register: {},
  Finish: {},
  Got: { text: Schema.String }
})
type Msg = typeof Msg.Type

const got = (text: string) => Msg.Got({ text })
const failed = (e: RuneSystem.ServiceError) => got(`${e._tag}:${e.service}`)

const filters = [{ name: "Text", extensions: ["txt"] }, { name: "Markdown", extensions: ["md"] }]

const App = Rune.component({
  name: "Platform",
  model: Schema.Struct({ log: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: () => ({ log: [] }),
  update: {
    Photos: ($) =>
      $.run(RuneDialog.pickPhotos({ filter: "images", limit: 0 }, {
        onSuccess: (photos) =>
          got(Option.match(photos, {
            onNone: () => "none",
            onSome: (list) => list.map((p) => `${p.name}:${p.mime}:${p.bytes?.length ?? p.path}`).join(",")
          })),
        onFailure: failed
      })),
    Save: ($) =>
      $.run(RuneDialog.saveFileWithFilter({ filters }, {
        onSuccess: (choice) => got(Option.match(choice, { onNone: () => "none", onSome: (c) => `${c.path}@${c.filter}` })),
        onFailure: failed
      })),
    Presence: ($) =>
      $.run(RuneCredentials.verifyPresence({ reason: "Show the password" }, { onSuccess: got, onFailure: failed })),
    Replace: ($) =>
      $.run(RuneSearch.replaceDomain("notes", [{ id: "n1", title: "Note" }], { onSuccess: () => got("replaced"), onFailure: failed })),
    Host: ($) =>
      $.run(RuneTray.hostShown("status", {
        onSuccess: (shown) => got(`host:${Option.match(shown, { onNone: () => "unknown", onSome: String })}`),
        onFailure: failed
      })),
    Tabs: ($) => $.run(RuneWindow.tabs("main", "merge", { onSuccess: (done) => got(`tabs:${done}`), onFailure: failed })),
    Zoom: ($) => $.run(RuneWindow.zoom("main")),
    Pointer: ($) => $.run(RuneWindow.movePointer("main", { x: 4, y: 8 })),
    Canvas: ($) =>
      $.run(RuneWindow.update("main", {
        pauseAnimatedImages: true,
        keyboardFocusOnly: true,
        noFocusRescue: true,
        disabledCursor: "not-allowed"
      })),
    Register: ($) =>
      $.run(RuneSystem.registerRemoteNotifications({ onSuccess: () => got("registered"), onFailure: failed })),
    Finish: ($) => $.run(RuneSystem.finishRemoteNotification(3, "newData")),
    Got: ($, { text }) => $.evolve({ log: (l) => [...l, text] })
  },
  subscriptions: () => [
    RuneTray.item({
      id: "status",
      title: "App",
      accessibilityLabel: "Sync status",
      menuOnPrimaryClick: true,
      onMenuOpened: got("opening"),
      onHostChanged: (shown) => got(`shown:${shown}`)
    }),
    RuneSystem.onService((s) => got(`service:${s.message}:${s.text}:${s.urls.length}`)),
    RuneSystem.onRemoteNotificationToken((t) => got("token" in t ? `token:${t.token}` : `token-error:${t.error}`)),
    RuneSystem.onRemoteNotification((n) => got(`push:${n.id}:${(n.userInfo as { kind: string }).kind}`)),
    RuneSystem.onDiagnostic((d) => got(`diagnostic:${d.severity}:${d.code}`))
  ],
  view: (h, model) => h.text.style({ id: "log" }).children(model.log.join(" "))
})

describe("platform services", () => {
  it.effect("ask for photos, a save format, the person's presence and a new search domain", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      t.answer("pickPhotos", ({ limit }) => limit === 0 ? [{ name: "beach.jpg", mime: "image/jpeg", bytes: new Uint8Array(3) }] : null)
      t.answer("saveFile", ({ withFilter }) => withFilter === true ? { path: "notes.md", filter: 1 } : "notes.md")
      t.answer("userPresence", ({ reason }) => reason === "Show the password" ? "cancelled" : RuneTest.failure("failed", "no reason"))
      t.answer("searchReplace", () => undefined)
      t.answer("trayHost", ({ id }) => id === "status" ? false : null)
      for (const m of [Msg.Photos(), Msg.Save(), Msg.Presence(), Msg.Replace(), Msg.Host()]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe("beach.jpg:image/jpeg:3 notes.md@1 cancelled replaced host:false")
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["saveFile", { filters, withFilter: true }])
      expect(calls).toContainEqual(["userPresence", { reason: "Show the password" }])
      expect(calls).toContainEqual(["searchReplace", { domain: "notes", items: [{ id: "n1", title: "Note" }] }])
    }).pipe(Effect.scoped))

  it.effect("fail with Unsupported where the window or the platform has none", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      for (const m of [Msg.Tabs(), Msg.Zoom(), Msg.Pointer(), Msg.Canvas(), Msg.Register(), Msg.Finish()]) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe("Unsupported:windowTabs Unsupported:remoteNotifications")
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["windowTabs", { window: "main", action: "merge" }])
      expect(calls).toContainEqual(["windowZoom", { window: "main" }])
      expect(calls).toContainEqual(["windowPointer", { window: "main", x: 4, y: 8 }])
      expect(calls).toContainEqual([
        "windowUpdate",
        {
          pauseAnimatedImages: true,
          keyboardFocusOnly: true,
          noFocusRescue: true,
          disabledCursor: "not-allowed",
          window: "main",
          center: false
        }
      ])
      expect(calls).toContainEqual(["remoteNotificationDone", { id: 3, result: "newData" }])
    }).pipe(Effect.scoped))

  it.effect("show the tray item with its label and hear its menu and host", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      expect(t.serviceCalls()).toContainEqual([
        "tray",
        expect.objectContaining({ id: "status", accessibilityLabel: "Sync status", menuOnPrimaryClick: true })
      ])
      yield* t.emit("tray", { tray: "status", type: "menuopened" })
      yield* t.emit("tray", { tray: "status", type: "host", shown: true })
      yield* t.emit("tray", { tray: "other", type: "host", shown: false })
      expect(t.text("log")).toBe("opening shown:true")
    }).pipe(Effect.scoped))

  it.effect("hear Services, push tokens, background pushes and diagnostics", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      expect(t.serviceCalls()).toContainEqual(["diagnostics", { on: true }])
      yield* t.emit("service", { message: "summarize", text: "hello", urls: [], files: [] })
      yield* t.emit("remotetoken", { token: "0aff01" })
      yield* t.emit("remotetoken", { error: "offline" })
      const push = yield* t.emit("remotenotification", { id: 5, userInfo: JSON.stringify({ kind: "sync" }) })
      expect(push & answer.prevented).toBe(answer.prevented)
      yield* t.emit("diagnostic", { subsystem: "gpu", severity: "degraded", code: "gpu_software_fallback", message: "slow" })
      expect(t.text("log")).toBe(
        "service:summarize:hello:0 token:0aff01 token-error:offline push:5:sync diagnostic:degraded:gpu_software_fallback"
      )
    }).pipe(Effect.scoped))
})
