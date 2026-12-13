import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import {
  holder,
  listen,
  optional,
  register,
  ServiceError,
  type ServiceError as ServiceErrorType
} from "./internal/services.ts"
import type * as RuneSubscription from "./RuneSubscription.ts"

export { ServiceError, ServiceFailure, Unsupported } from "./internal/services.ts"

/** What a Command's outcome becomes: a message for each side. */
export interface Handlers<A, B, C> {
  readonly onSuccess: (value: A) => B
  readonly onFailure: (error: ServiceErrorType) => C
}

const noop = () => Component.noop

/** Fills the side a partial `handlers` leaves out, so the side it names still runs. */
export const handle = <A, B, C>(handlers: Partial<Handlers<A, B, C>> | undefined): Handlers<A, B, C> => ({
  onSuccess: handlers?.onSuccess ?? (noop as unknown as (value: A) => B),
  onFailure: handlers?.onFailure ?? (noop as unknown as (error: ServiceErrorType) => C)
})

/** A fold or hinge across the main window (foldable Android phones), in the window's points. */
export const DisplayFeature = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  kind: Schema.Literals(["fold", "hinge"]),
  orientation: Schema.Literals(["vertical", "horizontal"]),
  state: Schema.Literals(["flat", "halfOpened"]),
  /** What is under it doesn't show. */
  occluding: Schema.Boolean,
  /** It splits the window in two areas to lay out apart. */
  separating: Schema.Boolean
})
export type DisplayFeature = typeof DisplayFeature.Type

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
  /** The highlight behind selected text, as `#rrggbb`. */
  selectionColor: Schema.optional(Schema.String),
  /** The system's languages, most preferred first. */
  languages: Schema.Array(Schema.String),
  locale: Schema.optional(Schema.String),
  displayFeatures: Schema.optional(Schema.Array(DisplayFeature)),
  /**
   * What draws the main window once it settles: a GPU (`hardwareGpu`), a software rasterizer
   * behind the GPU API such as WARP or lavapipe (`softwareGpu`), or Rune's CPU painter
   * (`softwareCpu`). Absent while Rune is still choosing, and in headless runs. A view can drop
   * costly blurs and shadows on the software ones.
   */
  renderTier: Schema.optional(Schema.Literals(["hardwareGpu", "softwareGpu", "softwareCpu"]))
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

export const HapticKind = Schema.Literals([
  "selection",
  "light",
  "medium",
  "heavy",
  "soft",
  "rigid",
  "success",
  "warning",
  "error"
])
export type HapticKind = typeof HapticKind.Type

export const ColorScheme = Schema.Literals(["system", "light", "dark"])
export type ColorScheme = typeof ColorScheme.Type

/** An entry of a jump list: what it says, and the one argument the app starts with when picked. */
export interface JumpItem {
  readonly title: string
  readonly argument: string
  /** The tooltip over it. */
  readonly description?: string | undefined
}

export interface JumpList {
  readonly tasks?: ReadonlyArray<JumpItem> | undefined
  /** Named groups of recent things; an empty one doesn't show. */
  readonly categories?: ReadonlyArray<{ readonly name: string; readonly items: ReadonlyArray<JumpItem> }> | undefined
}

/** The icon the app was built with, one image (PNG or JPEG bytes), or one per appearance. */
export type AppIcon = "bundle" | { readonly image: Uint8Array } | { readonly light: Uint8Array; readonly dark: Uint8Array }

