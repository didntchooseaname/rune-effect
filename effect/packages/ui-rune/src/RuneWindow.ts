import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { listen, register, ServiceError } from "./internal/services.ts"
import type * as Rune from "./Rune.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** The main window's key. A `window` element is keyed by its `id`. */
export const main = "main"

const Placement = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  scale: Schema.Number,
  maximized: Schema.Boolean,
  minimized: Schema.Boolean,
  fullScreen: Schema.Boolean,
  outerWidth: Schema.optional(Schema.Number),
  outerHeight: Schema.optional(Schema.Number),
  tabbingIdentifier: Schema.optional(Schema.String)
})

/** Where the window is, with its outer size (title bar and borders included) and its tab group. */
export interface WindowInfo extends Rune.WindowPlacement {
  readonly outerWidth?: number | undefined
  readonly outerHeight?: number | undefined
  /** macOS: the tab group it joins. */
  readonly tabbingIdentifier?: string | undefined
}

const Target = { window: Schema.String }

export class Update extends Command.Service<Update>()("RuneWindow.update", {
  args: { window: Schema.String, options: Schema.Unknown, center: Schema.Boolean },
  error: ServiceError
}) {}
export class Focus extends Command.Service<Focus>()("RuneWindow.focus", { args: Target, error: ServiceError }) {}
export class Close extends Command.Service<Close>()("RuneWindow.close", { args: Target, error: ServiceError }) {}
export class Minimize extends Command.Service<Minimize>()("RuneWindow.minimize", { args: Target, error: ServiceError }) {}
export class Info extends Command.Service<Info>()("RuneWindow.info", {
  args: Target,
  success: Schema.Option(Placement),
  error: ServiceError
}) {}
export class Badge extends Command.Service<Badge>()("RuneWindow.badge", {
  args: { window: Schema.String, count: Schema.Number, label: Schema.String, progress: Schema.String },
  error: ServiceError
}) {}

/**
 * How hard a window asks for the person: `informational` once (one Dock bounce, two taskbar
 * flashes), `critical` until the app comes forward.
 */
export const AttentionLevel = Schema.Literals(["informational", "critical"])
export type AttentionLevel = typeof AttentionLevel.Type

export class Attention extends Command.Service<Attention>()("RuneWindow.attention", {
  args: { window: Schema.String, on: Schema.Boolean, level: Schema.optional(AttentionLevel) },
  error: ServiceError
}) {}
export class Zoom extends Command.Service<Zoom>()("RuneWindow.zoom", { args: Target, error: ServiceError }) {}
export class Tabs extends Command.Service<Tabs>()("RuneWindow.tabs", {
  args: { window: Schema.String, action: Schema.Literals(["merge", "toggleBar", "add"]), other: Schema.optional(Schema.String) },
  success: Schema.Boolean,
  error: ServiceError
}) {}
export class MovePointer extends Command.Service<MovePointer>()("RuneWindow.movePointer", {
  args: { window: Schema.String, x: Schema.Number, y: Schema.Number },
  error: ServiceError
}) {}
export const ResizeEdge = Schema.Literals(["north", "south", "east", "west", "northEast", "northWest", "southEast", "southWest"])
export type ResizeEdge = typeof ResizeEdge.Type
export class Drag extends Command.Service<Drag>()("RuneWindow.drag", {
  args: { window: Schema.String, edge: Schema.optional(ResizeEdge) },
  error: ServiceError
}) {}
export class SetCursor extends Command.Service<SetCursor>()("RuneWindow.setCursor", {
  args: { window: Schema.String, cursor: Schema.NullOr(Schema.String) },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneWindowUpdate: Update
    readonly RuneWindowFocus: Focus
    readonly RuneWindowClose: Close
    readonly RuneWindowMinimize: Minimize
    readonly RuneWindowInfo: Info
    readonly RuneWindowBadge: Badge
    readonly RuneWindowAttention: Attention
    readonly RuneWindowZoom: Zoom
    readonly RuneWindowTabs: Tabs
    readonly RuneWindowMovePointer: MovePointer
    readonly RuneWindowDrag: Drag
    readonly RuneWindowSetCursor: SetCursor
  }
}

register(Update, "windowUpdate", () => undefined, (a) => ({ ...(a.options as object), window: a.window, center: a.center }))
register(Focus, "windowFocus")
register(Close, "windowClose")
register(Minimize, "windowMinimize")
register(Info, "windowInfo", (ok) => Option.fromNullishOr(ok))
register(Badge, "badge")
register(Attention, "windowAttention")
register(Zoom, "windowZoom")
register(Tabs, "windowTabs", (ok) => ok === true)
register(MovePointer, "windowPointer")
register(Drag, "windowDrag")
register(SetCursor, "windowCursor")

type Done<B, C> = Partial<Handlers<void, B, C>>

const done = <B, C>(handlers: Done<B, C> | undefined) =>
  handle(handlers?.onSuccess && handlers.onFailure ? (handlers as Handlers<void, B, C>) : undefined)

/**
 * Changes the window keyed `window` (`main`, or a `window` element's `id`): title, size, limits,
 * position (`center: true` centers it), always on top, full screen, maximized, backdrop, colour
 * scheme, keeping the display awake, its aspect ratio, its document, screen capture and clicks,
 * animated images, how presses take focus, the cursor over disabled controls, and its opacity
 * and content frame on a spring (`null` clears `aspectRatio`, `representedFile` and
 * `disabledCursor`).
 */
