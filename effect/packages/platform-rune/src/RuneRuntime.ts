import type * as Effect from "effect/Effect"
import { makeRunMain, type Teardown } from "effect/Runtime"
import { installGlobals } from "./internal/url.ts"

/** Runs the app's main effect with error reporting; the host owns the process lifetime. */
export const runMain: {
  (
    options?: {
      readonly disableErrorReporting?: boolean | undefined
      readonly teardown?: Teardown | undefined
    }
  ): <E, A>(effect: Effect.Effect<A, E>) => void
  <E, A>(
    effect: Effect.Effect<A, E>,
    options?: {
      readonly disableErrorReporting?: boolean | undefined
      readonly teardown?: Teardown | undefined
    }
  ): void
} = makeRunMain(({ fiber, teardown }) => {
  installGlobals()
  fiber.addObserver((exit) => {
    teardown(exit, () => {})
  })
})
