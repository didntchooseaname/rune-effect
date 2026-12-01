import {
  Context,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Queue,
  Schedule,
  Schema,
  Semaphore,
  Stream,
  TxRef
} from "effect"
import { Component, UiSchema } from "effect/ui"
import { Locator, TestHost } from "effect/ui/testing"

interface Row {
  readonly name: string
  readonly ok: boolean
  readonly detail: string
  readonly ms: number
}

const state = { results: [] as Array<Row>, done: false, fatal: undefined as string | undefined }
;(globalThis as any).__smoke = state

const check = Effect.fnUntraced(function*<A>(name: string, expected: A, effect: Effect.Effect<A, unknown>) {
  const start = performance.now()
  const exit = yield* Effect.exit(effect)
  const ms = performance.now() - start
  if (Exit.isSuccess(exit)) {
    const got = JSON.stringify(exit.value)
    const want = JSON.stringify(expected)
    state.results.push({ name, ok: got === want, detail: got === want ? got : `expected ${want}, got ${got}`, ms })
  } else {
    state.results.push({ name, ok: false, detail: String(exit.cause), ms })
  }
})

class Greeter extends Context.Service<Greeter, { readonly greet: (name: string) => string }>()("smoke/Greeter") {}
const GreeterLive = Layer.succeed(Greeter, { greet: (name) => `hello ${name}` })

const CounterMessage = UiSchema.TaggedEnum({ ClickedIncrement: {} })
const Counter = Component.define({ name: "Counter", model: Schema.Number, message: CounterMessage }).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, count) => h.el("button").on("click", CounterMessage.ClickedIncrement()).children(String(count))
})

const Person = Schema.Struct({ name: Schema.String, age: Schema.Finite })

