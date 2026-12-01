import { Effect } from "effect"
import { RuneHost } from "@effect/ui-rune"
import { Gallery } from "./Gallery.ts"

RuneHost.run(Gallery, {}).pipe(Effect.runFork)
