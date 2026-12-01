import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { directionRead, logicalKey, rightToLeft } from "./internal/direction.ts"
import { MenubarKey, MenubarMessage, wait } from "./internal/menu.ts"
import { layout, ownId, reading } from "./internal/parts.ts"

export const MenuItem = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  disabled: Schema.optional(Schema.Boolean),
  checked: Schema.optional(Schema.Boolean)
})
export type MenuItem = typeof MenuItem.Type

export const MenuInteraction = Schema.Literals(["mouse", "touch", "pen", "keyboard"])
export type MenuInteraction = typeof MenuInteraction.Type

export const MenuChangeReason = Schema.Literals([
  "trigger-press",
  "trigger-hover",
  "trigger-focus",
  "list-navigation",
  "item-press",
  "outside-press",
  "escape-key",
  "focus-out",
  "sibling-open",
  "cancel-open",
  "none"
])
export type MenuChangeReason = typeof MenuChangeReason.Type

export const MenuHighlightReason = Schema.Literals(["keyboard", "pointer", "none"])
export type MenuHighlightReason = typeof MenuHighlightReason.Type

export const MenuProps = Schema.Struct({
  open: Schema.Boolean,
  items: Schema.Array(MenuItem),
  side: Schema.optional(Schema.Literals(["top", "bottom", "left", "right"])),
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
  sideOffset: Schema.optional(Schema.Number),
  disabled: Schema.optional(Schema.Boolean),
  modal: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"])),
  highlightItemOnHover: Schema.optional(Schema.Boolean),
  closeParentOnEsc: Schema.optional(Schema.Boolean),
  openOnHover: Schema.optional(Schema.Boolean),
  delay: Schema.optional(Schema.Number),
  parentItem: Schema.optional(Schema.String),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  openMethod: Schema.optional(MenuInteraction),
  openReason: Schema.optional(MenuChangeReason),
  id: Schema.optional(Schema.String)
})
export type MenuProps = typeof MenuProps.Type

export const MenuEvents = UiSchema.TaggedEnum({
  Highlighted: { value: Schema.NullOr(Schema.String), reason: MenuHighlightReason },
  Picked: { value: Schema.String, checked: Schema.optional(Schema.Boolean) },
  RequestedClose: { reason: MenuChangeReason },
  RequestedOpen: { reason: MenuChangeReason, triggerId: Schema.NullOr(Schema.String) }
})
export type MenuEvents = typeof MenuEvents.Type

const MenuShared = Schema.Struct({
  open: Schema.Boolean,
  active: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(MenuChangeReason),
  disabled: Schema.Boolean,
  orientation: Schema.Literals(["horizontal", "vertical"])
})

const Submenu = Schema.Struct({ item: Schema.String, open: Schema.Boolean })

const ItemKind = Schema.Literals(["item", "checkbox", "radio"])

const MenuModel = Schema.Struct({
  highlighted: Schema.NullOr(Schema.String),
  focus: Schema.NullOr(Schema.String),
  trigger: Schema.NullOr(Schema.String),
  pending: Schema.NullOr(Schema.String),
  point: Schema.NullOr(Schema.Tuple([Schema.Number, Schema.Number])),
  closeReason: Schema.NullOr(MenuChangeReason),
  refocus: Schema.Boolean
})

const MenuMessage = UiSchema.TaggedEnum({
  PressedTrigger: { trigger: Schema.String },
  KeyedTrigger: { trigger: Schema.String },
  HoveredTrigger: { trigger: Schema.String, inside: Schema.Boolean },
  CompletedWaitBeforeHoverOpen: {},
  FocusedTrigger: {},
  OpenedContext: { x: Schema.Number, y: Schema.Number },
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) },
  HighlightedItem: { value: Schema.String, reason: MenuHighlightReason },
  PressedItem: { value: Schema.String, kind: ItemKind, close: Schema.Boolean },
  KeyedPopup: { key: Schema.String },
  RequestedCloseByChild: { reason: MenuChangeReason, item: Schema.String },
  ChangedParent: { parent: MenuShared },
  ChangedMenubar: { current: Schema.NullOr(Schema.String) }
})

