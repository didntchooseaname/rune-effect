import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { directionRead, logicalKey, rightToLeft } from "./internal/direction.ts"
import { wait } from "./internal/menu.ts"
import { layout, ownId, reading } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const NavigationMenuProps = Schema.Struct({
  value: Schema.NullOr(Schema.String),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  delay: Schema.optional(Schema.Number),
  closeDelay: Schema.optional(Schema.Number),
  side: Schema.optional(Schema.Literals(["top", "bottom", "left", "right"])),
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
  sideOffset: Schema.optional(Schema.Number),
  id: Schema.optional(Schema.String)
})
export type NavigationMenuProps = typeof NavigationMenuProps.Type

export const NavigationMenuOpenReason = Schema.Literals(["trigger-press", "trigger-hover", "list-navigation"])
export type NavigationMenuOpenReason = typeof NavigationMenuOpenReason.Type

export const NavigationMenuDismissReason = Schema.Literals(["trigger-press", "trigger-hover", "outside-press", "escape-key", "link-press"])
export type NavigationMenuDismissReason = typeof NavigationMenuDismissReason.Type

export const NavigationMenuEvents = UiSchema.TaggedEnum({
  RequestedClose: { reason: NavigationMenuDismissReason },
  RequestedOpen: { value: Schema.String, reason: NavigationMenuOpenReason }
})
export type NavigationMenuEvents = typeof NavigationMenuEvents.Type

const NavigationMenuModel = Schema.Struct({
  pending: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(NavigationMenuOpenReason),
  trigger: Schema.NullOr(Schema.String),
  // A trigger pressed closed doesn't reopen on hover until another trigger is hovered.
  pressedClosed: Schema.NullOr(Schema.String),
  // The panel an outside press closed: the same press may land on its trigger next.
  dismissed: Schema.NullOr(Schema.String)
})

const NavigationMenuMessage = UiSchema.TaggedEnum({
  PressedTrigger: { value: Schema.String },
  KeyedTrigger: { value: Schema.String },
  HoveredTrigger: { value: Schema.String, inside: Schema.Boolean },
  HoveredPopup: { inside: Schema.Boolean },
  CompletedWaitBeforeOpening: {},
  CompletedWaitBeforeClosing: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  PressedLink: {}
})

const WaitBeforeOpening = wait("NavigationMenu.WaitBeforeOpening", NavigationMenuMessage.CompletedWaitBeforeOpening)
const WaitBeforeClosing = wait("NavigationMenu.WaitBeforeClosing", NavigationMenuMessage.CompletedWaitBeforeClosing)

/**
 * Site navigation whose triggers open panels of links. The consumer owns the open trigger's
 * `value` and draws the panel for it inside the popup. Resting the pointer on a trigger opens
 * its panel; with one open, moving to another trigger switches at once.
 */
