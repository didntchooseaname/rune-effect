import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneCommand, RuneKeymap } from "../src/index.ts"
import { answer, calls, events, props } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Heard = UiSchema.TaggedEnum({
  Held: { phase: Schema.String },
  Pressing: { on: Schema.Boolean },
  Touched: { phase: Schema.String },
  Landed: { token: Schema.Number },
  Snapped: { id: Schema.String },
  Acted: { name: Schema.String },
  Bind: {},
  Send: {},
  Forward: {},
  Anchor: {},
  Answered: { value: Schema.String }
})

const pager = Rune.ref("pager")

const Gestures = Rune.component({ name: "Gestures", model: Schema.Array(Schema.String), message: Heard }).make({
  init: () => [],
  update: {
    Held: ($, m) => [...$.model, `long:${m.phase}`],
    Pressing: ($, m) => [...$.model, `pressing:${m.on}`],
    Touched: ($, m) => [...$.model, `touch:${m.phase}`],
    Landed: ($, m) => [...$.model, `done:${m.token}`],
    Snapped: ($, m) => [...$.model, `snap:${m.id}`],
    Acted: ($, m) => [...$.model, `action:${m.name}`],
    Bind: ($) =>
      $.run(
        RuneKeymap.set([{ keys: "mod+k mod+s, f2", action: "save", when: "editor" }, { keys: "f3" }], {
          chordTimeout: 800,
          onSuccess: (labels) => Heard.Answered({ value: `label:${labels.save ?? "none"}` }),
          onFailure: (e) => Heard.Answered({ value: e._tag })
        })
      ),
    Send: ($) => $.run(RuneKeymap.dispatch("save", { window: "main" })),
    Forward: ($) => $.run(RuneCommand.act(pager, { _tag: "forwardWheel" }, (r) => Heard.Answered({ value: `forward:${r.found}` }))),
    Anchor: ($) =>
      $.run(
        RuneCommand.act(pager, { _tag: "scrollToAnchor", key: "row-2", offset: -8 }, (r) => Heard.Answered({ value: `anchor:${r.found}` }))
      ),
    Answered: ($, m) => [...$.model, m.value]
  },
  view: (h, log) =>
    h.col.style({ id: "root", overlayTarget: "popovers", keyActions: ["save"] })
      .on("action", (p) => Heard.Acted({ name: `${p.name}${p.keymap === true ? ":keymap" : ""}` }))
      .children(
        h.view.style({
          id: "hold",
          longPressDelay: 0.4,
          longPressDrag: true,
          clickSlop: 6,
          keyContext: { mode: "insert", editor: true },
          focusRing: { width: 2, always: true }
        })
          .on("longpress", (p) => Heard.Held({ phase: p.phase }))
          .on("pressing", (p) => Heard.Pressing({ on: p.pressing }))
          .on("touch", (p) => Heard.Touched({ phase: p.phase }))
          .on("animcomplete", (p) => Heard.Landed({ token: p.token }))
          .on("magnify", (p) => Heard.Answered({ value: p.smart === true ? "smart" : `pinch:${p.delta}` }))
          .on("rotate", (p) => Heard.Answered({ value: `turn:${p.degrees}` })),
        h.scroll.style({ id: "pager", h: 100, scrollSnap: "y mandatory", scrollPadding: [8, 0, 8, 0], stickBottomStopAt: { id: "page", offset: 12 } })
          .ref(pager)
          .on("scrollsnap", (p) => Heard.Snapped({ id: p.id ?? "none" }))
          .children(
            h.view.style({
              id: "page",
              h: 100,
              scrollSnapAlign: ["start", "center"],
              scrollSnapStop: "always",
              scrollSnapMargin: 4,
              exitDelay: 0.2,
              transitionOpacityMotion: ["ease-out:0.14:done=1", "ease-in:0.1"],
              childExitOpacityMotion: "ease-in:0.1"
            })
          ),
        h.view.style({ id: "menu", portal: "popovers", escapeBand: "popover", focusWithinRing: { width: 2, except: ["clear"], always: true } }),
        h.text.style({ id: "copy", selectable: true, freezeWhileSelected: true }).children("1234"),
        h.input.style({ id: "field", noWrapRanges: [[0, 4]] }),
        h.view.style({ id: "drag", dragFiles: ["/tmp/a.txt", { name: "b.txt", bytes: new Uint8Array([104, 105]), mime: "text/plain" }] }),
        h.view.style({ id: "link", dragUrl: { url: "https://example.com/docs", title: "Docs" } }),
        h.row.style({ id: "bind" }).on("press", Heard.Bind()),
        h.row.style({ id: "send" }).on("press", Heard.Send()),
        h.row.style({ id: "forward" }).on("press", Heard.Forward()),
        h.row.style({ id: "anchor" }).on("press", Heard.Anchor()),
        h.text.style({ id: "log" }).children(log.join(" "))
      )
})

