import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { listen, register, ServiceError, type ServiceError as ServiceErrorType } from "./internal/services.ts"

/** A menu item that sends `message` when picked, a separator, or a submenu. */
export type MenuItem<Msg> =
  | {
    readonly label: string
    readonly message: Msg
    /** Stable across renders; the item's position without one. */
    readonly id?: string | undefined
    readonly enabled?: boolean | undefined
    readonly checked?: boolean | undefined
    /** A shortcut shown beside it, such as `mod+shift+k` (`mod` is Command on macOS). */
    readonly shortcut?: string | undefined
  }
  | { readonly separator: true }
  | { readonly label: string; readonly items: ReadonlyArray<MenuItem<Msg>>; readonly enabled?: boolean | undefined }

/** An item as the host sees it, without its message. */
export interface MenuEntry {
  readonly id?: string
  readonly label?: string
  readonly enabled?: boolean
  readonly checked?: boolean
  readonly shortcut?: string
  readonly separator?: boolean
  readonly items?: ReadonlyArray<MenuEntry>
}

/** The host's form of `items`, with ids. */
export const describe = <Msg>(items: ReadonlyArray<MenuItem<Msg>>, path = ""): ReadonlyArray<MenuEntry> =>
  items.map((item, i): MenuEntry => {
    if ("separator" in item) return { separator: true }
    if ("items" in item) return { label: item.label, enabled: item.enabled ?? true, items: describe(item.items, `${path}${i}/`) }
    return {
      id: item.id ?? `${path}${i}`,
      label: item.label,
      enabled: item.enabled ?? true,
      checked: item.checked ?? false,
      ...(item.shortcut === undefined ? {} : { shortcut: item.shortcut })
    }
  })

/** The message of the item `id` names. */
export const find = <Msg>(items: ReadonlyArray<MenuItem<Msg>>, id: string, path = ""): Msg | undefined => {
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    if ("separator" in item) continue
    if ("items" in item) {
      const found = find(item.items, id, `${path}${i}/`)
      if (found !== undefined) return found
    } else if ((item.id ?? `${path}${i}`) === id) return item.message
  }
  return undefined
}

export class Popup extends Command.Service<Popup>()("RuneMenu.popup", {
  args: { items: Schema.Unknown, x: Schema.optional(Schema.Number), y: Schema.optional(Schema.Number), anchor: Schema.optional(Schema.String) },
  success: Schema.Option(Schema.String),
  error: ServiceError
}) {}
export class ResolvePopup extends Command.Service<ResolvePopup>()("RuneMenu.resolvePopup", {
  args: { id: Schema.NullOr(Schema.String) },
  error: ServiceError
}) {}
export class ResolveFieldMenu extends Command.Service<ResolveFieldMenu>()("RuneMenu.resolveFieldMenu", {
  args: { id: Schema.NullOr(Schema.String) },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneMenuPopup: Popup
    readonly RuneMenuResolvePopup: ResolvePopup
    readonly RuneMenuResolveFieldMenu: ResolveFieldMenu
  }
}

register(Popup, "popupMenu", (ok) => Option.fromNullishOr(ok))
register(ResolvePopup, "popupResolve")
register(ResolveFieldMenu, "fieldMenuResolve")

/**
 * Opens a native popup or context menu at `at` (window points, as `contextmenu` gives them) or
 * under the element `anchor` names, and sends the picked item's message; nothing when it is
 * dismissed. Browsers draw it in the page; with `inWindowMenus` the app draws it.
 */
export const popup = <Msg, C = Component.Noop>(
  items: ReadonlyArray<MenuItem<Msg>>,
  options: {
    readonly at?: { readonly x: number; readonly y: number } | undefined
    readonly anchor?: string | undefined
    readonly onFailure?: ((error: ServiceErrorType) => C) | undefined
  }
) =>
  Popup.make({ items: describe(items), x: options.at?.x, y: options.at?.y, anchor: options.anchor }).pipe(
    Command.match({
      onSuccess: (picked) => Option.match(picked, { onNone: () => Component.noop, onSome: (id) => find(items, id) ?? Component.noop }),
      onFailure: (error) => options.onFailure?.(error) ?? (Component.noop as C)
    })
  )