export class Haptic extends Command.Service<Haptic>()("RuneSystem.haptic", {
  args: { kind: HapticKind },
  error: ServiceError
}) {}
export class SetJumpList extends Command.Service<SetJumpList>()("RuneSystem.setJumpList", {
  args: { list: Schema.Unknown },
  error: ServiceError
}) {}
export class SetAppIcon extends Command.Service<SetAppIcon>()("RuneSystem.setAppIcon", {
  args: { icon: Schema.Unknown },
  error: ServiceError
}) {}
export class SetDockIcon extends Command.Service<SetDockIcon>()("RuneSystem.setDockIcon", {
  args: { visible: Schema.Boolean },
  error: ServiceError
}) {}
export class SetColorScheme extends Command.Service<SetColorScheme>()("RuneSystem.setColorScheme", {
  args: { scheme: ColorScheme },
  error: ServiceError
}) {}
export class Relaunch extends Command.Service<Relaunch>()("RuneSystem.relaunch", { error: ServiceError }) {}
export class RegisterRemoteNotifications extends Command.Service<RegisterRemoteNotifications>()(
  "RuneSystem.registerRemoteNotifications",
  { error: ServiceError }
) {}
export class SetAppBadge extends Command.Service<SetAppBadge>()("RuneSystem.setAppBadge", {
  args: { count: Schema.NullOr(Schema.Number) },
  error: ServiceError
}) {}
export const AwakeScope = Schema.Literals(["system", "display"])
export type AwakeScope = typeof AwakeScope.Type
export class KeepSystemAwake extends Command.Service<KeepSystemAwake>()("RuneSystem.keepSystemAwake", {
  args: { id: Schema.String, on: Schema.Boolean, scope: AwakeScope, reason: Schema.String },
  error: ServiceError
}) {}
export class FontCoverage extends Command.Service<FontCoverage>()("RuneSystem.fontCoverage", {
  args: { family: Schema.String, text: Schema.String },
  success: Schema.Option(Schema.Number),
  error: ServiceError
}) {}
export const FetchResult = Schema.Literals(["newData", "noData", "failed"])
export type FetchResult = typeof FetchResult.Type
export class FinishRemoteNotification extends Command.Service<FinishRemoteNotification>()(
  "RuneSystem.finishRemoteNotification",
  { args: { id: Schema.Number, result: FetchResult }, error: ServiceError }
) {}
export class IdleTime extends Command.Service<IdleTime>()("RuneSystem.idleTime", {
  success: Schema.Option(Schema.Number),
  error: ServiceError
}) {}
export class ConfirmLeave extends Command.Service<ConfirmLeave>()("RuneSystem.confirmLeave", {
  args: { on: Schema.Boolean },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneSystemInfo: Info
    readonly RuneSystemDisplays: Displays
    readonly RuneSystemLoginItem: LoginItem
    readonly RuneSystemKeepAwake: KeepAwake
    readonly RuneSystemOpenPath: OpenPath
    readonly RuneSystemHaptic: Haptic
    readonly RuneSystemSetJumpList: SetJumpList
    readonly RuneSystemSetAppIcon: SetAppIcon
    readonly RuneSystemSetDockIcon: SetDockIcon
    readonly RuneSystemSetColorScheme: SetColorScheme
    readonly RuneSystemRelaunch: Relaunch
    readonly RuneSystemRegisterRemoteNotifications: RegisterRemoteNotifications
    readonly RuneSystemFinishRemoteNotification: FinishRemoteNotification
    readonly RuneSystemSetAppBadge: SetAppBadge
    readonly RuneSystemKeepSystemAwake: KeepSystemAwake
    readonly RuneSystemFontCoverage: FontCoverage
    readonly RuneSystemIdleTime: IdleTime
    readonly RuneSystemConfirmLeave: ConfirmLeave
  }
}

const decodeInfo = (ok: any): SystemInfo => ({
  ...ok,
  locale: optional(ok?.locale),
  selectionColor: optional(ok?.selectionColor),
  displayFeatures: ok?.displayFeatures ?? [],
  renderTier: optional(ok?.renderTier)
})

