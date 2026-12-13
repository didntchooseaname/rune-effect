import { describe, expect, it, layer } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import {
  Rune,
  RuneClipboard,
  RuneDialog,
  RuneHost,
  RuneMenu,
  RuneNotification,
  RuneSystem,
  RuneTray,
  RuneWindow
} from "../src/index.ts"
import { answer, events, props, tags } from "../src/internal/protocol.ts"
import { recording } from "../src/internal/transport.ts"
import { RuneLocator, RunePlay, RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({
  Notify: {},
  Open: {},
  Copy: {},
  Menu: {},
  Got: { text: Schema.String }
})
type Msg = typeof Msg.Type

const items: ReadonlyArray<RuneMenu.MenuItem<Msg>> = [
  { id: "a", label: "Alpha", message: Msg.Got({ text: "alpha" }) },
  { separator: true },
  { label: "More", items: [{ label: "Beta", message: Msg.Got({ text: "beta" }) }] }
]

const failed = (e: RuneSystem.ServiceError) => Msg.Got({ text: `${e._tag}:${e.service}` })

const App = Rune.component({
  name: "App",
  model: Schema.Struct({ log: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: () => ({ log: [] }),
  update: {
    Notify: ($) =>
      $.run(RuneNotification.send({ id: "n", title: "Hi" }, { onSuccess: () => Msg.Got({ text: "sent" }), onFailure: failed })),
    Open: ($) =>
      $.run(
        RuneDialog.openFile({ filters: [{ name: "Text", extensions: ["txt"] }] }, {
          onSuccess: (path) => Msg.Got({ text: Option.getOrElse(path, () => "cancelled") }),
          onFailure: failed
        })
      ),
    Copy: ($) =>
      $.run(
        RuneClipboard.write({ text: "t", html: "<b>t</b>" }),
        RuneClipboard.read({ onSuccess: (c) => Msg.Got({ text: `${c.text}|${c.html}` }), onFailure: failed })
      ),
    Menu: ($) => $.run(RuneMenu.popup(items, { at: { x: 4, y: 8 } })),
    Got: ($, { text }) => $.evolve({ log: (l) => [...l, text] })
  },
  subscriptions: () => [
    RuneTray.item({ id: "status", title: "App", menu: items, onActivate: Msg.Got({ text: "activated" }) }),
    RuneMenu.menuBar([{ title: "File", items }]),
    RuneNotification.onResponse((r) => Msg.Got({ text: `response:${r.id}:${r.action ?? r.reply ?? ""}` })),
    RuneSystem.onPower((p) => Msg.Got({ text: `power:${p.type}` }))
  ],
  view: (h, model) => h.text.style({ id: "log" }).children(model.log.join(" "))
})

describe("host services", () => {
  it.effect("fail with Unsupported where the host has no service", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.root.send(Msg.Notify())
      yield* t.settle
      expect(t.text("log")).toBe("Unsupported:notify")
      expect(t.serviceCalls()).toContainEqual(["notify", { id: "n", title: "Hi" }])
    }).pipe(Effect.scoped))

  it.effect("answer with values, typed failures and the system's own events", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      t.answer("notify", () => undefined)
      t.answer("openFile", (args) => args.filters[0].extensions[0] === "txt" ? "/tmp/a.txt" : null)
      let clipboard: any = {}
      t.answer("clipboardWrite", (content) => void (clipboard = content))
      t.answer("clipboardRead", () => ({ ...clipboard, files: [], types: ["text/plain"] }))
      t.answer("popupMenu", (args) => args.items[2].items[0].id)
      for (const m of [Msg.Notify(), Msg.Open(), Msg.Copy(), Msg.Menu()]) {
        t.root.send(m)
        yield* t.settle
      }
      yield* t.emit("tray", { tray: "status", type: "menu", item: "a" })
      yield* t.emit("tray", { tray: "other", type: "activate" })
      yield* t.emit("tray", { tray: "status", type: "activate" })
      yield* t.emit("menu", { menu: "app", item: "2/0" })
      yield* t.emit("notification", { id: "n", action: "open", info: {} })
      yield* t.emit("power", { type: "sleep" })
      expect(t.text("log")).toBe(
        "sent /tmp/a.txt t|<b>t</b> beta alpha activated beta response:n:open power:sleep"
      )
      t.answer("notify", () => RuneTest.failure("denied", "muted"))
      t.root.send(Msg.Notify())
      yield* t.settle
      expect(t.text("log")).toContain("ServiceFailure:notify")
    }).pipe(Effect.scoped))

  it.effect("show the tray item and the menu bar while subscribed", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(App, {})
      const calls = t.serviceCalls()
      expect(calls).toContainEqual([
        "tray",
        expect.objectContaining({ id: "status", title: "App", menu: RuneMenu.describe(items) })
      ])
      expect(calls.find(([name]) => name === "appMenu")?.[1]).toEqual({
        menus: [{ title: "File", items: RuneMenu.describe(items) }]
      })
    }).pipe(Effect.scoped))
})

