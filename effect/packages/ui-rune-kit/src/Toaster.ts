import { Rune } from "@effect/ui-rune"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type * as Component from "effect/ui/Component"
import * as Subscription from "effect/ui/Subscription"
import { type ToastData, ToastProvider } from "./Toast.ts"

/** What a sender posts to the nearest `ToastProvider`. */
export type ToastRequest = Component.Shared.Receives<typeof ToastProvider>

/** Posts toasts from services, which can't `$.send`; a `ToasterRelay` under the provider passes them on. */
export class Toaster extends Context.Service<Toaster, {
  readonly add: (toast: ToastData) => Effect.Effect<void>
  readonly update: (changes: ToastData) => Effect.Effect<void>
  readonly close: (id: string) => Effect.Effect<void>
  readonly requests: Stream.Stream<ToastRequest>
}>()("@effect/ui-rune-kit/Toaster") {
  static readonly layer: Layer.Layer<Toaster> = Layer.effect(
    this,
    Effect.map(Queue.sliding<ToastRequest>(16), (queue) => {
      const post = (request: ToastRequest) => Effect.asVoid(Queue.offer(queue, request))
      return Toaster.of({
        add: (toast) => post({ _tag: "RequestedAdd", toast }),
        update: (changes) => post({ ...changes, _tag: "RequestedUpdate" }),
        close: (id) => post({ _tag: "RequestedClose", id }),
        requests: Stream.fromQueue(queue)
      })
    })
  )
}

const relayed = [Subscription.make("Toaster", Stream.unwrap(Toaster.useSync((toaster) => toaster.requests)))]

/** Passes the `Toaster` service's posts to the `ToastProvider` above it. Draw it inside the provider's view. */
export const ToasterRelay = Rune.component({
  name: "ToasterRelay",
  model: Schema.Null,
  message: ToastProvider.receives
}).make({
  init: () => null,
  update: ($, request) => $.send(ToastProvider, request),
  subscriptions: () => relayed,
  view: (h) => h.view.style({ w: 0, h: 0 })
})
