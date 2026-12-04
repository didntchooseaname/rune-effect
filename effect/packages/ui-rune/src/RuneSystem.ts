import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { type ServiceError as ServiceErrorType, listen, optional, register, ServiceError } from "./internal/services.ts"
import type * as RuneSubscription from "./RuneSubscription.ts"

export { ServiceError, ServiceFailure, Unsupported } from "./internal/services.ts"

/** What a Command's outcome becomes: a message for each side. */
export interface Handlers<A, B, C> {
  readonly onSuccess: (value: A) => B
  readonly onFailure: (error: ServiceErrorType) => C
}

const ignored = { onSuccess: () => Component.noop, onFailure: () => Component.noop }

/** Maps an outcome with `handlers`, or drops it without. */
export const handle = <A, B, C>(handlers: Handlers<A, B, C> | undefined): Handlers<A, B, C> =>
  (handlers ?? ignored) as Handlers<A, B, C>

/** The system settings the app runs under. */
export const SystemInfo = Schema.Struct({
  dark: Schema.Boolean,
  reducedMotion: Schema.Boolean,
  reducedTransparency: Schema.Boolean,
  increasedContrast: Schema.Boolean,
  /** The text size the person chose, 1 by default. */
  textScale: Schema.Number,
  /** Pixels per point on the main window's display. */
  scale: Schema.Number,
  /** The system accent and focus colours as `#rrggbb`. */
  accent: Schema.String,
  focusColor: Schema.String,
  /** The system's languages, most preferred first. */
  languages: Schema.Array(Schema.String),
  locale: Schema.optional(Schema.String)
})
export type SystemInfo = typeof SystemInfo.Type

export const Display = Schema.Struct({
  name: Schema.optional(Schema.String),
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  scale: Schema.Number,
  primary: Schema.Boolean,
  workArea: Schema.Struct({ x: Schema.Number, y: Schema.Number, width: Schema.Number, height: Schema.Number })
})
export type Display = typeof Display.Type

export const LoginItemStatus = Schema.Literals(["enabled", "disabled", "requiresApproval", "notFound", "unsupported"])
export type LoginItemStatus = typeof LoginItemStatus.Type

export class Info extends Command.Service<Info>()("RuneSystem.info", { success: SystemInfo, error: ServiceError }) {}
export class Displays extends Command.Service<Displays>()("RuneSystem.displays", {
  success: Schema.Array(Display),
  error: ServiceError
}) {}
export class LoginItem extends Command.Service<LoginItem>()("RuneSystem.loginItem", {
  args: { enabled: Schema.optional(Schema.Boolean) },
  success: LoginItemStatus,
  error: ServiceError
}) {}
export class KeepAwake extends Command.Service<KeepAwake>()("RuneSystem.keepAwake", {
  args: { on: Schema.Boolean, window: Schema.String },
  error: ServiceError
}) {}
export class OpenPath extends Command.Service<OpenPath>()("RuneSystem.openPath", {
  args: { path: Schema.String, reveal: Schema.Boolean },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneSystemInfo: Info
    readonly RuneSystemDisplays: Displays
    readonly RuneSystemLoginItem: LoginItem
    readonly RuneSystemKeepAwake: KeepAwake
    readonly RuneSystemOpenPath: OpenPath
  }
}

const decodeInfo = (ok: any): SystemInfo => ({ ...ok, locale: optional(ok?.locale) })

register(Info, "systemInfo", decodeInfo)
register(Displays, "displays", (ok) => ok ?? [])
register(LoginItem, "loginItem")
register(KeepAwake, "keepAwake")
register(OpenPath, "openPath")

/** The system settings now. `onSystem` hears them change. */
export const info = <B, C>(handlers: Handlers<SystemInfo, B, C>) => Info.make().pipe(Command.match(handle(handlers)))

/** The connected displays. `onDisplays` hears them change. */
export const displays = <B, C>(handlers: Handlers<ReadonlyArray<Display>, B, C>) =>
  Displays.make().pipe(Command.match(handle(handlers)))

/** Whether the app opens at login. */
export const loginItem = <B, C>(handlers: Handlers<LoginItemStatus, B, C>) =>
  LoginItem.make({}).pipe(Command.match(handle(handlers)))

/** Opens the app at login, or stops; answers the status after. */
export const setLoginItem = <B, C>(enabled: boolean, handlers: Handlers<LoginItemStatus, B, C>) =>
  LoginItem.make({ enabled }).pipe(Command.match(handle(handlers)))

/** Keeps the display from sleeping while `window` (the main one by default) shows. */
export const keepAwake = <B = Component.Noop, C = Component.Noop>(
  on: boolean,
  options?: { readonly window?: string | undefined } & Partial<Handlers<void, B, C>>
) =>
  KeepAwake.make({ on, window: options?.window ?? "main" }).pipe(
    Command.match(handle(options?.onSuccess && options.onFailure ? (options as Handlers<void, B, C>) : undefined))
  )

/** Opens `path` with its app, or with `reveal` shows it in the file manager. */
export const openPath = <B = Component.Noop, C = Component.Noop>(
  path: string,
  options?: { readonly reveal?: boolean | undefined } & Partial<Handlers<void, B, C>>
) =>
  OpenPath.make({ path, reveal: options?.reveal ?? false }).pipe(
    Command.match(handle(options?.onSuccess && options.onFailure ? (options as Handlers<void, B, C>) : undefined))
  )

/** The system settings, on start and whenever one changes. */
export const onSystem = <Msg>(handler: View.Handler<Msg, RuneSubscription.GlobalPayload<SystemInfo>>) =>
  listen<SystemInfo, Msg>("@effect/ui-rune/system", [], "system", { handler }, { replay: true })

export type PowerPayload =
  | { readonly type: "sleep" }
  | { readonly type: "wake"; readonly user: boolean }
  | { readonly type: "lock" }
  | { readonly type: "unlock" }

/** The system sleeping, waking, and the screen locking and unlocking. */
export const onPower = <Msg>(handler: View.Handler<Msg, PowerPayload>): Subscription.Subscription<Msg> =>
  listen<PowerPayload, Msg>("@effect/ui-rune/power", [], "power", { handler })

/** Displays added, removed or changed: the whole list after the change. */
export const onDisplays = <Msg>(
  handler: View.Handler<Msg, { readonly displays: ReadonlyArray<Display> }>
): Subscription.Subscription<Msg> => listen("@effect/ui-rune/displays", [], "displays", { handler })

/** Links (`myapp://…`) and files the system opens with the app. */
export interface OpenPayload {
  readonly urls?: ReadonlyArray<string> | undefined
  readonly files?: ReadonlyArray<string> | undefined
}

export const onOpen = <Msg>(handler: View.Handler<Msg, OpenPayload>): Subscription.Subscription<Msg> =>
  listen<OpenPayload, Msg>("@effect/ui-rune/open", [], "open", { handler })

/** The app opened again while it runs (macOS: its Dock icon). A message replaces the default. */
export const onReopen = <Msg>(
  handler: View.Handler<Msg, { readonly visible: boolean }>
): Subscription.Subscription<Msg> => listen("@effect/ui-rune/reopen", [], "reopen", { handler }, { claim: true })