describe("presses, touches, keymaps, motion and snapping", () => {
  it.effect("sends the new props", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gestures, {})
      expect(t.prop("hold", "longPressDelay")).toBe(0.4)
      expect(t.prop("hold", "keyContext")).toEqual({ mode: "insert", editor: true })
      expect(t.prop("root", "keyActions")).toEqual(["save"])
      expect(t.prop("pager", "scrollSnap")).toBe("y mandatory")
      expect(t.prop("pager", "stickBottomStopAt")).toEqual({ id: "page", offset: 12 })
      expect(t.prop("page", "transitionOpacityMotion")).toEqual(["ease-out:0.14:done=1", "ease-in:0.1"])
      expect(t.prop("menu", "portal")).toBe("popovers")
      expect(t.prop("menu", "focusWithinRing")).toEqual({ width: 2, except: ["clear"], always: true })
      expect(t.prop("field", "noWrapRanges")).toEqual([[0, 4]])
      expect(t.prop("drag", "dragFiles")).toEqual(["/tmp/a.txt", { name: "b.txt", bytes: new Uint8Array([104, 105]), mime: "text/plain" }])
      expect(t.prop("link", "dragUrl")).toEqual({ url: "https://example.com/docs", title: "Docs" })
      expect(Object.keys(events)).toEqual(expect.arrayContaining(["longpress", "pressing", "touch", "animcomplete", "scrollsnap", "magnify", "rotate"]))
      expect(Object.keys(events).length).toBeLessThanOrEqual(53)
      expect(props.escapeBand).toBeGreaterThan(props.lineLayouts)
      expect(calls.keymapDispatch).toBe(calls.keymap + 1)
    }).pipe(Effect.scoped))

  it.effect("routes long presses, pressed state, touches, finished curves and snaps", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gestures, {})
      const hold = t.find("hold")!
      yield* t.emitTo(hold, "pressing", { pressing: true })
      yield* t.emitTo(hold, "longpress", { phase: "press", x: 4, y: 4, width: 10, height: 10, windowX: 4, windowY: 4, pressing: true, pointerType: "pen", pointerId: 2, pressure: 0.5 })
      yield* t.emitTo(hold, "longpress", { phase: "move", x: 6, y: 4, width: 10, height: 10, dx: 2, dy: 0, rtl: false })
      yield* t.emitTo(hold, "touch", { phase: "started", touchId: 1, x: 1, y: 1, width: 10, height: 10, startX: 1, startY: 1, windowX: 1, windowY: 1, time: 0, pointerType: "touch", pointerId: 1 })
      yield* t.emitTo(hold, "animcomplete", { token: 1, finished: true })
      yield* t.emitTo(t.find("pager")!, "scrollsnap", { id: "page" })
      yield* t.emitTo(t.find("pager")!, "scrollsnap", { id: null })
      yield* t.emitTo(hold, "magnify", { delta: 0.25, x: 1, y: 1, phase: "began", cancelled: false, wheel: false })
      yield* t.emitTo(hold, "magnify", { smart: true, x: 1, y: 1 })
      yield* t.emitTo(hold, "rotate", { degrees: 15, x: 1, y: 1, phase: "moved", cancelled: false })
      expect(t.text("log")).toBe(
        "pressing:true long:press long:move touch:started done:1 snap:page snap:none pinch:0.25 smart turn:15"
      )
    }).pipe(Effect.scoped))

  it.effect("hears keymap actions as action events and answers them", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gestures, {})
      const bits = yield* t.emitTo(t.find("root")!, "action", { name: "save", keymap: true })
      expect(bits & answer.handled).toBe(answer.handled)
      expect(t.text("log")).toBe("action:save:keymap")
    }).pipe(Effect.scoped))

  it.effect("installs a keymap and sends actions through the host", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gestures, {})
      t.answer("keymap", () => ({ labels: { save: "Ctrl+K Ctrl+S" } }))
      t.answer("keymapDispatch", () => undefined)
      yield* t.press("bind")
      yield* t.press("send")
      expect(t.text("log")).toBe("label:Ctrl+K Ctrl+S")
      expect(t.serviceCalls()).toContainEqual([
        "keymap",
        {
          bindings: [{ keys: "mod+k mod+s, f2", action: "save", when: "editor" }, { keys: "f3" }],
          chordTimeout: 800,
          window: "main"
        }
      ])
      expect(t.serviceCalls()).toContainEqual(["keymapDispatch", { action: "save", window: "main" }])
    }).pipe(Effect.scoped))

  it.effect("asks for the wheel and anchor acts", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gestures, {})
      yield* t.press("forward")
      yield* t.press("anchor")
      expect(t.text("log")).toBe("forward:true anchor:true")
      expect(t.ops.filter((op) => op[0] === "act")).toEqual([
        ["act", t.find("pager"), "forwardWheel", { _tag: "forwardWheel" }],
        ["act", t.find("pager"), "scrollToAnchor", { _tag: "scrollToAnchor", key: "row-2", offset: -8 }]
      ])
    }).pipe(Effect.scoped))
})