const WMsg = UiSchema.TaggedEnum({ Event: { text: Schema.String }, Close: {} })

const Inspector = Rune.component({
  name: "Inspector",
  model: Schema.Array(Schema.String),
  message: WMsg
}).make({
  init: () => [],
  update: {
    Event: ($, { text }) => [...$.model, text],
    Close: ($) => $.run(RuneWindow.close("inspector"))
  },
  subscriptions: () => [RuneWindow.onEvent((e) => WMsg.Event({ text: `${e.window}:${e.type}` }))],
  view: (h, log) => h.text.style({ id: "events" }).children(log.join(" "))
})

describe("windows", () => {
  it.effect("mount a root in a window of its own that hears its own events", () =>
    Effect.gen(function*() {
      const rec = recording()
      yield* RuneHost.mountEffect(App, {}, { transport: rec.transport })
      yield* RuneHost.mountWindowEffect(Inspector, {}, { transport: rec.transport, window: { key: "inspector", title: "Inspector", width: 300 } })
      yield* RuneTest.settle
      const created = rec.ops.find((op) => op[0] === "create" && op[2] === tags.window)
      const node = created![1] as number
      expect(rec.ops).toContainEqual(["prop", node, props.id, "inspector"])
      expect(rec.ops).toContainEqual(["prop", node, props.window, { title: "Inspector", width: 300 }])
      expect(rec.ops).toContainEqual(["events", node, 1 << events.window])
      expect(rec.ops).toContainEqual(["insert", 0, node, -1])
      const ids = new Set(rec.ops.filter((op) => op[0] === "create" || op[0] === "createText").map((op) => op[1]))
      expect(ids.size).toBe(rec.ops.filter((op) => op[0] === "create" || op[0] === "createText").length)
      rec.send(node, "window", { window: "inspector", type: "focus", focused: true })
      rec.emit("window", { window: "main", type: "focus", focused: false })
      yield* RuneTest.settle
      const texts = rec.ops.filter((op) => op[0] === "setText" || op[0] === "createText").map((op) => op[2])
      expect(texts).toContain("inspector:focus")
      expect(texts).not.toContain("inspector:focus main:focus")
      yield* RuneTest.settle
      expect(rec.send(node, "window", { window: "inspector", type: "closerequest" }) & answer.prevented).toBe(answer.prevented)
    }).pipe(Effect.scoped))

})

layer(TestHost.layer(), { buildPerTest: true })("window elements", (it) => {
  it.effect("ask the host to close a window by its id", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(
        Rune.component({ name: "W", model: Schema.String, message: WMsg }).make({
          init: () => "",
          update: { Event: (_, { text }) => text, Close: ($) => $.run(RuneWindow.close("tool")) },
          view: (h, last) =>
            h.col.children(
              h.text.style({ id: "last" }).children(last),
              h.row.style({ id: "close", role: "button" }).on("press", WMsg.Close()).children(h.text.children("Close")),
              h.window
                .style({ id: "tool", window: { title: "Tool", alwaysOnTop: true } })
                .on("window", (e) => WMsg.Event({ text: e.type }))
                .children(h.text.children("inside"))
            )
        }),
        {}
      )
      yield* play.expect(RuneLocator.id("tool")).toExist()
      play.answer("windowClose", () => undefined)
      yield* play.click(RuneLocator.id("close"))
      expect(play.calls).toContainEqual(["call", "windowClose", { window: "tool" }])
      yield* play.hostEvent("window", { window: "main", type: "focus", focused: true })
      yield* play.expectIgnored()
    }).pipe(Effect.scoped))
})
