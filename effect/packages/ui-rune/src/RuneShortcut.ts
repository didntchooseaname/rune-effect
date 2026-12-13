import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Subscription from "effect/ui/Subscription"
import {
  failureOf,
  holder,
  listen,
  register,
  ServiceError,
  type ServiceError as ServiceErrorType
} from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** A shortcut that works while another app is in front. */
export interface GlobalShortcut<Msg> {
  /** Names it; on Wayland also its id in the desktop's shortcut settings. */
  readonly id: string
  /** A chord such as `mod+shift+space` (`mod` is Command on macOS, Ctrl elsewhere). */
  readonly accelerator?: string | undefined
  /** Instead of a chord, a modifier pressed twice: `alt`, `rightAlt`, `shift`, `ctrl`, `super`... */
  readonly doublePress?: string | undefined
  /** The most milliseconds between the two presses; 350 by default. */
  readonly within?: number | undefined
  /** What the desktop's consent dialog and settings call it (Wayland). */
  readonly description?: string | undefined
  readonly onPress?: Msg | undefined
  /** Sent when the keys come up (hold to talk); asks the system for releases too. */
  readonly onRelease?: Msg | undefined
  /** Sent when the system won't hold it: another app has it, the person declined, or none here. */
  readonly onFailure?: ((error: ServiceErrorType) => Msg) | undefined
}

interface ShortcutPayload {
  readonly id: string
  readonly phase: "pressed" | "released" | "failed"
  readonly error?: string
  readonly message?: string
}

const held = holder()

/**
 * Holds a global shortcut while subscribed: macOS, Windows, X11 and the GlobalShortcuts portal
 * on Wayland (which asks the person first). Browsers have none (`onFailure` hears `Unsupported`).
 */
export const global = <Msg>(spec: GlobalShortcut<Msg>): Subscription.Subscription<Msg> => {
  const wire = {
    id: spec.id,
    accelerator: spec.accelerator,
    doublePress: spec.doublePress,
    within: spec.within,
    description: spec.description ?? "",
    hold: spec.onRelease !== undefined
  }
  return listen<ShortcutPayload, Msg>(
    "@effect/ui-rune/shortcut",
    [spec.id, JSON.stringify(wire)],
    "shortcut",
    {
      handler: (p: ShortcutPayload) =>
        p.phase === "pressed"
          ? spec.onPress
          : p.phase === "released"
          ? spec.onRelease
          : spec.onFailure?.(failureOf("shortcutRegister", p.error, p.message))
    },
    {
      accept: (p) => p.id === spec.id,
      start: (host, _, deliver) => {
        held.hold(spec.id)
        void host.call("shortcutRegister", wire).then((raw: any) => {
          if (raw?.error !== undefined) deliver({ id: spec.id, phase: "failed", error: raw.error, message: raw.message })
        }, (cause: unknown) =>
          deliver({
            id: spec.id,
            phase: "failed",
            error: "failed",
            message: cause instanceof Error ? cause.message : String(cause)
          }))
      },
      stop: (host) => held.release(spec.id, () => void host.call("shortcutRemove", { id: spec.id }).catch(() => {}))
    }
  )
}

export class Owner extends Command.Service<Owner>()("RuneShortcut.owner", {
  args: { accelerator: Schema.String },
  success: Schema.Option(Schema.String),
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneShortcutOwner: Owner
  }
}

register(Owner, "shortcutOwner", (ok) => Option.fromNullishOr(ok))

/**
 * Who holds `accelerator`, when the system can say: this app, another Rune app in it, or a
 * system shortcut on macOS ("Spotlight"). Ask after a refusal to name the owner.
 */
export const owner = <B, C>(accelerator: string, handlers: Handlers<Option.Option<string>, B, C>) =>
  Owner.make({ accelerator }).pipe(Command.match(handle(handlers)))
