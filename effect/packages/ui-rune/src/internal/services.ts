import * as Cause from "effect/Cause"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import * as Rune from "../Rune.ts"
import * as RuneSubscription from "../RuneSubscription.ts"
import { hear } from "./heard.ts"
import type { CallName } from "./protocol.ts"

/** The platform has no such service, or the app runs where it can't reach it (a browser, a test). */
export class Unsupported extends Schema.TaggedError<Unsupported>()("Unsupported", {
  service: Schema.String,
  message: Schema.String
}) {}

/** The platform has the service but it failed, or the person or the system refused it. */
export class ServiceFailure extends Schema.TaggedError<ServiceFailure>()("ServiceFailure", {
  service: Schema.String,
  reason: Schema.Literals(["denied", "failed"]),
  message: Schema.String
}) {}

export const ServiceError = Schema.Union([Unsupported, ServiceFailure])
export type ServiceError = Unsupported | ServiceFailure

/** Calls host service `op` and decodes its `{ ok }` or `{ error, message }` answer. */
export const call = <A>(
  op: CallName,
  args: unknown,
  decode: (ok: any) => A
): Effect.Effect<A, ServiceError, Rune.Host> =>
  Rune.Host.use((host) =>
    Effect.flatMap(Effect.promise(() => host.call(op, args)), (raw: any): Effect.Effect<A, ServiceError> => {
      const error = raw?.error
      if (error === undefined) return Effect.succeed(decode(raw?.ok))
      const message = String(raw.message ?? "")
      return Effect.fail(
        error === "denied" || error === "failed"
          ? new ServiceFailure({ service: op, reason: error, message })
          : new Unsupported({ service: op, message })
      )
    })
  )

type Body = (args: any) => Effect.Effect<any, ServiceError, Rune.Host>

const registry: Array<readonly [Context.Key<any, Body>, Body]> = []

/** Gives the Command service `service` its body: host service `op`, with `encode` and `decode`. */
export const register = (
  service: object,
  op: CallName,
  decode: (ok: any) => unknown = (ok) => ok,
  encode: (args: any) => unknown = (args) => args
): void => {
  registry.push([service as Context.Key<any, Body>, (args) => call(op, encode(args), decode)])
}

/** Adds the bodies of every Command service a module registered, as a host provides them. */
export const provideServices = <A>(context: Context.Context<A>): Context.Context<A> =>
  registry.reduce((ctx, [service, body]) => Context.add(ctx, service, body), context) as Context.Context<A>

export const optional = <A>(ok: A | null | undefined) => ok === null || ok === undefined ? undefined : ok

interface Declared<P> {
  readonly handler: View.Handler<unknown, P>
}

const invoke = <Msg, P>(handler: View.Handler<Msg, P>, payload: P): Msg | undefined =>
  typeof handler === "function" ? (handler as (payload: P) => Msg | undefined)(payload) : handler

/**
 * A Subscription to the window-level `event`, which carries something that happened (never
 * replayed to a late listener). `start` and `stop` run when it starts and ends, with the host.
 */
export const listen = <P, Msg, State extends Declared<P> = Declared<P>>(
  name: string,
  deps: ReadonlyArray<unknown>,
  event: string,
  state: State,
  options?: {
    readonly start?: ((host: Context.Service.Shape<typeof Rune.Host>, latest: () => State) => void) | undefined
    readonly stop?: ((host: Context.Service.Shape<typeof Rune.Host>) => void) | undefined
    readonly accept?: ((payload: P, latest: State) => boolean) | undefined
    /** Claims the event (its default is prevented) when a message comes of it. */
    readonly claim?: boolean | undefined
    /** Sends the last payload of a state event on start. */
    readonly replay?: boolean | undefined
  }
): Subscription.Subscription<Msg> =>
  Subscription.direct<State, Msg>(name, deps as any, state, (context, { emit, enter, fail }) => {
    const events = Context.get(context, RuneSubscription.GlobalEvents)
    const host = Context.getOption(context, Rune.Host)
    let latest = state
    enter((s) => {
      latest = s
    })
    const deliver = (payload: any, preventDefault: () => void) =>
      enter((s) => {
        latest = s
        try {
          if (options?.accept !== undefined && !options.accept(payload, s)) return
          const message = invoke(s.handler, payload) as Msg | undefined
          hear(message !== undefined)
          if (message === undefined) return
          if (options?.claim === true) preventDefault()
          emit(message)
        } catch (error) {
          fail(Cause.die(error))
        }
      })
    const close = events.listen(event as any, deliver)
    return {
      close: () => {
        close()
        if (host._tag === "Some") options?.stop?.(host.value)
      },
      start: () => {
        if (host._tag === "Some") options?.start?.(host.value, () => latest)
        const last = options?.replay === true ? events.last?.(event as any) : undefined
        if (last !== undefined) deliver(last, () => {})
      }
    }
  })
