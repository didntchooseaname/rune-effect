import { Effect } from "effect"
import { RuneDevTools, RuneRuntime } from "@effect/platform-rune"
import { RuneHost } from "@effect/ui-rune"
import { Desktop } from "./Desktop.ts"

RuneHost.run(Desktop, {}).pipe(Effect.provide(RuneDevTools.layerDev()), RuneRuntime.runMain)
