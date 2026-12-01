import { Effect } from "effect"
import { RuneHost } from "@effect/ui-rune"
import { Counter } from "./Counter.ts"

RuneHost.run(Counter, {}).pipe(Effect.runFork)
