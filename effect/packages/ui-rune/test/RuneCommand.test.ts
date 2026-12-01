import { describe, expect, it } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneCommand, RuneHost, RuneSubscription } from "../src/index.ts"
import { answer } from "../src/internal/protocol.ts"
import { recording } from "../src/internal/transport.ts"
import { RuneTest } from "../src/testing/index.ts"

const settle = RuneTest.settle

const Msg = UiSchema.TaggedEnum({
  Saved: {},
  Copied: {},
  Pasted: { text: Schema.String },
  FocusName: {},
  Focused: { found: Schema.Boolean },
  Measured: { width: Schema.Number },
  Resized: { width: Schema.Number },
  Dark: { dark: Schema.Boolean }
})

const field = Rune.ref("field")

const App = Rune.component({
  name: "App",
  model: Schema.Struct({ log: Schema.Array(Schema.String) }),
  message: Msg
}).make({
  init: () => ({ log: [] }),
  update: {
    Saved: ($) => $.evolve({ log: (l) => [...l, "saved"] }),
    Copied: ($) =>
      $.run(
        RuneCommand.writeClipboard("hello"),
        RuneCommand.readClipboard({
          onSuccess: (text) => Msg.Pasted({ text: Option.getOrElse(text, () => "") }),
          onFailure: (error) => Msg.Pasted({ text: `failed: ${error.message}` })
        })
      ),
    Pasted: ($, m) => $.evolve({ log: (l) => [...l, `pasted:${m.text}`] }),
    FocusName: ($) =>
      $.run(
        RuneCommand.focus(field, (r) => Msg.Focused({ found: r.found })),
        RuneCommand.measure(field, (r) => Msg.Measured({ width: Option.match(r, { onNone: () => -1, onSome: (x) => x.width }) }))
      ),
    Focused: ($, m) => $.evolve({ log: (l) => [...l, `focused:${m.found}`] }),
    Measured: ($, m) => $.evolve({ log: (l) => [...l, `width:${m.width}`] }),
    Resized: ($, m) => $.evolve({ log: (l) => [...l, `resized:${m.width}`] }),
    Dark: ($, m) => $.evolve({ log: (l) => [...l, `dark:${m.dark}`] })
  },
  subscriptions: () => [
    RuneSubscription.shortcuts([{ key: "s", mod: true, message: Msg.Saved() }]),
    RuneSubscription.onResize((p) => Msg.Resized({ width: p.width })),
    RuneSubscription.onAppearance((p) => Msg.Dark({ dark: p.dark }))
  ],
  view: (h, model) =>
    h.col.children(
      h.text.style({ id: "log" }).children(model.log.join(" ")),
      h.input.style({ id: "field" }).ref(field)
    )
})

const lastText = (ops: ReadonlyArray<ReadonlyArray<unknown>>) =>
  ops.filter((op) => op[0] === "setText" || op[0] === "createText").map((op) => op[2] as string).at(-1)

describe("RuneCommand and RuneSubscription", () => {
  it.effect("routes window events to subscriptions and prevents matched shortcuts", () =>
    Effect.gen(function*() {
      const rec = recording()
      yield* RuneHost.mountEffect(App, {}, { transport: rec.transport })
      yield* settle
      const key = { key: "S", shift: false, ctrl: true, alt: false, meta: false, mod: true }
      expect(rec.emit("keydown", key)).toBe(answer.prevented)
      expect(rec.emit("keydown", { ...key, mod: false, ctrl: false })).toBe(0)
      rec.emit("resize", { width: 640, height: 480 })
      rec.emit("appearance", { dark: true })
      yield* settle
      expect(lastText(rec.ops)).toBe("saved resized:640 dark:true")
    }).pipe(Effect.scoped))

  it.effect("runs host commands against refs and the clipboard", () =>
    Effect.gen(function*() {
      const rec = recording()
      const root = yield* RuneHost.mountEffect(App, {}, { transport: rec.transport })
      yield* settle
      const input = rec.ops.find((op) => op[0] === "create" && op[2] === 6)![1] as number
      rec.setRect(input, { x: 0, y: 0, width: 120, height: 24 })
      root.send(Msg.FocusName())
      root.send(Msg.Copied())
      yield* settle
      expect(rec.ops).toContainEqual(["focus", input])
      expect(rec.ops).toContainEqual(["copy", "hello"])
      const log = lastText(rec.ops)!
      expect(log).toContain("focused:true")
      expect(log).toContain("width:120")
      expect(log).toContain("pasted:hello")
    }).pipe(Effect.scoped))

  it.effect("reports a clipboard that can't be read apart from an empty one", () =>
    Effect.gen(function*() {
      const rec = recording()
      const root = yield* RuneHost.mountEffect(App, {}, { transport: rec.transport })
      yield* settle
      rec.setClipboard({ failure: "the system refused" })
      root.send(Msg.Copied())
      yield* settle
      expect(lastText(rec.ops)).toBe("pasted:failed: the system refused")
    }).pipe(Effect.scoped))
})

const ScrollMsg = UiSchema.TaggedEnum({ Jump: {}, Jumped: { found: Schema.Boolean } })
const list = Rune.ref("list")

const Scroller = Rune.component({ name: "Scroller", model: Schema.Boolean, message: ScrollMsg }).make({
  init: () => false,
  update: {
    Jump: ($) => $.run(RuneCommand.scrollTo(list, { x: 0, y: 40 }, (r) => ScrollMsg.Jumped({ found: r.found }))),
    Jumped: (_, m) => m.found
  },
  view: (h, found) =>
    h.col.children(
      h.scroll.style({ id: "list" }).ref(list),
      h.text.style({ id: "found" }).children(String(found))
    )
})

describe("RuneCommand.scrollTo", () => {
  it.effect("asks the host to scroll the referenced viewport", () =>
    Effect.gen(function*() {
      const rec = recording()
      const root = yield* RuneHost.mountEffect(Scroller, {}, { transport: rec.transport })
      yield* settle
      const scroll = rec.ops.find((op) => op[0] === "create" && op[2] === 3)![1] as number
      root.send(ScrollMsg.Jump())
      yield* settle
      expect(rec.ops).toContainEqual(["scrollTo", scroll, 0, 40, false])
      expect(lastText(rec.ops)).toBe("true")
    }).pipe(Effect.scoped))
})