register(Info, "systemInfo", decodeInfo)
register(Displays, "displays", (ok) => ok ?? [])
register(LoginItem, "loginItem")
register(KeepAwake, "keepAwake")
register(OpenPath, "openPath")
register(Haptic, "haptic")
register(SetJumpList, "jumpList", undefined, (args) => args.list)
register(SetAppIcon, "appIcon", undefined, (args) => args.icon === "bundle" ? { bundle: true } : args.icon)
register(SetDockIcon, "dockIcon")
register(SetColorScheme, "appScheme")
register(Relaunch, "relaunch")
register(RegisterRemoteNotifications, "remoteNotifications")
register(FinishRemoteNotification, "remoteNotificationDone")
register(SetAppBadge, "appBadge")
register(KeepSystemAwake, "keepSystemAwake")
register(FontCoverage, "fontCoverage", (ok) => Option.fromNullishOr(ok))
register(IdleTime, "systemIdle", (ok) => Option.fromNullishOr(ok))
register(ConfirmLeave, "confirmLeave")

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
    Command.match(handle(options))
  )

/** Opens `path` with its app, or with `reveal` shows it in the file manager. */
export const openPath = <B = Component.Noop, C = Component.Noop>(
  path: string,
  options?: { readonly reveal?: boolean | undefined } & Partial<Handlers<void, B, C>>
) =>
  OpenPath.make({ path, reveal: options?.reveal ?? false }).pipe(
    Command.match(handle(options))
  )

/**
 * A haptic for what happened: `selection` (a value stepped), an impact, or an outcome. macOS
 * (with a Force Touch trackpad), iOS and Android play it; elsewhere it is `Unsupported`.
 */
export const haptic = <B = Component.Noop, C = Component.Noop>(kind: HapticKind, handlers?: Handlers<void, B, C>) =>
  Haptic.make({ kind }).pipe(Command.match(handle(handlers)))

/**
 * What a right-click on the taskbar button offers (Windows) or the Dock icon's menu (macOS). A
 * pick starts the app with the entry's argument: a running app hears it through `onOpen` (on
 * Windows with `Options::single_instance`). `Unsupported` elsewhere.
 */
export const setJumpList = <B = Component.Noop, C = Component.Noop>(list: JumpList, handlers?: Handlers<void, B, C>) =>
  SetJumpList.make({ list }).pipe(Command.match(handle(handlers)))

/**
 * The app's icon while it runs: the Dock's on macOS (at once); on Windows and Linux the icon of
 * windows opened afterwards.
 */
export const setAppIcon = <B = Component.Noop, C = Component.Noop>(icon: AppIcon, handlers?: Handlers<void, B, C>) =>
  SetAppIcon.make({ icon }).pipe(Command.match(handle(handlers)))

/** Shows or hides the app's Dock icon and menu bar (macOS); `Unsupported` elsewhere. */
export const setDockIcon = <B = Component.Noop, C = Component.Noop>(visible: boolean, handlers?: Handlers<void, B, C>) =>
  SetDockIcon.make({ visible }).pipe(Command.match(handle(handlers)))

/**
 * The colour scheme of every window that has none of its own, and on macOS of the app's menus
 * and dialogs. Browsers follow the page's: `Unsupported`.
 */
export const setColorScheme = <B = Component.Noop, C = Component.Noop>(scheme: ColorScheme, handlers?: Handlers<void, B, C>) =>
  SetColorScheme.make({ scheme }).pipe(Command.match(handle(handlers)))

/**
 * One badge for the whole app over the windows' own (`RuneWindow.setBadge`): the Dock's on macOS,
 * the icon's on iOS, and an installed web app's (the Badging API) in browsers that have it, shown
 * with or without a window. 0 hides it; `null` gives the windows' counts back (clears it on the
 * web). `Unsupported` elsewhere.
 */
export const setAppBadge = <B = Component.Noop, C = Component.Noop>(count: number | null, handlers?: Handlers<void, B, C>) =>
  SetAppBadge.make({ count }).pipe(Command.match(handle(handlers)))

/**
 * Keeps the computer (`system`, the default) or the screen too (`display`) awake until the same
 * `id` lets go, with or without a window showing: for a download, an export, a call. `reason` is
 * what the system lists it under. macOS, Windows and Linux (through the session's inhibitor);
 * `Unsupported` where the system offers none.
 */
