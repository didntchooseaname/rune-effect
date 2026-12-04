import type * as Subscription from "effect/ui/Subscription"
import { listen } from "./internal/services.ts"
import { describe, find, type MenuItem } from "./RuneMenu.ts"

export interface TrayItem<Msg> {
  /** Names the item; one item per id. */
  readonly id: string
  /** Text beside the icon (macOS, Linux). */
  readonly title?: string | undefined
  readonly tooltip?: string | undefined
  /** PNG bytes; a plain disc without. */
  readonly icon?: Uint8Array | undefined
  /** A flat menu: actions, checkable items and separators. */
  readonly menu?: ReadonlyArray<MenuItem<Msg>> | undefined
  /** Sent on a primary click. */
  readonly onActivate?: Msg | undefined
}

interface TrayPayload {
  readonly tray: string
  readonly type: "activate" | "menu"
  readonly item?: string
}

const live = new Map<string, number>()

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
    menu: describe(spec.menu ?? [])
  }
  return listen<TrayPayload, Msg>(
    "@effect/ui-rune/tray",
    [spec.id, JSON.stringify({ ...wire, icon: spec.icon?.length })],
    "tray",
    { handler: (p: TrayPayload) => p.type === "menu" ? find(spec.menu ?? [], p.item ?? "") : spec.onActivate },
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