const suite = Effect.gen(function*() {
  yield* check("Effect.gen", 3, Effect.gen(function*() {
    const a = yield* Effect.succeed(1)
    const b = yield* Effect.sync(() => 2)
    return a + b
  }))

  yield* check("typed errors + catch", "recovered: nope", Effect.fail("nope").pipe(
    Effect.catch((e) => Effect.succeed(`recovered: ${e}`))
  ))

  yield* check("sleep on the host clock", "slept", Effect.sleep(Duration.millis(250)).pipe(Effect.as("slept")))

  yield* check("fibers: fork + join", 42, Effect.gen(function*() {
    const fiber = yield* Effect.forkChild(Effect.sleep("10 millis").pipe(Effect.as(42)))
    return yield* Fiber.join(fiber)
  }))

  yield* check("interruption runs finalizers", ["finalized", "interrupted"], Effect.gen(function*() {
    const log: Array<string> = []
    const fiber = yield* Effect.forkChild(
      Effect.never.pipe(Effect.ensuring(Effect.sync(() => log.push("finalized"))))
    )
    yield* Effect.sleep("1 millis")
    yield* Fiber.interrupt(fiber)
    log.push("interrupted")
    return log
  }))

  yield* check("Effect.all concurrent", [1, 2, 3], Effect.all(
    [1, 2, 3].map((n) => Effect.sleep(Duration.millis(30 - n * 10)).pipe(Effect.as(n))),
    { concurrency: "unbounded" }
  ))

  yield* check("race picks the faster", "fast", Effect.race(
    Effect.sleep("50 millis").pipe(Effect.as("slow")),
    Effect.sleep("5 millis").pipe(Effect.as("fast"))
  ))

  yield* check("timeout fails slow work", "timed out", Effect.sleep("1 second").pipe(
    Effect.timeout("10 millis"),
    Effect.as("finished"),
    Effect.catch(() => Effect.succeed("timed out"))
  ))

  yield* check("Schedule: retry with recurs", 3, Effect.gen(function*() {
    let attempts = 0
    yield* Effect.suspend(() => ++attempts < 3 ? Effect.fail("again") : Effect.succeed(attempts)).pipe(
      Effect.retry(Schedule.recurs(5))
    )
    return attempts
  }))

  yield* check("Schedule: repeat spaced", 4, Effect.gen(function*() {
    let n = 0
    yield* Effect.sync(() => n++).pipe(Effect.repeat(Schedule.max([Schedule.spaced("20 millis"), Schedule.recurs(3)])))
    return n
  }))

  yield* check("Stream pipeline", [[0, 4], [16, 36], [64]], Stream.range(0, 9).pipe(
    Stream.filter((n) => n % 2 === 0),
    Stream.mapEffect((n) => Effect.succeed(n * n)),
    Stream.grouped(2),
    Stream.runCollect
  ))

  yield* check("Schema decode", { name: "Ada", age: 36 }, Schema.decodeUnknownEffect(Person)({ name: "Ada", age: 36 }))

  yield* check("Schema decode failure", "failed", Schema.decodeUnknownEffect(Person)({ name: 1 }).pipe(
    Effect.as("decoded"),
    Effect.catch(() => Effect.succeed("failed"))
  ))

  yield* check("Layer + Context.Service", "hello rune", Effect.gen(function*() {
    const greeter = yield* Greeter
    return greeter.greet("rune")
  }).pipe(Effect.provide(GreeterLive)))

  yield* check("Queue producer/consumer", [1, 2, 3], Effect.gen(function*() {
    const q = yield* Queue.bounded<number>(1)
    yield* Effect.forkChild(Effect.forEach([1, 2, 3], (n) => Queue.offer(q, n)))
    return [yield* Queue.take(q), yield* Queue.take(q), yield* Queue.take(q)]
  }))

  yield* check("Deferred hand-off", "done", Effect.gen(function*() {
    const d = yield* Deferred.make<string>()
    yield* Effect.forkChild(Effect.sleep("5 millis").pipe(Effect.andThen(Deferred.succeed(d, "done"))))
    return yield* Deferred.await(d)
  }))

  yield* check("Semaphore bounds concurrency", 2, Effect.gen(function*() {
    const sem = yield* Semaphore.make(2)
    let running = 0
    let peak = 0
    yield* Effect.forEach([1, 2, 3, 4, 5], () =>
      Semaphore.withPermits(sem, 1)(Effect.gen(function*() {
        running++
        peak = Math.max(peak, running)
        yield* Effect.sleep("5 millis")
        running--
      })), { concurrency: "unbounded" })
    return peak
  }))

  yield* check("STM: TxRef transaction", 30, Effect.gen(function*() {
    const a = yield* TxRef.make(10)
    const b = yield* TxRef.make(20)
    return yield* Effect.tx(Effect.gen(function*() {
      const x = yield* TxRef.get(a)
      const y = yield* TxRef.get(b)
      yield* TxRef.set(a, 0)
      return x + y
    }))
  }))

  yield* check("text encoding (Schema/Encoding module load)", 5, Effect.sync(() => new TextEncoder().encode("héllo").length - 1))

  // Engines built without the `intl` feature have no Intl.
  if (typeof Intl !== "undefined") {
    yield* check("DateTime: zoned across a DST gap", [
      "2024-03-10T01:59:59.000-05:00[America/New_York]",
      "2024-03-10T03:00:00.000-04:00[America/New_York]",
      "Mar 10, 2024, 3:00:00 AM EDT"
    ], Effect.sync(() => {
      const before = DateTime.makeZonedUnsafe("2024-03-10T06:59:59Z", { timeZone: "America/New_York" })
      const after = DateTime.add(before, { seconds: 1 })
      return [
        DateTime.formatIsoZoned(before),
        DateTime.formatIsoZoned(after),
        DateTime.format(after, { locale: "en-US", dateStyle: "medium", timeStyle: "long" })
      ]
    }))

    yield* check("DateTime: ambiguous wall time in a DST overlap", [
      "2024-10-27T02:30:00.000+02:00[Europe/Paris]",
      "2024-10-27T02:30:00.000+01:00[Europe/Paris]",
      "2024-03-31T03:30:00.000+02:00[Europe/Paris]",
      "27.10.24, 02:30:00 Mitteleuropäische Sommerzeit"
    ], Effect.sync(() => {
      const wall = { year: 2024, month: 10, day: 27, hour: 2, minute: 30 }
      const earlier = DateTime.makeZonedUnsafe(wall, { timeZone: "Europe/Paris", adjustForTimeZone: true })
      const later = DateTime.makeZonedUnsafe(wall, { timeZone: "Europe/Paris", adjustForTimeZone: true, disambiguation: "later" })
      const gap = DateTime.makeZonedUnsafe({ ...wall, month: 3, day: 31 }, { timeZone: "Europe/Paris", adjustForTimeZone: true })
      const de = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "full" })
      return [DateTime.formatIsoZoned(earlier), DateTime.formatIsoZoned(later), DateTime.formatIsoZoned(gap), DateTime.formatIntl(earlier, de)]
    }))

    yield* check("DateTime: parts and locale format in Asia/Kolkata", [15, 35, "+05:30", "vendredi 5 janvier 2024 à 15:35"], Effect.sync(() => {
      const zoned = DateTime.setZoneNamedUnsafe(DateTime.makeUnsafe("2024-01-05T10:05:07.123Z"), "Asia/Kolkata")
      const parts = DateTime.toParts(zoned)
      return [
        parts.hour,
        parts.minute,
        DateTime.zonedOffsetIso(zoned),
        DateTime.format(zoned, { locale: "fr-FR", dateStyle: "full", timeStyle: "short" })
      ]
    }))
  }

  yield* check("Effect UI: mount, click, render", "1", Effect.gen(function*() {
    const root = yield* TestHost.mount(Counter, {})
    Locator.fire(root.get(Locator.text("0")), "click")
    yield* TestHost.settle
    return root.text()
  }).pipe(Effect.scoped, Effect.provide(TestHost.layer())))

  yield* check("many fibers (throughput)", 10_000, Effect.gen(function*() {
    const fibers = yield* Effect.forEach(Array.from({ length: 10_000 }, (_, i) => i), (i) =>
      Effect.forkChild(Effect.succeed(i)))
    let n = 0
    for (const f of fibers) {
      yield* Fiber.join(f)
      n++
    }
    return n
  }))
})

Effect.runPromise(suite).then(
  () => {
    state.done = true
  },
  (e) => {
    state.fatal = String(e)
    state.done = true
  }
)
