import { describe, expect, it } from "@effect/vitest"
import { Effect, Exit, Layer, Schema, Scope } from "effect"
import { Component, UiSchema } from "effect/ui"
import { Rune, RuneHost } from "../src/index.ts"
import { answer, events, props, tags } from "../src/internal/protocol.ts"
import { recording } from "../src/internal/transport.ts"
import { RuneTest } from "../src/testing/index.ts"

const Msg = UiSchema.TaggedEnum({ Pressed: {}, Typed: { value: Schema.String } })

const Counter = Rune.component({
  name: "Counter",
  model: Schema.Struct({ count: Schema.Number, text: Schema.String }),
  message: Msg
}).make({
  init: () => ({ count: 0, text: "" }),
  update: {
    Pressed: ($) => $.evolve({ count: (n) => n + 1 }),
    Typed: ($, message) => $.evolve({ text: () => message.value })
  },
  view: (h, model) =>
    h.col.style({ gap: 8, pad: 16 }).children(
      h.text.style({ id: "count", size: 20 }).children(String(model.count)),
      h.row.style({ id: "inc", fill: "accent", radius: 6 }).on("press", Msg.Pressed()).children(
        h.text("+")
      ),
      h.input.style({ id: "field" }).value(model.text).on("input", (p) => Msg.Typed({ value: p.value }))
    )
})

const settle = RuneTest.settle

describe("RuneHost", () => {
  it.effect("mounts a tree as operations and routes events to handlers", () =>
    Effect.gen(function*() {
      const rec = recording()
      yield* RuneHost.mountEffect(Counter, {}, { transport: rec.transport })
      yield* settle
      const created = rec.ops.filter((op) => op[0] === "create").map((op) => op[2])
      expect(created).toEqual([tags.col, tags.text, tags.row, tags.text, tags.input])
      expect(rec.ops.at(-1)?.[0]).toBe("commit")
      expect(rec.ops).toContainEqual(["prop", 1, props.gap, 8])
      const row = rec.ops.find((op) => op[0] === "create" && op[2] === tags.row)![1] as number
      expect(rec.ops).toContainEqual(["events", row, 1 << events.press])
      const count = rec.ops.find((op) => op[0] === "createText" && op[2] === "0")![1] as number

      rec.ops.length = 0
      expect(rec.send(row, "press")).toBe(answer.handled)
      yield* settle
      expect(rec.ops).toContainEqual(["setText", count, "1"])

    }).pipe(Effect.scoped))

  it.effect("re-sends a controlled value after an input event", () =>
    Effect.gen(function*() {
      const rec = recording()
      yield* RuneHost.mountEffect(Counter, {}, { transport: rec.transport })
      yield* settle
      const input = rec.ops.find((op) => op[0] === "create" && op[2] === tags.input)![1] as number
      rec.ops.length = 0
      rec.send(input, "input", { value: "hi" })
      yield* settle
      expect(rec.ops).toContainEqual(["prop", input, props.value, "hi"])
      expect(rec.send(999, "press")).toBe(0)
    }).pipe(Effect.scoped))

  it.effect("mount keeps the tree mounted while its Layer is alive", () =>
    Effect.gen(function*() {
      const rec = recording()
      const scope = yield* Scope.make()
      yield* Layer.buildWithScope(RuneHost.mount(Counter, {}, { transport: rec.transport }), scope)
      yield* settle
      const created = rec.ops.filter((op) => op[0] === "create").map((op) => op[1])
      expect(created).toHaveLength(5)
      yield* Scope.close(scope, Exit.void)
      yield* settle
      expect(rec.ops).toContainEqual(["remove", created[0]])
    }))

  it("hides nodes under a hidden ancestor and nodes off the tree", () => {
    const { host, root } = RuneHost.makeHost(recording().transport)
    const box = host.createElement("view", {})
    const label = host.createElement("text", {})
    host.insertBefore(root, box, undefined)
    host.insertBefore(box, label, undefined)
    expect(host.visible?.(label)).toBe(true)
    host.setProp(box, "hidden", true)
    expect(host.visible?.(label)).toBe(false)
    host.setProp(box, "hidden", false)
    host.remove(box)
    expect(host.visible?.(label)).toBe(false)
  })

  it.effect("keeps a bound child's Model while the view leaves it out and releases its nodes", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Shelf, {})
      yield* t.press("kept-add")
      yield* t.press("kept-add")
      expect(t.text("kept-count")).toBe("2")
      const removed = t.ops.length
      yield* t.press("toggle")
      expect(t.find("kept-count")).toBeUndefined()
      expect(t.ops.slice(removed)).toContainEqual(["remove", expect.any(Number)])
      yield* t.press("toggle")
      expect(t.text("kept-count")).toBe("2")
    }).pipe(Effect.scoped))
})

const KeptMessage = UiSchema.TaggedEnum({ PressedAdd: {} })

const Kept = Rune.component({ name: "Kept", model: Schema.Number, message: KeptMessage }).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, count) =>
    h.row.children(
      h.text.style({ id: "kept-count" }).children(String(count)),
      h.row.style({ id: "kept-add" }).on("press", KeptMessage.PressedAdd()).children(h.text("Add"))
    )
})

const ShelfMessage = UiSchema.TaggedEnum({ PressedToggle: {} })

const Shelf = Rune.component({
  name: "Shelf",
  model: Schema.Boolean,
  message: ShelfMessage,
  children: () => ({ kept: Component.child(Kept, { key: "kept" }) })
}).make({
  init: () => true,
  update: ($) => !$.model,
  view: (h, shown) =>
    h.col.children(
      h.row.style({ id: "toggle" }).on("press", ShelfMessage.PressedToggle()).children(h.text("Toggle")),
      shown && h.children.kept()
    )
})
