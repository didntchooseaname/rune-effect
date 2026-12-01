import { RuneLocator, RunePlay, RuneScene } from "@effect/ui-rune/testing"
import { describe, it, layer } from "@effect/vitest"
import { Effect } from "effect"
import { TestHost } from "effect/ui/testing"
import { Counter } from "./Counter.ts"

const count = RuneLocator.role("status")
const name = RuneLocator.label("Name")
const button = (label: string) => RuneLocator.role("button", { name: label })

// A Scene drives the view: presses and typing reach `update` only through the view's handlers.
describe("Counter", () => {
  it.effect("counts presses and greets by name", () =>
    Effect.gen(function*() {
      const s = yield* RuneScene.make(Counter, {})
      s.click(button("+"))
        .click(button("+"))
        .click(button("−"))
        .expect(count).toHaveText("1")
        .click(button("Reset"))
        .expect(count).toHaveText("0")
        .type(name, "Ada")
        .expect(RuneLocator.id("greeting")).toHaveText("Hello, Ada!")
    }))
})

// A Play runs the Subscriptions and Commands too: window keys, the window's size, focus and measure.
layer(TestHost.layer(), { buildPerTest: true })("Counter in a window", (it) => {
  it.effect("answers its shortcuts, the window's size and the field's measure", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Counter, {})
      yield* play.pressKey("=")
      yield* play.pressKey("=")
      yield* play.expect(count).toHaveText("2")
      yield* play.pressKey("Escape")
      yield* play.expect(count).toHaveText("0")
      yield* play.resize(420, 320)
      play.setRect(name, { x: 0, y: 0, width: 220, height: 28 })
      yield* play.click("Edit name")
      yield* play.expect(name).toBeFocused()
      yield* play.expect(RuneLocator.id("info")).toHaveText("window 420x320, field 220")
    }))
})
