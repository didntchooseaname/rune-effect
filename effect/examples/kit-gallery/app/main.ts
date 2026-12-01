import { Effect } from "effect"
import { RuneDevTools, RuneRuntime } from "@effect/platform-rune"
import { RuneHost } from "@effect/ui-rune"
import { Gallery } from "./Gallery.ts"

RuneHost.run(Gallery, {}).pipe(Effect.provide(RuneDevTools.layerDev()), RuneRuntime.runMain)
