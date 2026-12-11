import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { hear } from "./internal/heard.ts"
import type * as Rune from "./Rune.ts"
import * as RuneKeyboard from "./RuneKeyboard.ts"

export interface ResizePayload {
  readonly width: number
  readonly height: number
}

export interface AppearancePayload {
  readonly dark: boolean
}

export interface ReducedMotionPayload {
  readonly reduce: boolean
}

/** The window's content size and the points a software keyboard covers at its bottom (0 without one). */
export interface KeyboardPayload {
  readonly inset: number
  readonly width: number
  readonly height: number
  /** The part of the window the keyboard leaves visible, in window points. */
  readonly visible?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined
  /**
   * The window's size before a keyboard shrank it. Mobile browsers that resize the page for the
   * keyboard report it here; elsewhere it is the window's size.
   */
  readonly unoccludedWidth?: number | undefined
  readonly unoccludedHeight?: number | undefined
  /** Whether the keyboard shrinks the window instead of covering it (`inset` is then 0). */
  readonly resizesViewport?: boolean | undefined
}

export interface WindowEvents {
  readonly keydown: Rune.KeyPayload
  readonly resize: ResizePayload
  readonly appearance: AppearancePayload
  readonly reducedmotion: ReducedMotionPayload
  readonly keyboard: KeyboardPayload
}

export type GlobalPayload<P> = P & { readonly defaultPrevented: boolean }

export interface GlobalEvents {
  readonly listen: <K extends keyof WindowEvents>(
    event: K,
    listener: (payload: GlobalPayload<WindowEvents[K]>, preventDefault: () => void) => void
  ) => () => void
  /** The last payload of a window event that carries a state (all but `keydown`), if one came. */
  readonly last?: <K extends keyof WindowEvents>(event: K) => GlobalPayload<WindowEvents[K]> | undefined
}

const silent: GlobalEvents = { listen: () => () => {} }

export const GlobalEvents: Context.Reference<GlobalEvents> = Context.Reference<GlobalEvents>(
  "@effect/ui-rune/RuneSubscription/GlobalEvents",
  { defaultValue: () => silent }
)

interface Declared {
  readonly handler: View.Handler<unknown, any>
  readonly preventDefault: boolean | "always" | undefined
}

const invoke = <Msg, P>(handler: View.Handler<Msg, P>, payload: P): Msg | undefined =>
  typeof handler === "function" ? (handler as (payload: P) => Msg | undefined)(payload) : handler

const listenFor = <K extends keyof WindowEvents, Msg>(
  event: K,
  handler: View.Handler<Msg, GlobalPayload<WindowEvents[K]>>,
  options?: View.EventOptions | undefined
): Subscription.Subscription<Msg> => {
  const input = event === "keydown"
  return Subscription.direct<Declared, Msg>(
    "@effect/ui-rune/window",
    event,
    { handler, preventDefault: options?.preventDefault },
    (context, { drawn, emit, enter, fail }) => {
      const events = Context.get(context, GlobalEvents)
      const deliver = (payload: GlobalPayload<WindowEvents[K]>, preventDefault: () => void) =>
        enter((latest) => {
          if (input && !drawn()) return
          try {
            if (latest.preventDefault === "always") preventDefault()
            const message = invoke(latest.handler, payload)
            hear(message !== undefined)
            if (message !== undefined) {
              emit(message as Msg, latest.preventDefault === true ? preventDefault : undefined)
            }
          } catch (error) {
            fail(Cause.die(error))
          }
        })
      const close = events.listen(event, deliver)
      return {
        close,
        // A state event sends the current state to a listener that starts after it came.
        start: () => {
          const last = input ? undefined : events.last?.(event)
          if (last !== undefined) deliver(last, () => {})
        }
      }
    }
  )
}

/** Keys no element handled. */
export const onKeyDown = <Msg>(
  handler: View.Handler<Msg, GlobalPayload<Rune.KeyPayload>>,
  options?: View.EventOptions | undefined
): Subscription.Subscription<Msg> => listenFor("keydown", handler, options)

/** The window's content size, on start and whenever it changes. */
export const onResize = <Msg>(
  handler: View.Handler<Msg, GlobalPayload<ResizePayload>>
): Subscription.Subscription<Msg> => listenFor("resize", handler)

/** Light or dark appearance, on start and whenever it changes. */
export const onAppearance = <Msg>(
  handler: View.Handler<Msg, GlobalPayload<AppearancePayload>>
): Subscription.Subscription<Msg> => listenFor("appearance", handler)

/** The system's reduced motion setting, on start and whenever it changes. */
export const onReducedMotion = <Msg>(
  handler: View.Handler<Msg, GlobalPayload<ReducedMotionPayload>>
): Subscription.Subscription<Msg> => listenFor("reducedmotion", handler)

/** The window's size and the software keyboard's inset, on start and whenever either changes. */
export const onKeyboard = <Msg>(
  handler: View.Handler<Msg, GlobalPayload<KeyboardPayload>>
): Subscription.Subscription<Msg> => listenFor("keyboard", handler)

/** Keyboard shortcuts; matching keys are prevented by default. */
export const shortcuts = <const Rows extends ReadonlyArray<RuneKeyboard.Shortcut<unknown>>>(
  table: Rows,
  options?: View.EventOptions | undefined
): Subscription.Subscription<Rows[number]["message"]> =>
  onKeyDown(RuneKeyboard.shortcuts(table), { ...options, preventDefault: options?.preventDefault ?? true })
