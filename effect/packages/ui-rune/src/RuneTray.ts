import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Subscription from "effect/ui/Subscription"
import { listen, register, ServiceError } from "./internal/services.ts"
import { describe, find, type MenuItem } from "./RuneMenu.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

export interface TrayItem<Msg> {
  /** Names the item; one item per id. */
  readonly id: string
  /** Text beside the icon (macOS, Linux). */
  readonly title?: string | undefined
  readonly tooltip?: string | undefined
  /** What a screen reader says for it (macOS; Windows while there is no tooltip). */
  readonly accessibilityLabel?: string | undefined
  /** PNG bytes; a plain disc without. */
  readonly icon?: Uint8Array | undefined
  /** Actions, checkable items, separators and submenus, with their shortcuts shown. */
  readonly menu?: ReadonlyArray<MenuItem<Msg>> | undefined
  /** A primary click opens the menu as well, instead of sending `onActivate`. */
  readonly menuOnPrimaryClick?: boolean | undefined
  /** Sent on a primary click. */
  readonly onActivate?: Msg | undefined
  /** Sent as the menu is about to open. */
  readonly onMenuOpened?: Msg | undefined
  /**
   * Whether a tray host shows the item, once that is known and on each change (Linux, Windows:
   * a desktop may have no tray, or its tray may restart).
   */
  readonly onHostChanged?: ((shown: boolean) => Msg | undefined) | undefined
  /**
   * Files dropped on the item, as paths (macOS). With it the item takes file drags; without it
   * a drag passes it by.
   */
  readonly onFilesDropped?: ((files: ReadonlyArray<string>) => Msg | undefined) | undefined
}

interface TrayPayload {
  readonly tray: string
  readonly type: "activate" | "menu" | "menuopened" | "host" | "files"
  readonly item?: string
  readonly shown?: boolean
  readonly files?: ReadonlyArray<string>
}

export class HostShown extends Command.Service<HostShown>()("RuneTray.hostShown", {
  args: { id: Schema.String },
  success: Schema.Option(Schema.Boolean),
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneTrayHostShown: HostShown
  }
}

register(HostShown, "trayHost", (ok): Option.Option<boolean> => typeof ok === "boolean" ? Option.some(ok) : Option.none())

/** Whether a tray host shows the item `id` now; none until the system says. */
export const hostShown = <B, C>(id: string, handlers: Handlers<Option.Option<boolean>, B, C>) =>
  HostShown.make({ id }).pipe(Command.match(handle(handlers)))

const live = new Map<string, number>()

const message = <Msg>(spec: TrayItem<Msg>, p: TrayPayload): Msg | undefined => {
  switch (p.type) {
    case "menu":
      return find(spec.menu ?? [], p.item ?? "")
    case "menuopened":
      return spec.onMenuOpened
    case "host":
      return spec.onHostChanged?.(p.shown === true)
    case "files":
      return spec.onFilesDropped?.(p.files ?? [])
    default:
      return spec.onActivate
  }
}

/**
 * A tray icon (Windows), status item (macOS) or StatusNotifierItem (Linux) while subscribed,
 * sending its menu items' messages and `onActivate`. Where the system has none it does nothing.
 */
export const item = <Msg>(spec: TrayItem<Msg>): Subscription.Subscription<Msg> => {
  const wire = {
    id: spec.id,
    title: spec.title ?? "",
    tooltip: spec.tooltip ?? spec.title ?? "",
    icon: spec.icon,
    menu: describe(spec.menu ?? []),
    ...(spec.accessibilityLabel === undefined ? {} : { accessibilityLabel: spec.accessibilityLabel }),
    ...(spec.menuOnPrimaryClick === undefined ? {} : { menuOnPrimaryClick: spec.menuOnPrimaryClick }),
    ...(spec.onFilesDropped === undefined ? {} : { acceptFileDrops: true })
  }
  return listen<TrayPayload, Msg>(
    "@effect/ui-rune/tray",
    [spec.id, JSON.stringify({ ...wire, icon: spec.icon?.length })],
    "tray",
    { handler: (p: TrayPayload) => message(spec, p) },
    {
      accept: (p) => p.tray === spec.id,
      start: (host) => {
        live.set(spec.id, (live.get(spec.id) ?? 0) + 1)
        void host.call("tray", wire)
      },
      stop: (host) => {
        live.set(spec.id, (live.get(spec.id) ?? 1) - 1)
        // A changed item restarts the Subscription: the new one updates it in place.
        void Promise.resolve().then(() => {
          if ((live.get(spec.id) ?? 0) <= 0) {
            live.delete(spec.id)
            void host.call("trayRemove", { id: spec.id })
          }
        })
      }
    }
  )
}
