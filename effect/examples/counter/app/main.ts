import { Effect } from "effect"
import { RuneDevTools, RuneRuntime } from "@effect/platform-rune"
import { RuneHost } from "@effect/ui-rune"
import { Counter } from "./Counter.ts"

RuneHost.run(Counter, {}).pipe(Effect.provide(RuneDevTools.layerDev()), RuneRuntime.runMain)
