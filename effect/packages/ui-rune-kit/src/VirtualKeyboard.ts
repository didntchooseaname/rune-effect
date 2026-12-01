import { RuneSubscription } from "@effect/ui-rune"
import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import { VirtualKeyboard as Kit } from "effect/ui/kit"
import * as Subscription from "effect/ui/Subscription"

/** The band of the window the software keyboard leaves visible, in points from its top. */
export const Band = Kit.Band
export type Band = Kit.Band
export type Sample = Kit.Sample
export type State = Kit.State
export type Step = Kit.Step

/** The `State` to start from, before any keyboard is up. */
export const initialState = Kit.initialState

/** Works out the band the keyboard leaves visible from one `Sample`, as effect/ui/kit does. */
export const step = Kit.step

/**
 * A `Sample` of the window Rune reports: its layout fills the window and doesn't follow the
 * keyboard, which covers `inset` points at the bottom while a text field has focus.
 */
export const sampleOf = (payload: RuneSubscription.KeyboardPayload): Sample => ({
  layoutWidth: payload.width,
  layoutHeight: payload.height,
  visualWidth: payload.width,
  visualHeight: Math.max(0, payload.height - payload.inset),
  visualTop: 0,
  scale: 1,
  smallViewportHeight: payload.height,
  android: false,
  focused: payload.inset > 0
})

const sameBand = (a: Band | null, b: Band | null) =>
  a === b || (a !== null && b !== null && a.top === b.top && a.bottom === b.bottom && a.inset === b.inset && a.resizing === b.resizing)

interface Declared<Msg> {
  readonly handler: (band: Band | null) => Msg | undefined
}

/**
 * Reports the band the software keyboard leaves visible, on start and each time it changes,
 * and `null` while none is up, so content fixed to the bottom of the window can sit above it.
 * Rune has no CSS variables: store `band.inset` and pad by it. It runs Rune's window size and
 * keyboard inset through `step`, so a keyboard counts as effect/ui/kit counts one.
 */
export const TrackKeyboard = <Msg>(handler: (band: Band | null) => Msg | undefined): Subscription.Subscription<Msg> =>
  Subscription.direct<Declared<Msg>, Msg>("@effect/ui-rune-kit/VirtualKeyboard", undefined, { handler }, (context, controls) => {
    const events = Context.get(context, RuneSubscription.GlobalEvents)
    let state: State | undefined
    let last: Band | null | undefined
    const receive = (payload: RuneSubscription.KeyboardPayload) =>
      controls.enter((latest) => {
        const sample = sampleOf(payload)
        const next = step(state ?? initialState(sample), sample)
        state = next.state
        if (last !== undefined && sameBand(last, next.band)) return
        last = next.band
        try {
          const message = latest.handler(next.band)
          if (message !== undefined) controls.emit(message)
        } catch (error) {
          controls.fail(Cause.die(error))
        }
      })
    const close = events.listen("keyboard", receive)
    return {
      close,
      start: () => {
        const current = events.last?.("keyboard")
        if (current !== undefined) receive(current)
      }
    }
  })
