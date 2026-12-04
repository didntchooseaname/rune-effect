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
  fullScreen: Schema.Boolean
})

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

export class Attention extends Command.Service<Attention>()("RuneWindow.attention", {
  args: { window: Schema.String, on: Schema.Boolean },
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
  }
}

register(Update, "windowUpdate", () => undefined, (a) => ({ ...(a.options as object), window: a.window, center: a.center }))
register(Focus, "windowFocus")
register(Close, "windowClose")
register(Minimize, "windowMinimize")
register(Info, "windowInfo", (ok) => Option.fromNullishOr(ok))
register(Badge, "badge")
register(Attention, "windowAttention")

type Done<B, C> = Partial<Handlers<void, B, C>>

const done = <B, C>(handlers: Done<B, C> | undefined) =>
  handle(handlers?.onSuccess && handlers.onFailure ? (handlers as Handlers<void, B, C>) : undefined)

/**
 * Changes the window keyed `window` (`main`, or a `window` element's `id`): title, size, limits,
 * position (`center: true` centers it), always on top, full screen, maximized, backdrop, colour
 * scheme, keeping the display awake, its aspect ratio, its document, screen capture and clicks
 * (`null` clears `aspectRatio` and `representedFile`).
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
export const info = <B, C>(window: string, handlers: Handlers<Option.Option<Rune.WindowPlacement>, B, C>) =>
  Info.make({ window }).pipe(Command.match(handle(handlers)))

/**
 * The count on the app's Dock or taskbar button (0 for none) and, on Windows, its progress
 * state. `label` is what a screen reader says for the count.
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
 * Flashes the window's taskbar button until the window comes to the front (`on: false` stops
 * it), for something that needs the person. Windows only: `Unsupported` elsewhere.
 */
export const requestAttention = <B = Component.Noop, C = Component.Noop>(
  window: string,
  on: boolean,
  handlers?: Done<B, C>
) => Attention.make({ window, on }).pipe(Command.match(done(handlers)))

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
