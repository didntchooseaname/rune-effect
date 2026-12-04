import { assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { TestHost } from "effect/ui/testing"
import { RuneLocator, RunePlay, RuneTest } from "@effect/ui-rune/testing"
import { Desktop } from "./Desktop.ts"

const status = RuneLocator.id("status")

layer(TestHost.layer(), { buildPerTest: true })("Desktop", (it) => {
  it.effect("opens the inspector window and closes it from its own close event", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Desktop, {})
      yield* play.click(RuneLocator.id("inspect"))
      yield* play.expect(RuneLocator.id("inspector")).toExist()
      yield* play.fire(RuneLocator.id("inspector"), "window", { window: "inspector", type: "focus", focused: true })
      yield* play.expectIgnored()
      yield* play.fire(RuneLocator.id("inspector"), "window", { window: "inspector", type: "close" })
      yield* play.expect(status).toHaveText("Inspector closed")
      yield* play.expect(RuneLocator.id("inspector")).toBeAbsent()
    }).pipe(Effect.scoped))

  it.effect("sends a notification and hears the tray and the notification centre", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Desktop, {})
      play.answer("notify", () => undefined)
      yield* play.click(RuneLocator.id("notify"))
      yield* play.expect(status).toHaveText("Notified")
      assert.deepInclude(play.calls, ["call", "notify", {
        id: "desktop",
        title: "Hello from Effect UI",
        body: "Notification 1",
        actions: [{ id: "inspector", label: "Open inspector" }]
      }])
      yield* play.hostEvent("tray", { tray: "desktop", type: "menu", item: "hello" })
      yield* play.expect(status).toHaveText("Picked hello")
      yield* play.hostEvent("notification", { id: "desktop", action: "inspector", info: {} })
      yield* play.expect(RuneLocator.id("inspector")).toExist()
    }).pipe(Effect.scoped))

  it.effect("reports a platform without notifications", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Desktop, {})
      yield* play.click(RuneLocator.id("notify"))
      yield* play.expect(status).toHaveText("Failed: Unsupported")
      play.answer("notify", () => RuneTest.failure("denied", "muted"))
      yield* play.click(RuneLocator.id("notify"))
      yield* play.expect(status).toHaveText("Failed: ServiceFailure")
    }).pipe(Effect.scoped))
})
