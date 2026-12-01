import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import * as UiSchema from "effect/ui/UiSchema"

export const MenubarMessage = UiSchema.TaggedEnum({
  Opened: { trigger: Schema.String },
  Closed: { trigger: Schema.String }
})

export const MenubarShared = Schema.Struct({
  orientation: Schema.Literals(["horizontal", "vertical"]),
  modal: Schema.Boolean,
  disabled: Schema.Boolean,
  hasSubmenuOpen: Schema.Boolean,
  current: Schema.NullOr(Schema.String)
})

export const MenubarReport = Schema.Struct({ open: Schema.Boolean, trigger: Schema.NullOr(Schema.String) })

// Menus name the menubar by its key, so a menu outside one doesn't bundle `Menubar`.
export const MenubarKey = Component.sharedKey({
  name: "Menubar",
  schema: MenubarShared,
  message: MenubarMessage,
  receives: ["Opened", "Closed"],
  reports: MenubarReport
})

/** A command that waits `delay` milliseconds, then sends `done`; a new run replaces the last. */
export const wait = <A>(name: string, done: () => A) =>
  Command.make(name, { args: { delay: Schema.Number }, mode: "switch" }, ({ delay }) =>
    Effect.as(Effect.sleep(Duration.millis(Math.max(0, delay))), done()))