const WaitBeforeHoverOpen = wait("WaitBeforeHoverOpen", MenuMessage.CompletedWaitBeforeHoverOpen)

export interface MenuTriggerOptions {
  readonly disabled?: boolean | undefined
  readonly openOnHover?: boolean | undefined
  readonly delay?: number | undefined
}

type Layout = View.PartTarget<"view" | "row" | "col">

const firstEnabled = (items: ReadonlyArray<MenuItem>) => items.find((i) => i.disabled !== true)?.value ?? null

/**
 * A button that opens a list of actions, checkbox and radio items, and submenus. The consumer
 * owns `open` and stores what `RequestedOpen` and `RequestedClose` ask for. A submenu is a
 * `Menu` with `parentItem`, drawn inside the popup and opened from an item with
 * `submenu.submenuTrigger(menu.item(...))`.
 */
export const Menu = Rune.component({
  name: "Menu",
  props: MenuProps,
  model: MenuModel,
  message: MenuMessage,
  events: MenuEvents,
  shares: {
    value: ({ model, props }) => ({
      open: props.open,
      active: model.highlighted,
      reason: model.closeReason,
      disabled: props.disabled === true,
      orientation: props.orientation ?? "vertical"
    }),
    schema: MenuShared,
    receives: ["RequestedCloseByChild"],
    collects: { schema: Submenu }
  },
  reads: {
    parent: {
      owner: "self",
      optional: true,
      report: (_model, props) => ({ item: props.parentItem ?? "", open: props.open }),
      onChange: (parent) => MenuMessage.ChangedParent({ parent })
    },
    menubar: {
      owner: MenubarKey,
      optional: true,
      report: (model, props) => ({ open: props.open, trigger: props.parentItem !== undefined ? null : model.trigger }),
      onChange: (menubar) => MenuMessage.ChangedMenubar({ current: menubar.current })
    },
    ...directionRead
  }
}).make({
  init: () => ({ highlighted: null, focus: null, trigger: null, pending: null, point: null, closeReason: null, refocus: false }),
  update: ($, message) => {
    const props = $.props
    const nested = props.parentItem !== undefined
    const parent = nested ? $.reads.parent : undefined
    const menubar = nested ? undefined : $.reads.menubar
    const disabled = props.disabled === true || parent?.disabled === true || menubar?.disabled === true
    const open = (reason: MenuChangeReason, trigger: string | null) => {
      const opened = $.evolve({ highlighted: () => null, focus: () => null, trigger: () => trigger, pending: () => null, refocus: () => false })
        .run(Command.interrupt(WaitBeforeHoverOpen))
        .emit(MenuEvents.RequestedOpen({ reason, triggerId: trigger }))
      return menubar !== undefined && trigger !== null ? opened.send(MenubarKey, MenubarMessage.Opened({ trigger })) : opened
    }
    // `up` tells the parent menu too, as picking an item closes the whole tree.
    const close = (reason: MenuChangeReason, up = false, picked?: MenuEvents) => {
      const event = MenuEvents.RequestedClose({ reason })
      const child = MenuMessage.RequestedCloseByChild({ reason, item: props.parentItem ?? "" })
      const first = up && parent !== undefined
        ? picked === undefined ? $.send("self", child).emit(event) : $.send("self", child).emit(picked).emit(event)
        : picked === undefined
        ? $.emit(event)
        : $.emit(picked).emit(event)
      const closed = first.evolve({
        highlighted: () => null,
        focus: () => null,
        pending: () => null,
        closeReason: () => reason,
        refocus: () => !nested && (reason === "item-press" || reason === "list-navigation")
      }).run(Command.interrupt(WaitBeforeHoverOpen))
      return menubar !== undefined && $.model.trigger !== null ? closed.send(MenubarKey, MenubarMessage.Closed({ trigger: $.model.trigger })) : closed
    }
    switch (message._tag) {
      case "PressedTrigger":
        if (disabled) return $.model
        return props.open && ($.model.trigger === null || $.model.trigger === message.trigger)
          ? close("trigger-press")
          : open("trigger-press", message.trigger)
      case "KeyedTrigger":
        return disabled || props.open ? $.model : open("list-navigation", message.trigger)
      case "HoveredTrigger": {
        if (disabled) return $.model
        if (!message.inside) return $.evolve({ pending: () => null }).run(Command.interrupt(WaitBeforeHoverOpen))
        if (props.open) return $.model
        if (menubar !== undefined && menubar.hasSubmenuOpen) return open("trigger-hover", message.trigger)
        return $.evolve({ pending: () => message.trigger }).run(WaitBeforeHoverOpen.make({ delay: props.delay ?? 100 }))
      }
      case "CompletedWaitBeforeHoverOpen":
        return props.open || $.model.pending === null ? $.model : open("trigger-hover", $.model.pending)
      case "FocusedTrigger":
        return $.model.refocus ? $.evolve({ refocus: () => false }) : $.model
      case "OpenedContext":
        return disabled ? $.model : open("trigger-press", null).evolve({ point: () => [message.x, message.y] as const })
      case "Dismissed": {
        if (!props.open) return $.model
        const reason = message.reason === "escape" ? "escape-key" : "outside-press"
        return close(reason, message.reason === "escape" && props.closeParentOnEsc === true)
      }
      case "HighlightedItem":
        if (!props.open || message.value === $.model.highlighted) return $.evolve({ focus: () => null })
        return $.evolve({ highlighted: () => message.value, focus: () => null })
          .emit(MenuEvents.Highlighted({ value: message.value, reason: message.reason }))
      case "PressedItem": {
        const item = props.items.find((i) => i.value === message.value)
        const submenu = $.collected.some((s) => s.item === message.value)
        if (!props.open || disabled || item === undefined || item.disabled === true || submenu) return $.model
        const picked = MenuEvents.Picked(
          message.kind === "checkbox"
            ? { value: item.value, checked: item.checked !== true }
            : message.kind === "radio"
            ? { value: item.value, checked: true }
            : { value: item.value }
        )
        return message.close ? close("item-press", true, picked) : $.emit(picked)
      }
      case "KeyedPopup":
        return nested && props.open ? close("list-navigation", true) : $.model
      case "RequestedCloseByChild":
        return message.reason === "list-navigation"
          ? $.evolve({ highlighted: () => message.item, focus: () => message.item })
          : props.open
          ? close(message.reason, true)
          : $.model
      case "ChangedParent": {
        const p = message.parent
        if (!props.open) return $.model
        if (!p.open) return close(p.reason ?? "none")
        return p.active !== null && p.active !== props.parentItem ? close("sibling-open") : $.model
      }
      case "ChangedMenubar":
        return props.open && message.current !== null && $.model.trigger !== null && message.current !== $.model.trigger
          ? close("sibling-open")
          : $.model
    }
  },
  parts: (p, model) => {
    const props = p.props
    const nested = props.parentItem !== undefined
    const parent = nested ? p.reads.parent : undefined
    const menubar = nested ? undefined : p.reads.menubar
    const disabled = props.disabled === true || parent?.disabled === true || menubar?.disabled === true
    const orientation = props.orientation ?? "vertical"
    const rtl = rightToLeft(p.reads.provider)
    const open = props.open
    const popupId = props.id ?? p.id("popup")
    let drawnTrigger = p.id("trigger")
    const anchorId = () => props.triggerId ?? model.trigger ?? drawnTrigger
    const context = model.point !== null && !nested
    let pointId = p.id("point")
    const side = props.side ?? (nested ? "right" : "bottom")
    const align = props.align ?? "start"
    const submenuOpen = p.collected.some((s) => s.open && s.item !== "")
    const highlighted = open ? model.highlighted : null
    const focusFirst = model.highlighted === null && model.focus === null ? firstEnabled(props.items) : null
    const itemOf = (value: string) => props.items.find((i) => i.value === value)
    const itemId = (value: string) => p.id("item", value)
    const groupLabelId = (group: string) => p.id("group-label", group)
    const modal = menubar?.modal ?? props.modal !== false
    const placement = { side, anchorAlign: align, anchorGap: props.sideOffset ?? (nested ? 0 : 4), anchorFit: true } as const
    const dismissal = (b: any) => b.on("dismiss", (d: { readonly reason: "escape" | "outside" }) => MenuMessage.Dismissed({ reason: d.reason }))
    const menuItem = (role: "menuitem" | "menuitemcheckbox" | "menuitemradio", kind: typeof ItemKind.Type, closes: boolean) =>
      p.part(layout, (b, value: string, id: string, closeOnClick: boolean | undefined) => {
        const item = itemOf(value)
        const off = disabled || item?.disabled === true
        const styled = b.style({
          id,
          role,
          disabled: off,
          focusable: true,
          ...(role === "menuitem" ? {} : { checked: item?.checked === true })
        })
        const el = (open && !submenuOpen && (model.focus === value || focusFirst === value) ? styled.focused(true) : styled)
          .on("focus", MenuMessage.HighlightedItem({ value, reason: "keyboard" }))
          .on("hover", (h) => (h.inside && props.highlightItemOnHover !== false ? MenuMessage.HighlightedItem({ value, reason: "pointer" }) : undefined))
        return off ? el : el.on("press", MenuMessage.PressedItem({ value, kind, close: closeOnClick ?? closes }))
      })
    const itemPart = (part: ReturnType<typeof menuItem>) =>
    <B extends Layout>(o: { readonly element: B; readonly value: string; readonly closeOnClick?: boolean | undefined }) =>
      part(o.element as any, o.value, ownId(o.element) ?? itemId(o.value), o.closeOnClick) as ReturnType<B["attr"]>
    const indicator = <B extends Layout>(o: { readonly element: B; readonly value: string; readonly keepMounted?: boolean | undefined }) =>
      itemOf(o.value)?.checked === true || o.keepMounted === true ? (o.element as any as ReturnType<B["attr"]>) : undefined
    const triggerPart = p.part(layout, (b, id: string, o: MenuTriggerOptions) => {
      const off = disabled || o.disabled === true
      const mine = open && anchorId() === id
      const styled = b.style({
        id,
        role: menubar !== undefined ? "menuitem" : "button",
        hasPopup: "menu",
        expanded: mine,
        disabled: off,
        focusable: !off,
        ...(mine ? { controls: popupId } : {})
      })
      const el = (!open && model.refocus && anchorId() === id ? styled.focused(true) : styled).on("focus", MenuMessage.FocusedTrigger())
      if (off) return el
      const keys = el.on("press", MenuMessage.PressedTrigger({ trigger: id })).on(
        "keydown",
        (k) => (k.key === "ArrowDown" || k.key === "ArrowUp" ? MenuMessage.KeyedTrigger({ trigger: id }) : undefined),
        { preventDefault: true }
      )
      return o.openOnHover === true || props.openOnHover === true || menubar !== undefined
        ? keys.on("hover", (h) => MenuMessage.HoveredTrigger({ trigger: id, inside: h.inside }))
        : keys
    })
    const submenuTriggerPart = p.part(layout, (b, id: string) =>
      b.style({ id, hasPopup: "menu", expanded: open, ...(open ? { controls: popupId } : {}) })
        .on("press", MenuMessage.PressedTrigger({ trigger: id }))
        .on("keydown", (k) => (logicalKey(k.key, rtl) === "ArrowRight" ? MenuMessage.KeyedTrigger({ trigger: id }) : undefined), {
          preventDefault: true
        })
        .on("hover", (h) => MenuMessage.HoveredTrigger({ trigger: id, inside: h.inside })))
    const popupPart = p.part(layout, (b, id: string) => {
      const el = b.style({
        id,
        role: "menu",
        focusGroup: true,
        orientation,
        enter: "fade scale:0.97",
        exit: "fade",
        ...(context ? { layer: true, modal: true, anchor: pointId, side: "bottom", anchorAlign: "start", anchorGap: 0, anchorFit: true } : { labelledBy: anchorId() })
      })
      const back = orientation === "vertical" ? "ArrowLeft" : "ArrowUp"
      // A menu that isn't modal hears Escape in its popup too.
      const keyed = nested
        ? el.on("keydown", (k) => (logicalKey(k.key, rtl) === back ? MenuMessage.KeyedPopup({ key: k.key }) : undefined), {
          preventDefault: true
        })
        : !modal
        ? el.on("keydown", (k) => (k.key === "Escape" ? MenuMessage.Dismissed({ reason: "escape" }) : undefined), { preventDefault: true })
        : el
      return context ? dismissal(keyed) : keyed
    })
    const groupPart = p.part(layout, (b, group: string) => b.style({ role: "group", labelledBy: groupLabelId(group) }))
    const groupLabelPart = p.part(["view", "row", "col", "text"], (b, group: string) => b.style({ id: groupLabelId(group) }))
    return {
      open,
      nested,
      side,
      align,
      highlighted,
      openMethod: open ? props.openMethod ?? null : null,
      trigger: <B extends Layout>(o: MenuTriggerOptions & { readonly element: B }) => {
        drawnTrigger = ownId(o.element) ?? drawnTrigger
        return triggerPart(o.element as any, drawnTrigger, o) as ReturnType<B["attr"]>
      },
      contextTrigger: p.part(layout, (b) =>
        b.style({ focusable: true }).on("contextmenu", (c) => MenuMessage.OpenedContext({ x: c.x, y: c.y }))),
      submenuTrigger: reading(submenuTriggerPart, (b) => (drawnTrigger = ownId(b) ?? drawnTrigger)),
      backdrop: p.part(layout, (b) => b.style({ layer: true, w: "full", h: "full" })),
      positioner: reading(
        p.part(layout, (b, point: string) =>
          nested
            ? dismissal(b.style({ anchor: anchorId(), ...placement }))
            : context
            ? b.style({ id: point, layer: true, at: model.point!, w: 0, h: 0 })
            : dismissal(b.style({ layer: true, modal, anchor: anchorId(), ...placement }))),
        (b) => (pointId = ownId(b) ?? pointId)
      ),
      popup: reading(popupPart, (b) => ownId(b) ?? popupId),
      arrow: p.part(layout, (b) => b),
          role: "menu",
          focusGroup: true,
          orientation,
          enter: "fade scale:0.97",
          exit: "fade",
      item: itemPart(menuItem("menuitem", "item", true)),
      checkboxItem: itemPart(menuItem("menuitemcheckbox", "checkbox", false)),
      checkboxItemIndicator: indicator,
      radioGroup: p.part(layout, (b) => b.style({ role: "group" })),
      radioItem: itemPart(menuItem("menuitemradio", "radio", false)),
      radioItemIndicator: indicator,
      group: <B extends Layout>(o: { readonly element: B; readonly group: string }) =>
        groupPart(o.element as any, o.group) as ReturnType<B["attr"]>,
      groupLabel: <B extends View.PartTarget<"view" | "row" | "col" | "text">>(o: { readonly element: B; readonly group: string }) =>
        groupLabelPart(o.element as any, o.group) as ReturnType<B["attr"]>,
      separator: p.part(layout, (b) =>
        b.style({ role: "separator", orientation: orientation === "vertical" ? "horizontal" : "vertical" }))
    }
  }
})
