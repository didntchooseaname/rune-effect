import { RuneRuntime } from "@effect/platform-rune"
import { RuneHost } from "@effect/ui-rune"
import { Bench } from "./Bench.ts"

RuneHost.run(Bench, {}).pipe(RuneRuntime.runMain)