export const keepSystemAwake = <B = Component.Noop, C = Component.Noop>(
  id: string,
  on: boolean,
  options?: {
    readonly scope?: AwakeScope | undefined
    readonly reason?: string | undefined
  } & Partial<Handlers<void, B, C>>
) =>
  KeepSystemAwake.make({ id, on, scope: options?.scope ?? "system", reason: options?.reason ?? "Working" }).pipe(
    Command.match(handle(options))
  )

/**
 * How many characters of `text` the installed font `family` draws itself, without falling back
 * to another font; `None` when the family isn't installed. For a picker that hides fonts
 * that can't show a language or a symbol.
 */
export const fontCoverage = <B, C>(family: string, text: string, handlers: Handlers<Option.Option<number>, B, C>) =>
  FontCoverage.make({ family, text }).pipe(Command.match(handle(handlers)))

/**
 * Milliseconds since the person last used a keyboard, pointer or other input anywhere in their
 * session, in any app: for an away status, or pausing sync while nobody is there. `None` where
 * the system can't say: phones, the web, and Linux desktops that publish neither GNOME's idle
 * monitor nor the freedesktop screen saver (and for a moment after the first ask there).
 */
export const idleTime = <B, C>(handlers: Handlers<Option.Option<number>, B, C>) =>
  IdleTime.make().pipe(Command.match(handle(handlers)))

/**
 * Has the browser ask "Leave site?" when the person closes, reloads or leaves the page, while
 * `on` (when there is unsaved work); off by default, which keeps the page in the back-forward
 * cache. Pair it with `onQuit` to save on the way out. `Unsupported` outside a browser, where
 * `onQuitRequest` and a window's close request do this.
 */
export const confirmLeave = <B = Component.Noop, C = Component.Noop>(on: boolean, handlers?: Handlers<void, B, C>) =>
  ConfirmLeave.make({ on }).pipe(Command.match(handle(handlers)))

/** Quits, then starts the app again with the same arguments (after an update, say). */
export const relaunch = <B = Component.Noop, C = Component.Noop>(handlers?: Handlers<void, B, C>) =>
  Relaunch.make().pipe(Command.match(handle(handlers)))

/**
 * Asks Apple's push service for this device's token (iOS), which comes through
 * `onRemoteNotificationToken`. `Unsupported` elsewhere.
 */
export const registerRemoteNotifications = <B = Component.Noop, C = Component.Noop>(handlers?: Handlers<void, B, C>) =>
  RegisterRemoteNotifications.make().pipe(Command.match(handle(handlers)))

/** Says what the background push `id` brought, once its work is done. */
export const finishRemoteNotification = <B = Component.Noop, C = Component.Noop>(
  id: number,
  result: FetchResult,
  handlers?: Handlers<void, B, C>
) => FinishRemoteNotification.make({ id, result }).pipe(Command.match(handle(handlers)))

const settings = holder()

/** A key of the desktop's settings and its value. */
export interface DesktopSetting {
  readonly namespace: string
  readonly key: string
  readonly value: boolean | number | string
}

/**
 * A key of the desktop's settings (Linux: the XDG Settings portal, such as
 * `org.gnome.desktop.interface` `text-scaling-factor`): its value once the desktop answers, then
 * each change. Other systems publish none, and nothing comes.
 */
export const onDesktopSetting = <Msg>(
  namespace: string,
  key: string,
  handler: View.Handler<Msg, DesktopSetting>
): Subscription.Subscription<Msg> => {
  const id = `${namespace}\n${key}`
  return listen<DesktopSetting & { readonly id: string }, Msg>("@effect/ui-rune/desktop-setting", [id], "desktopsetting", {
    handler
  }, {
    accept: (p) => p.id === id,
    start: (host) => {
      settings.hold(id)
      void host.call("desktopSetting", { id, namespace, key })
    },
    stop: (host) => settings.release(id, () => void host.call("desktopSettingStop", { id }))
  })
}

/**
 * The system is short of memory (macOS memory pressure, Linux pressure stall information or a
 * cgroup limit, Windows' low memory notification, iOS, Android), even while a window draws: the
 * engine has already freed what it could; drop caches of what isn't on screen.
 */
