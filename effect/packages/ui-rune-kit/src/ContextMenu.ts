import type { Rune } from "@effect/ui-rune"
import * as Struct from "effect/Struct"
import type * as Component from "effect/ui/Component"
import type * as View from "effect/ui/View"
import { Menu, type MenuEvents, MenuProps } from "./Menu.ts"

export const ContextMenuProps = MenuProps.mapFields(
  Struct.omit(["modal", "openOnHover", "delay", "closeParentOnEsc", "parentItem", "triggerId", "openMethod", "openReason"])
)
export type ContextMenuProps = typeof ContextMenuProps.Type

type MenuParts = Component.Headless.Parts<typeof Menu>

export type ContextMenuParts = Omit<MenuParts, "trigger" | "contextTrigger" | "submenuTrigger" | "nested"> & {
  readonly trigger: MenuParts["contextTrigger"]
}

const omitted = ["trigger", "contextTrigger", "submenuTrigger", "nested"] as const

/**
 * A menu that opens at the pointer on a secondary press (right-click, the Menu key or
 * Shift+F10) over its `trigger` area. Its parts, items and events are the `Menu`'s.
 */
export const ContextMenu = <Msg, RV = never>(
  h: Rune.H<Msg>,
  options: View.Child.Options<ContextMenuProps, MenuEvents, NoInfer<Msg>> & {
    readonly view: (parts: ContextMenuParts) => View.Content<NoInfer<Msg>, RV>
  }
) =>
  Menu(h, {
    ...options,
    view: (menu: MenuParts) => options.view({ ...Struct.omit(menu, omitted), trigger: menu.contextTrigger })
  } as any) as ReturnType<typeof Menu<Msg, RV, never>>