/** A popup menu the app draws itself (`inWindowMenus`): its items and where it opens. */
export interface PopupRequest {
  readonly items: ReadonlyArray<MenuEntry>
  readonly x: number
  readonly y: number
}

/**
 * Popup menus Rune asks the app to draw in the window (`App.options.inWindowMenus`, and Linux).
 * A message claims the request; answer it with `resolvePopup`. Unclaimed, it closes at once.
 */
export const onPopupRequest = <Msg>(handler: View.Handler<Msg, PopupRequest>): Subscription.Subscription<Msg> =>
  listen<PopupRequest, Msg>("@effect/ui-rune/popup-request", [], "popupmenu", { handler }, { claim: true })

/**
 * Rune closed the popup menu the app claimed before the app answered: the window lost focus,
 * its anchor went away, or a newer menu took its place. Take the drawn menu down.
 */
export const onPopupClosed = <Msg>(handler: View.Handler<Msg, {}>): Subscription.Subscription<Msg> =>
  listen<{}, Msg>("@effect/ui-rune/popup-closed", [], "popupmenuclosed", { handler })

/** Answers a popup request with the picked item's id, or `null` when dismissed. */
export const resolvePopup = (id: string | null) =>
  ResolvePopup.make({ id }).pipe(Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop }))

/** A text field's own menu (Cut, Copy, Paste, Select All, spelling) for the app to draw. */
export interface FieldMenuRequest extends PopupRequest {
  /** The field's `id`. */
  readonly field?: string | undefined
}

/**
 * Text field menus Rune asks the app to draw (Linux, and with `App.options.inWindowMenus`). A
 * message claims the request; answer it with `resolveFieldMenu`, which runs the picked action on
 * the field. Unclaimed, it closes at once.
 */
export const onFieldMenu = <Msg>(handler: View.Handler<Msg, FieldMenuRequest>): Subscription.Subscription<Msg> =>
  listen<FieldMenuRequest, Msg>("@effect/ui-rune/field-menu", [], "fieldmenu", { handler }, { claim: true })

/** Answers a field menu request with the picked item's id (`cut`, `copy`...), or `null`. */
export const resolveFieldMenu = (id: string | null) =>
  ResolveFieldMenu.make({ id }).pipe(Command.match({ onSuccess: () => Component.noop, onFailure: () => Component.noop }))

export interface Menu<Msg> {
  /** A top-level menu's title; empty or absent for the app menu. */
  readonly title?: string | undefined
  readonly items: ReadonlyArray<MenuItem<Msg>>
}

let barsLive = 0

/**
 * The menu bar (macOS), the windows' menu bars (Windows) or the iPad's menu and the shortcuts a
 * hardware keyboard lists (iOS) while subscribed, sending each picked item's message. Elsewhere
 * it does nothing.
 */
export const menuBar = <Msg>(menus: ReadonlyArray<Menu<Msg>>): Subscription.Subscription<Msg> => {
  const described = menus.map((m) => ({ title: m.title ?? "", items: describe(m.items) }))
  return listen<{ readonly menu: string; readonly item: string }, Msg>(
    "@effect/ui-rune/menu-bar",
    [JSON.stringify(described)],
    "menu",
    {
      handler: (p: { readonly menu: string; readonly item: string }) => {
        for (const m of menus) {
          const found = find(m.items, p.item)
          if (found !== undefined) return found
        }
        return undefined
      }
    },
    {
      accept: (p) => p.menu === "app",
      start: (host) => {
        barsLive++
        void host.call("appMenu", { menus: described })
      },
      stop: (host) => {
        barsLive--
        // A changed menu restarts the Subscription: the new one is in by the microtask.
        void Promise.resolve().then(() => {
          if (barsLive === 0) void host.call("appMenu", { menus: [] })
        })
      }
    }
  )
}
