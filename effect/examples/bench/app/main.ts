import { Effect } from "effect"
import { RuneHost } from "@effect/ui-rune"
import { Bench } from "./Bench.ts"

Effect.runFork(RuneHost.run(Bench, {}))
