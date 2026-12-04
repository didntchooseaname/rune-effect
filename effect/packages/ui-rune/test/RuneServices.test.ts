import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import {
  Rune,
  RuneClipboard,
  RuneCredentials,
  RuneMenu,
  RunePrint,
  RuneSearch,
  RuneShortcut,
  RuneSystem,
  RuneWindow
} from "../src/index.ts"
import { answer } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  Read: {},
  Print: {},
  Index: {},
  Haptic: {},
  Format: {},
  Owner: {},
  Icon: {},
  Jump: {},
  Secret: {},
  Resolve: {},
  Attention: {},
  Shape: {},
  Got: { text: Schema.String }
})
type Msg = typeof Msg.Type

const got = (text: string) => Msg.Got({ text })
const failed = (e: RuneSystem.ServiceError) => got(`${e._tag}:${e.service}`)
const scaling = "org.gnome.desktop.interface\ntext-scaling-factor"

const App = Rune.component({
  name: "Services",
  model: Schema.Struct({ log: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: () => ({ log: [] }),
  update: {
    Read: ($) =>
      $.run(RuneCredentials.read("com.example.api", {
        onSuccess: (found) =>
          got(Option.match(found, { onNone: () => "none", onSome: (c) => `${c.account}:${c.text ?? ""}:${c.secret.length}` })),
        onFailure: failed
      })),
    Print: ($) => $.run(RunePrint.print({ html: "<p>Hi</p>" }, { paper: "a4", margin: 24 }, { onSuccess: got, onFailure: failed })),
    Index: ($) => $.run(RuneSearch.index([{ id: "n1", title: "Note" }], { onSuccess: () => got("indexed"), onFailure: failed })),
    Haptic: ($) => $.run(RuneSystem.haptic("selection", { onSuccess: () => got("played"), onFailure: failed })),
    Format: ($) =>
      $.run(RuneClipboard.readFormat("application/x-test", {
        onSuccess: (bytes) => got(Option.match(bytes, { onNone: () => "none", onSome: (b) => b.join(",") })),
        onFailure: failed
      })),
    Owner: ($) =>
      $.run(RuneShortcut.owner("mod+k", {
        onSuccess: (who) => got(`owner:${Option.getOrElse(who, () => "nobody")}`),
        onFailure: failed
      })),
    Icon: ($) => $.run(RuneSystem.setAppIcon("bundle")),
    Jump: ($) => $.run(RuneSystem.setJumpList({ tasks: [{ title: "New window", argument: "--new" }] })),
    Secret: ($) => $.run(RuneClipboard.writeSecret("hunter2", 30_000)),
    Resolve: ($) => $.run(RuneMenu.resolveFieldMenu("copy")),
    Attention: ($) => $.run(RuneWindow.requestAttention("main", true)),
    Shape: ($) => $.run(RuneWindow.update("main", { aspectRatio: [16, 9], documentEdited: true })),
    Got: ($, { text }) => $.evolve({ log: (l) => [...l, text] })
  },
  subscriptions: () => [
    RuneShortcut.global({
      id: "talk",
      accelerator: "mod+shift+t",
      description: "Talk",
      onPress: got("down"),
      onRelease: got("up"),
      onFailure: failed
    }),
    RuneSystem.onDesktopSetting("org.gnome.desktop.interface", "text-scaling-factor", (s) => got(`scale:${s.value}`)),
    RuneSystem.onQuitRequest(() => got("quit?")),
    RuneSystem.onMemoryWarning(() => got("low memory")),
    RuneSearch.onOpen((o) => got(`opened:${o.id}`)),
    RuneMenu.onFieldMenu((m) => got(`menu:${m.field}:${m.items.length}`))
  ],
  view: (h, model) => h.text.style({ id: "log" }).children(model.log.join(" "))
})

describe("system services", () => {
  it.effect("hold a global shortcut while subscribed and hear why the host won't", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      expect(t.serviceCalls()).toContainEqual([
        "shortcutRegister",
        expect.objectContaining({ id: "talk", accelerator: "mod+shift+t", description: "Talk", hold: true })
      ])
      expect(t.text("log")).toBe("Unsupported:shortcutRegister")
      yield* t.emit("shortcut", { id: "talk", phase: "pressed" })
      yield* t.emit("shortcut", { id: "other", phase: "pressed" })
      yield* t.emit("shortcut", { id: "talk", phase: "released" })
      yield* t.emit("shortcut", { id: "talk", phase: "failed", error: "denied", message: "taken" })
      expect(t.text("log")).toBe("Unsupported:shortcutRegister down up ServiceFailure:shortcutRegister")
    }).pipe(Effect.scoped))

  it.effect("hear desktop settings, quit requests, search results, memory warnings and field menus", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      expect(t.serviceCalls()).toContainEqual([
        "desktopSetting",
        { id: scaling, namespace: "org.gnome.desktop.interface", key: "text-scaling-factor" }
      ])
      yield* t.emit("desktopsetting", { id: scaling, namespace: "org.gnome.desktop.interface", key: "text-scaling-factor", value: 1.25 })
      yield* t.emit("desktopsetting", { id: "other\nkey", namespace: "other", key: "key", value: true })
      expect((yield* t.emit("quitrequest", {})) & answer.prevented).toBe(answer.prevented)
      yield* t.emit("spotlight", { id: "n1" })
      yield* t.emit("memorywarning", {})
      const menu = yield* t.emit("fieldmenu", { items: [{ id: "copy", label: "Copy" }], x: 4, y: 8, field: "name" })
      expect(menu & answer.prevented).toBe(answer.prevented)
      expect(t.text("log")).toBe("Unsupported:shortcutRegister scale:1.25 quit? opened:n1 low memory menu:name:1")
    }).pipe(Effect.scoped))

  it.effect("ask the host for credentials, printing, search, haptics and the rest", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      yield* t.settle
      t.answer("credentialRead", ({ service }) =>
        service === "com.example.api" ? { account: "me", secret: new Uint8Array([1, 2]), text: "hi" } : null)
      t.answer("print", (job) =>
        job.html === "<p>Hi</p>" && job.paper === "a4" && job.margin === 24 ? "submitted" : RuneTest.failure("failed", "bad job"))
      t.answer("searchIndex", () => undefined)
      t.answer("clipboardReadFormat", ({ mime }) => mime === "application/x-test" ? new Uint8Array([1, 2, 3]) : null)
      t.answer("shortcutOwner", () => "Spotlight")
      const messages = [
        Msg.Read(),
        Msg.Print(),
        Msg.Index(),
        Msg.Haptic(),
        Msg.Format(),
        Msg.Owner(),
        Msg.Icon(),
        Msg.Jump(),
        Msg.Secret(),
        Msg.Resolve(),
        Msg.Attention(),
        Msg.Shape()
      ]
      for (const m of messages) {
        t.root.send(m)
        yield* t.settle
      }
      expect(t.text("log")).toBe(
        "Unsupported:shortcutRegister me:hi:2 submitted indexed Unsupported:haptic 1,2,3 owner:Spotlight"
      )
      const calls = t.serviceCalls()
      expect(calls).toContainEqual(["appIcon", { bundle: true }])
      expect(calls).toContainEqual(["jumpList", { tasks: [{ title: "New window", argument: "--new" }] }])
      expect(calls).toContainEqual(["clipboardWrite", { text: "hunter2", secret: 30000 }])
      expect(calls).toContainEqual(["fieldMenuResolve", { id: "copy" }])
      expect(calls).toContainEqual(["windowAttention", { window: "main", on: true }])
      expect(calls).toContainEqual(["windowUpdate", { aspectRatio: [16, 9], documentEdited: true, window: "main", center: false }])
    }).pipe(Effect.scoped))

  it("flattens print options for the host", () => {
    const margins = { top: 1, right: 2, bottom: 3, left: 4 }
    expect(RunePrint.wire({ pages: [] }, { paper: { width: 300, height: 400 }, margin: margins, copies: 2 })).toEqual({
      pages: [],
      paperWidth: 300,
      paperHeight: 400,
      margins,
      copies: 2
    })
    expect(RunePrint.wire({ html: "x" })).toEqual({ html: "x" })
  })
})
