import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { listen, register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** The count on the app's Dock or taskbar button. */
export { setBadge } from "./RuneWindow.ts"

export const Notification = Schema.Struct({
  /** A later notification with the same id replaces it. */
  id: Schema.String,
  title: Schema.String,
  body: Schema.optional(Schema.String),
  /** Buttons (macOS up to 10, Windows up to 5; Linux where the server draws them). */
  actions: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String }))),
  /** A text field to answer in (macOS, Windows). */
  reply: Schema.optional(Schema.Struct({ placeholder: Schema.String, label: Schema.optional(Schema.String) })),
  sound: Schema.optional(Schema.Boolean),
  /** Strings the response carries back. */
  info: Schema.optional(Schema.Record(Schema.String, Schema.String))
})
export type Notification = typeof Notification.Type

export const Permission = Schema.Literals(["allowed", "provisional", "undetermined", "denied", "unavailable"])
export type Permission = typeof Permission.Type

export class Send extends Command.Service<Send>()("RuneNotification.send", { args: Notification.fields, error: ServiceError }) {}
export class Remove extends Command.Service<Remove>()("RuneNotification.remove", {
  args: { ids: Schema.Array(Schema.String) },
  error: ServiceError
}) {}
export class RequestPermission extends Command.Service<RequestPermission>()("RuneNotification.permission", {
  args: { request: Schema.Boolean },
  success: Permission,
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneNotificationSend: Send
    readonly RuneNotificationRemove: Remove
    readonly RuneNotificationPermission: RequestPermission
  }
}

register(Send, "notify")
register(Remove, "notifyRemove")
register(RequestPermission, "notifyPermission")

/**
 * Shows a system notification. `onResponse` hears it clicked, its buttons and replies. Browsers
 * show it through the `Notification` API on a secure page once `permission` was granted; a
 * click there focuses the page.
 */
export const send = <B = Component.Noop, C = Component.Noop>(
  notification: Notification,
  handlers?: Handlers<void, B, C>
) => Send.make(notification).pipe(Command.match(handle(handlers)))

/** Takes notifications off the screen and out of the notification centre. */
export const remove = <B = Component.Noop, C = Component.Noop>(ids: ReadonlyArray<string>, handlers?: Handlers<void, B, C>) =>
  Remove.make({ ids }).pipe(Command.match(handle(handlers)))

/**
 * Whether notifications may show; with `request`, asks the person first (macOS, iOS, browsers,
 * and Android 13 and later, whose answer comes once the app's activity forwards
 * `onRequestPermissionsResult` to Rune).
 */
export const permission = <B, C>(options: { readonly request?: boolean | undefined } & Handlers<Permission, B, C>) =>
  RequestPermission.make({ request: options.request ?? false }).pipe(Command.match(handle<Permission, B, C>(options)))

/** A notification was clicked: on its body, a button (`action`) or with a typed `reply`. */
export interface Response {
  readonly id: string
  readonly action?: string | undefined
  readonly reply?: string | undefined
  readonly info: Readonly<Record<string, string>>
}

export const onResponse = <Msg>(handler: View.Handler<Msg, Response>): Subscription.Subscription<Msg> =>
  listen<Response, Msg>("@effect/ui-rune/notification", [], "notification", { handler })