export const NavigationMenu = Rune.component({
  name: "NavigationMenu",
  props: NavigationMenuProps,
  model: NavigationMenuModel,
  message: NavigationMenuMessage,
  events: NavigationMenuEvents,
  reads: directionRead
}).make({
  init: () => ({ pending: null, reason: null, trigger: null, pressedClosed: null, dismissed: null }),
  update: ($, message) => {
    const open = (value: string, reason: NavigationMenuOpenReason) =>
      $.evolve({ pending: () => null, reason: () => reason, pressedClosed: () => null, dismissed: () => null })
        .run(Command.interrupt(WaitBeforeOpening), Command.interrupt(WaitBeforeClosing))
        .emit(NavigationMenuEvents.RequestedOpen({ value, reason }))
    const close = (reason: NavigationMenuDismissReason) =>
      $.evolve({ pending: () => null, reason: () => null })
        .run(Command.interrupt(WaitBeforeOpening), Command.interrupt(WaitBeforeClosing))
        .emit(NavigationMenuEvents.RequestedClose({ reason }))
    const current = $.props.value
    switch (message._tag) {
      case "PressedTrigger":
        if ($.model.dismissed === message.value) return $.evolve({ dismissed: () => null, pressedClosed: () => message.value })
        return current === message.value
          ? close("trigger-press").evolve({ pressedClosed: () => message.value })
          : open(message.value, "trigger-press")
      case "KeyedTrigger":
        return current === message.value ? $.model : open(message.value, "list-navigation")
      case "HoveredTrigger":
        if (!message.inside) {
          const stop = $.evolve({ pending: () => null }).run(Command.interrupt(WaitBeforeOpening))
          return current !== null && $.model.reason === "trigger-hover"
            ? stop.run(WaitBeforeClosing.make({ delay: $.props.closeDelay ?? 50 }))
            : stop
        }
        if (current === message.value) return $.run(Command.interrupt(WaitBeforeClosing))
        if ($.model.pressedClosed === message.value) return $.model
        if (current !== null) return open(message.value, "trigger-hover")
        return $.evolve({ pending: () => message.value, pressedClosed: () => null, dismissed: () => null })
          .run(WaitBeforeOpening.make({ delay: $.props.delay ?? 50 }))
      case "HoveredPopup":
        return message.inside
          ? $.run(Command.interrupt(WaitBeforeClosing))
          : current !== null && $.model.reason === "trigger-hover"
          ? $.run(WaitBeforeClosing.make({ delay: $.props.closeDelay ?? 50 }))
          : $.model
      case "CompletedWaitBeforeOpening":
        return $.model.pending === null || current === $.model.pending ? $.model : open($.model.pending, "trigger-hover")
      case "CompletedWaitBeforeClosing":
        return current === null ? $.model : close("trigger-hover")
      case "Dismissed":
        return current === null
          ? $.model
          : message.reason === "escape"
          ? close("escape-key")
          : close("outside-press").evolve({ dismissed: () => current })
      case "PressedLink":
        return current === null ? $.model : close("link-press")
    }
  },
  parts: (p) => {
    const props = p.props
    const orientation = props.orientation ?? "horizontal"
    const popupId = props.id ?? p.id("popup")
    const triggers = new Map<string, string>()
    const triggerId = (value: string) => triggers.get(value) ?? p.id("trigger", value)
    const side = props.side ?? (orientation === "horizontal" ? "bottom" : "right")
    const align = props.align ?? "start"
    const opens = orientation === "horizontal" ? "ArrowDown" : "ArrowRight"
    const triggerPart = p.part(layout, (b, value: string, id: string, disabled: boolean) => {
      const open = props.value === value
      const el = b.style({ id, role: "button", expanded: open, disabled, focusable: !disabled, ...(open ? { controls: popupId } : {}) })
      return disabled
        ? el
        : el.on("press", NavigationMenuMessage.PressedTrigger({ value }))
          .on("hover", (h) => NavigationMenuMessage.HoveredTrigger({ value, inside: h.inside }))
          .on("keydown", (k) => (logicalKey(k.key, rightToLeft(p.reads.provider)) === opens ? NavigationMenuMessage.KeyedTrigger({ value }) : escape(k.key)), { preventDefault: true })
    })
    // The popup isn't modal, so Escape is also heard where focus is: on a trigger or in the popup.
    const escape = (key: string) => (key === "Escape" && props.value !== null ? NavigationMenuMessage.Dismissed({ reason: "escape" }) : undefined)
    const linkPart = p.part(layout, (b, active: boolean, close: boolean) => {
      const el = b.style({ role: "link", focusable: true, ...(active ? { selected: true } : {}) })
      return close ? el.on("press", NavigationMenuMessage.PressedLink()) : el
    })
    return {
      value: props.value,
      open: props.value !== null,
      side,
      align,
      root: p.part(layout, (b) => b.style({ role: "navigation" })),
      list: p.part(layout, (b) => b.style({ focusGroup: true, orientation })),
      item: p.part(layout, (b) => b),
      trigger: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly value: string
        readonly disabled?: boolean | undefined
      }) => {
        const id = ownId(o.element) ?? triggerId(o.value)
        triggers.set(o.value, id)
        return triggerPart(o.element as any, o.value, id, o.disabled === true) as ReturnType<B["attr"]>
      },
      link: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly active?: boolean | undefined
        readonly closeOnClick?: boolean | undefined
      }) => linkPart(o.element as any, o.active === true, o.closeOnClick !== false) as ReturnType<B["attr"]>,
      positioner: p.part(layout, (b) =>
        b.style({
          layer: true,
          ...(props.value === null ? {} : { anchor: triggerId(props.value) }),
          side,
          anchorAlign: align,
          anchorGap: props.sideOffset ?? 6,
          anchorFit: true
        })
          .on("dismiss", (d) => NavigationMenuMessage.Dismissed({ reason: d.reason }))
          .on("keydown", (k) => escape(k.key), { preventDefault: true })
          .on("hover", (h) => NavigationMenuMessage.HoveredPopup({ inside: h.inside }))),
      popup: reading(
        p.part(layout, (b, id: string) => b.style({ id, ...Motion.drops })),
        (b) => ownId(b) ?? popupId
      ),
      viewport: p.part(layout, (b) => b),
      arrow: p.part(layout, (b) => b)
    }
  }
})
