import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import { MenubarKey, MenubarMessage, MenubarReport, MenubarShared } from "./internal/menu.ts"
import { layout } from "./internal/parts.ts"

export const MenubarProps = Schema.Struct({
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  modal: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean)
})
export type MenubarProps = typeof MenubarProps.Type

const MenubarModel = Schema.Struct({ current: Schema.NullOr(Schema.String) })

const hasOpen = (collected: ReadonlyArray<typeof MenubarReport.Type>) => collected.some((r) => r.open && r.trigger !== null)

/**
 * A bar of menu triggers that arrow keys move between. Opening one of its menus closes the
 * other. With `modal: false` the open menu doesn't block the bar, so resting the pointer on
 * another trigger switches to its menu; a modal one closes on a press outside instead.
 */
export const Menubar = Rune.component({
  name: "Menubar",
  props: MenubarProps,
  model: MenubarModel,
  message: MenubarMessage,
  shares: {
    key: MenubarKey,
    value: ({ collected, model, props }) => ({
      orientation: props.orientation ?? "horizontal",
      modal: props.modal !== false,
      disabled: props.disabled === true,
      hasSubmenuOpen: hasOpen(collected),
      current: model.current
    }),
    schema: MenubarShared,
    receives: ["Opened", "Closed"],
    collects: { schema: MenubarReport }
  }
}).make({
  init: () => ({ current: null }),
  update: {
    Opened: ($, m) => $.evolve({ current: () => m.trigger }),
    Closed: ($, m) => ($.model.current === m.trigger ? $.evolve({ current: () => null }) : $.model)
  },
  parts: (p) => {
    const orientation = p.props.orientation ?? "horizontal"
    const disabled = p.props.disabled === true
    return {
      orientation,
      modal: p.props.modal !== false,
      disabled,
      hasSubmenuOpen: hasOpen(p.collected),
      root: p.part(layout, (b) => b.style({ role: "menubar", focusGroup: true, orientation, disabled }))
    }
  }
})