export const update = <B = Component.Noop, C = Component.Noop>(
  window: string,
  options: Rune.WindowOptions & { readonly center?: boolean | undefined },
  handlers?: Done<B, C>
) => {
  const { center, ...rest } = options
  return Update.make({ window, options: rest, center: center ?? false }).pipe(Command.match(done(handlers)))
}

/** Brings the window forward and gives it focus. */
export const focus = <B = Component.Noop, C = Component.Noop>(window: string, handlers?: Done<B, C>) =>
  Focus.make({ window }).pipe(Command.match(done(handlers)))

/** Closes the window, as its close button does without asking. */
export const close = <B = Component.Noop, C = Component.Noop>(window: string, handlers?: Done<B, C>) =>
  Close.make({ window }).pipe(Command.match(done(handlers)))

export const minimize = <B = Component.Noop, C = Component.Noop>(window: string, handlers?: Done<B, C>) =>
  Minimize.make({ window }).pipe(Command.match(done(handlers)))

/** Where the window is, when the system says (not on Wayland, the web or in a headless run). */
export const info = <B, C>(window: string, handlers: Handlers<Option.Option<WindowInfo>, B, C>) =>
  Info.make({ window }).pipe(Command.match(handle(handlers)))

/**
 * The count on the app's Dock or taskbar button (0 for none) and, on Windows, its progress
 * state. `label` is what a screen reader says for the count. On Linux the launcher shows them
 * (through Unity's LauncherEntry) once the app has a desktop id (`App::app_id` in Rust).
 * `RuneSystem.setAppBadge` sets one count for the whole app over these.
 */
export const setBadge = <B = Component.Noop, C = Component.Noop>(
  count: number,
  options?: {
    readonly label?: string | undefined
    readonly window?: string | undefined
    readonly progress?: "none" | "busy" | "paused" | "error" | undefined
  } & Done<B, C>
) =>
  Badge.make({
    window: options?.window ?? main,
    count,
    label: options?.label ?? String(count),
    progress: options?.progress ?? "none"
  }).pipe(Command.match(done(options)))

/**
 * Asks for the person without taking focus (`on: false` stops it): Windows flashes its taskbar
 * button, macOS bounces the Dock icon, Linux marks it urgent. `level` is `informational` by
 * default; `critical` keeps flashing and bouncing until the window or the app comes forward.
 * `Unsupported` on the web and on phones.
 */
export const requestAttention = <B = Component.Noop, C = Component.Noop>(
  window: string,
  on: boolean,
  options?: { readonly level?: AttentionLevel | undefined } & Done<B, C>
) =>
  Attention.make({ window, on, ...(options?.level === undefined ? {} : { level: options.level }) }).pipe(
    Command.match(done(options))
  )

/** The title bar's double click: macOS zooms the window, elsewhere it maximizes or restores. */
export const zoom = <B = Component.Noop, C = Component.Noop>(window: string, handlers?: Done<B, C>) =>
  Zoom.make({ window }).pipe(Command.match(done(handlers)))

/**
 * macOS window tabs: `merge` gathers the windows of the same `tabbingIdentifier` as tabs,
 * `toggleBar` shows or hides the tab bar. Answers whether AppKit did it; `Unsupported` elsewhere.
 */
export const tabs = <B, C>(window: string, action: "merge" | "toggleBar", handlers: Handlers<boolean, B, C>) =>
  Tabs.make({ window, action }).pipe(Command.match(handle(handlers)))

/** Adds the window `other` as a tab beside `window` (macOS). */
export const addTab = <B, C>(window: string, other: string, handlers: Handlers<boolean, B, C>) =>
  Tabs.make({ window, action: "add", other }).pipe(Command.match(handle(handlers)))

/**
 * Moves the pointer to `x`, `y` in the window's points. Fails where the system refuses, such as
 * Wayland without the pointer over the window, and on phones and the web.
 */
export const movePointer = <B = Component.Noop, C = Component.Noop>(
  window: string,
  at: { readonly x: number; readonly y: number },
  handlers?: Done<B, C>
) => MovePointer.make({ window, x: at.x, y: at.y }).pipe(Command.match(done(handlers)))

/**
 * Moves the window with the pointer, or resizes it from `edge`, until the button comes up: for a
 * title bar or a grip the app draws. Send it from a press (`onPointerDown`), while the button is
 * down; the system ignores it otherwise, and on the web and phones.
 */
export const drag = <B = Component.Noop, C = Component.Noop>(
  window: string,
  options?: { readonly edge?: ResizeEdge | undefined } & Done<B, C>
) =>
  Drag.make({ window, ...(options?.edge === undefined ? {} : { edge: options.edge }) }).pipe(
    Command.match(done(options))
  )

/**
 * The cursor over the whole window whatever it hovers, until `null` gives elements their own
 * back or the pointer leaves the window: for a drag, or a busy state.
 */
export const setCursor = <B = Component.Noop, C = Component.Noop>(
  window: string,
  cursor: Rune.CursorName | null,
  handlers?: Done<B, C>
) => SetCursor.make({ window, cursor }).pipe(Command.match(done(handlers)))

/**
 * What happens to windows: focus, size, scale, placement, close requests (a message claims the
 * request and keeps the window open) and closing. In a root mounted in a window of its own
 * (`RuneHost.mountWindow`), only that window's.
 */
export const onEvent = <Msg>(
  handler: View.Handler<Msg, Rune.WindowEventPayload>,
  options?: { readonly window?: string | undefined }
): Subscription.Subscription<Msg> =>
  listen<Rune.WindowEventPayload, Msg>("@effect/ui-rune/window-event", [options?.window], "window", { handler }, {
    accept: (payload) => options?.window === undefined || payload.window === options.window,
    claim: true
  })