export const onMemoryWarning = <Msg>(handler: View.Handler<Msg, {}>): Subscription.Subscription<Msg> =>
  listen("@effect/ui-rune/memory-warning", [], "memorywarning", { handler })

/**
 * The app is quitting, or on the web the page goes away (closed, reloaded, left, or kept in the
 * back-forward cache, after which it can come again): the last moment to save. The message runs
 * at once, but nothing waits for Commands it starts, so save synchronously (`localStorage` on
 * the web) or keep the work small.
 */
export const onQuit = <Msg>(handler: View.Handler<Msg, {}>): Subscription.Subscription<Msg> =>
  listen("@effect/ui-rune/quit", [], "quit", { handler })

/**
 * macOS asks whether the app may quit (its Quit item, logging out, shutting down). A message
 * claims the request and the app keeps running; quit later with `RuneCommand.quit`.
 */
export const onQuitRequest = <Msg>(handler: View.Handler<Msg, {}>): Subscription.Subscription<Msg> =>
  listen("@effect/ui-rune/quit-request", [], "quitrequest", { handler }, { claim: true })

/** The system settings, on start and whenever one changes. */
export const onSystem = <Msg>(handler: View.Handler<Msg, RuneSubscription.GlobalPayload<SystemInfo>>) =>
  listen<SystemInfo, Msg>("@effect/ui-rune/system", [], "system", { handler }, { replay: true })

export type PowerPayload =
  | { readonly type: "sleep" }
  | { readonly type: "wake"; readonly user: boolean }
  | { readonly type: "lock" }
  | { readonly type: "unlock" }
  /** The person switched back to this session, or away to another (fast user switching). */
  | { readonly type: "sessionActive" }
  | { readonly type: "sessionInactive" }

/** The system sleeping, waking, the screen locking and unlocking, and switching sessions. */
export const onPower = <Msg>(handler: View.Handler<Msg, PowerPayload>): Subscription.Subscription<Msg> =>
  listen<PowerPayload, Msg>("@effect/ui-rune/power", [], "power", { handler })

/** Displays added, removed or changed: the whole list after the change. */
export const onDisplays = <Msg>(
  handler: View.Handler<Msg, { readonly displays: ReadonlyArray<Display> }>
): Subscription.Subscription<Msg> => listen("@effect/ui-rune/displays", [], "displays", { handler })

/**
 * Links (`myapp://…`) and files the system opens with the app, and the arguments and working
 * directory of a later launch (`Options::single_instance`, a jump list pick on Windows).
 */
export interface OpenPayload {
  readonly urls?: ReadonlyArray<string> | undefined
  readonly files?: ReadonlyArray<string> | undefined
  readonly args?: ReadonlyArray<string> | undefined
  readonly cwd?: string | undefined
}

export const onOpen = <Msg>(handler: View.Handler<Msg, OpenPayload>): Subscription.Subscription<Msg> =>
  listen<OpenPayload, Msg>("@effect/ui-rune/open", [], "open", { handler })

/** The app opened again while it runs (macOS: its Dock icon). A message replaces the default. */
export const onReopen = <Msg>(
  handler: View.Handler<Msg, { readonly visible: boolean }>
): Subscription.Subscription<Msg> => listen("@effect/ui-rune/reopen", [], "reopen", { handler }, { claim: true })

/**
 * VoiceOver's Magic Tap (a two-finger double tap, iOS) that no element's `magictap` handler took.
 * A message claims it; without one, iOS runs its own action (playing or pausing media).
 */
export const onMagicTap = <Msg>(handler: View.Handler<Msg, {}>): Subscription.Subscription<Msg> =>
  listen("@effect/ui-rune/magic-tap", [], "magictap", { handler }, { claim: true })

/** What the person sent the app through a macOS Service (`Options::services` names them). */
export interface ServicePayload {
  /** The `NSMessage` of the Service. */
  readonly message: string
  readonly text?: string | undefined
  readonly urls: ReadonlyArray<string>
  readonly files: ReadonlyArray<string>
  /** PNG or TIFF bytes. */
  readonly image?: Uint8Array | undefined
  readonly userData?: string | undefined
}

