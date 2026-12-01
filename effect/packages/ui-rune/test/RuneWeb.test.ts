import { afterEach, describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "../src/index.ts"
import { answer, tags } from "../src/internal/protocol.ts"
import { installed } from "../src/internal/transport.ts"
import { RuneTest } from "../src/testing/index.ts"
import { RuneWeb } from "../src/web/index.ts"

type Call = readonly [name: string, ...args: ReadonlyArray<unknown>]

// Stands in for the wasm-bindgen module: records every export call.
const fakeModule = () => {
  const calls: Array<Call> = []
  let dispatch: ((id: number, event: string, payload: unknown) => number) | undefined
  const module = new Proxy({}, {
    get: (_, name) => (...args: ReadonlyArray<unknown>) => {
      calls.push([String(name), ...args])
      if (name === "effect_register") dispatch = args[0] as typeof dispatch
      if (name === "effect_measure") return Promise.resolve({ x: 1, y: 2, width: 3, height: 4 })
      if (name === "effect_paste") return Promise.resolve("pasted")
      return undefined
    }
  }) as RuneWeb.Module
  return { module, calls, send: (id: number, event: string, payload: unknown = {}) => dispatch?.(id, event, payload) }
}

const Msg = UiSchema.TaggedEnum({ Pressed: {} })

const Counter = Rune.component({ name: "Counter", model: Schema.Number, message: Msg }).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, count) =>
    h.col.children(
      h.text.style({ id: "count" }).children(String(count)),
      h.row.style({ id: "inc" }).on("press", Msg.Pressed()).children(h.text("+"))
    )
})

describe("RuneWeb", () => {
  afterEach(() => {
    delete (globalThis as { __rune?: unknown }).__rune
  })

  it.effect("maps the transport onto the module's exports", () =>
    Effect.gen(function*() {
      const { calls, module } = fakeModule()
      const t = RuneWeb.transport(module)
      t.create(1, 2)
      t.createText(2, "hi")
      t.prop(1, 3, "x")
      t.propNamed(1, "data", 4)
      t.insert(0, 1, -1)
      t.commit()
      t.scrollIntoView(1)
      t.announce("done", true)
      t.openUrl("https://effect.website")
      expect(yield* Effect.promise(() => t.measure(1))).toEqual({ x: 1, y: 2, width: 3, height: 4 })
      expect(yield* Effect.promise(() => t.paste())).toBe("pasted")
      expect(calls).toEqual([
        ["effect_create", 1, 2],
        ["effect_create_text", 2, "hi"],
        ["effect_prop", 1, 3, "x"],
        ["effect_prop_named", 1, "data", 4],
        ["effect_insert", 0, 1, -1],
        ["effect_commit"],
        ["effect_scroll_into_view", 1],
        ["effect_announce", "done", true],
        ["effect_open_url", "https://effect.website"],
        ["effect_measure", 1],
        ["effect_paste"]
      ])
    }))

  it("start runs the app's start and installs the transport for RuneHost", () => {
    const { calls, module } = fakeModule()
    const t = RuneWeb.start(module, { canvas: "app" })
    expect(calls).toEqual([["start", "app"]])
    expect(installed()).toBe(t)
  })

  it.effect("run starts Rune, mounts and routes presses back through the exports", () =>
    Effect.gen(function*() {
      const { calls, module, send } = fakeModule()
      yield* Effect.forkScoped(RuneWeb.run(Counter, {}, { module }))
      yield* RuneTest.settle
      expect(calls[0]).toEqual(["start", undefined])
      const created = calls.filter((c) => c[0] === "effect_create").map((c) => c[2])
      expect(created).toEqual([tags.col, tags.text, tags.row, tags.text])
      expect(calls.at(-1)).toEqual(["effect_commit"])
      const row = calls.find((c) => c[0] === "effect_create" && c[2] === tags.row)![1] as number
      const count = calls.find((c) => c[0] === "effect_create_text" && c[2] === "0")![1] as number

      calls.length = 0
      expect(send(row, "press")).toBe(answer.handled)
      yield* RuneTest.settle
      expect(calls).toContainEqual(["effect_set_text", count, "1"])
    }).pipe(Effect.scoped))
})