export const onService = <Msg>(handler: View.Handler<Msg, ServicePayload>): Subscription.Subscription<Msg> =>
  listen<ServicePayload, Msg>("@effect/ui-rune/service", [], "service", { handler })

/** The device token for push providers, in hex, or why Apple gave none. */
export type RemoteTokenPayload = { readonly token: string } | { readonly error: string }

export const onRemoteNotificationToken = <Msg>(
  handler: View.Handler<Msg, RemoteTokenPayload>
): Subscription.Subscription<Msg> => listen<RemoteTokenPayload, Msg>("@effect/ui-rune/remote-token", [], "remotetoken", { handler })

/** A background push (iOS): its `userInfo` dictionary, parsed. */
export interface RemoteNotification {
  readonly id: number
  readonly userInfo: unknown
}

const parse = (json: unknown): unknown => {
  try {
    return typeof json === "string" ? JSON.parse(json) : json
  } catch {
    return json
  }
}

/**
 * A background push (iOS). A message claims it: answer with `finishRemoteNotification` once its
 * work is done, within the 30 seconds iOS gives. Pushes nobody claims finish with no data.
 */
export const onRemoteNotification = <Msg>(
  handler: View.Handler<Msg, RemoteNotification>
): Subscription.Subscription<Msg> => {
  const parsed = (raw: RemoteNotification): Msg | undefined => {
    const n: RemoteNotification = { id: raw.id, userInfo: parse(raw.userInfo) }
    return typeof handler === "function" ? (handler as (n: RemoteNotification) => Msg | undefined)(n) : handler
  }
  return listen<RemoteNotification, Msg>("@effect/ui-rune/remote-notification", [], "remotenotification", {
    handler: parsed
  }, { claim: true })
}

/** Something Rune reported about itself: a GPU fallback, a lost surface, a failed shader or image. */
export interface Diagnostic {
  /** `gpu`, `surface`, `shader`, `overlay` or `image`. */
  readonly subsystem: string
  /** `degraded`: drawing goes on a slower path; `fatal`: a window gave up its surface. */
  readonly severity: "degraded" | "error" | "fatal"
  /** A stable `snake_case` code. */
  readonly code: string
  readonly message: string
  readonly window?: string | undefined
}

const diagnostics = holder()

export const onDiagnostic = <Msg>(handler: View.Handler<Msg, Diagnostic>): Subscription.Subscription<Msg> =>
  listen<Diagnostic, Msg>("@effect/ui-rune/diagnostic", [], "diagnostic", { handler }, {
    start: (host) => {
      diagnostics.hold("diagnostics")
      void host.call("diagnostics", { on: true })
    },
    stop: (host) => diagnostics.release("diagnostics", () => void host.call("diagnostics", { on: false }))
  })

/**
 * The display's extended dynamic range headroom, in multiples of SDR white: what it shows now,
 * what it can reach, and what it holds in a reference mode. A display without HDR reports 1.
 */
export interface EdrHeadroom {
  readonly current: number
  readonly potential: number
  readonly reference?: number | undefined
}

const edr = holder()

/**
 * The main window's display headroom now and each time it moves (an XDR ramp, a brightness
 * change, the window moving to another display). Rune watches the display only while a
 * Subscription runs. macOS reports it live; elsewhere it comes from the display's HDR info.
 */
export const onEdrHeadroom = <Msg>(handler: View.Handler<Msg, EdrHeadroom>): Subscription.Subscription<Msg> =>
  listen<EdrHeadroom, Msg>("@effect/ui-rune/edr-headroom", [], "edrheadroom", { handler }, {
    start: (host) => {
      edr.hold("edr")
      void host.call("edrHeadroom", { on: true })
    },
    stop: (host) => edr.release("edr", () => void host.call("edrHeadroom", { on: false })),
    replay: true
  })
