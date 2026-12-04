import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import { directionRead, logicalKey, rightToLeft } from "./internal/direction.ts"
import { clamp, heading, layout, targets } from "./internal/parts.ts"

export const SortableListProps = Schema.Struct({
  items: Schema.Array(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
  orientation: Schema.optional(Schema.Literals(["horizontal", "vertical"]))
})
export type SortableListProps = typeof SortableListProps.Type

export const SortableListEvents = UiSchema.TaggedEnum({ Reordered: { from: Schema.Number, to: Schema.Number } })
export type SortableListEvents = typeof SortableListEvents.Type

export interface SortableListMove {
  readonly id: string
  readonly from: number
  readonly to: number
}

export interface SortableListAnnouncement {
  readonly _tag: "PickedUp" | "Moved" | "Dropped" | "Cancelled"
  readonly id: string
  readonly position: number
  readonly count: number
}

const Move = Schema.Struct({ id: Schema.String, from: Schema.Number, to: Schema.Number })
const Announcement = Schema.Struct({
  _tag: Schema.Literals(["PickedUp", "Moved", "Dropped", "Cancelled"]),
  id: Schema.String,
  position: Schema.Number,
  count: Schema.Number
})

const SortableListModel = Schema.Struct({
  moving: Schema.NullOr(Move),
  pointer: Schema.Boolean,
  announcement: Schema.NullOr(Announcement)
})

const SortableListMessage = UiSchema.TaggedEnum({
  PressedHandle: { id: Schema.String },
  KeyedHandle: { key: Schema.String },
  Dragged: { id: Schema.String, phase: Schema.String, travel: Schema.Number, size: Schema.Number }
})

const DRAG_SLOP = 4

// Only these keys are taken during a move, so Space still activates the handle. Enter drops
// too, as Rune doesn't press an ordinary button on Return.
const moveKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "Escape", "Enter"])

/**
 * A list reordered by dragging rows or with each row's handle: activate it to pick the row up,
 * arrow keys, Home and End to move where it lands, and activate it again (or another row's
 * handle) to drop it, or Escape to cancel. The consumer owns the order and stores `Reordered`.
 */
export const SortableList = Rune.component({
  name: "SortableList",
  props: SortableListProps,
  model: SortableListModel,
  message: SortableListMessage,
  events: SortableListEvents,
  reads: directionRead
}).make({
  init: () => ({ moving: null, pointer: false, announcement: null }),
  update: ($, message) => {
    const items = $.props.items
    const count = items.length
    if ($.props.disabled === true) return $.model
    const announce = (tag: SortableListAnnouncement["_tag"], id: string, at: number) => ({ _tag: tag, id, position: at + 1, count })
    const drop = (move: SortableListMove, to: number) => {
      const step = $.set({ moving: null, pointer: false, announcement: announce("Dropped", move.id, to) })
      return to === move.from ? step : step.emit(SortableListEvents.Reordered({ from: move.from, to }))
    }
    const moveTo = (move: SortableListMove, to: number, pointer: boolean) => {
      const at = clamp(to, 0, count - 1)
      return at === move.to && $.model.moving !== null
        ? $.model
        : $.set({ moving: { ...move, to: at }, pointer, announcement: announce($.model.moving === null ? "PickedUp" : "Moved", move.id, at) })
    }
    const moving = $.model.moving
    switch (message._tag) {
      case "PressedHandle": {
        const at = items.indexOf(message.id)
        if (at < 0) return $.model
        if (moving === null) {
          return $.set({ moving: { id: message.id, from: at, to: at }, pointer: false, announcement: announce("PickedUp", message.id, at) })
        }
        return drop(moving, moving.id === message.id ? moving.to : at)
      }
      case "KeyedHandle": {
        if (moving === null || $.model.pointer) return $.model
        const back = $.props.orientation === "horizontal" ? "ArrowLeft" : "ArrowUp"
        const forward = $.props.orientation === "horizontal" ? "ArrowRight" : "ArrowDown"
        switch (logicalKey(message.key, rightToLeft($.reads.provider))) {
          case back:
            return moveTo(moving, moving.to - 1, false)
          case forward:
            return moveTo(moving, moving.to + 1, false)
          case "Home":
            return moveTo(moving, 0, false)
          case "End":
            return moveTo(moving, count - 1, false)
          case "Escape":
            return $.set({ moving: null, pointer: false, announcement: announce("Cancelled", moving.id, moving.from) })
          case "Enter":
            return drop(moving, moving.to)
          default:
            return $.model
        }
      }
      case "Dragged": {
        const from = items.indexOf(message.id)
        if (from < 0) return $.model
        if (message.phase === "up") return moving !== null && $.model.pointer ? drop(moving, moving.to) : $.model
        if (message.phase !== "move" || (moving === null && Math.abs(message.travel) < DRAG_SLOP)) return $.model
        const move = moving ?? { id: message.id, from, to: from }
        return moveTo(move, from + Math.round(message.travel / Math.max(1, message.size)), true)
      }
    }
  },
  parts: (p, model) => {
    const disabled = p.props.disabled === true
    const orientation = p.props.orientation ?? "vertical"
    const horizontal = orientation === "horizontal"
    const moving = model.moving ?? undefined
    const index = (id: string) => {
      const at = p.props.items.indexOf(id)
      if (at < 0) throw new Error(`SortableList: "${id}" isn't in items`)
      return at
    }
    const item = p.part(targets, (b, id: string) => {
      index(id)
      // Rune runs the drag and reports a move once past the slop, then each row it crosses.
      const el = b.style({ role: "listitem", ...(disabled ? {} : { gesture: { axis: horizontal ? "x" : "y", unit: true, slop: DRAG_SLOP } }) })
      return disabled ? el : el.on("drag", (d) =>
        SortableListMessage.Dragged({
          id,
          phase: d.phase,
          travel: horizontal ? d.dx : d.dy,
          size: horizontal ? d.width : d.height
        }))
    })
    const handle = p.part(layout, (b, id: string) => {
      index(id)
      const el = b.style({ role: "button", disabled, focusable: !disabled, checked: moving?.id === id })
      return disabled ? el : el.on("press", SortableListMessage.PressedHandle({ id })).on(
        "keydown",
        ({ key }) => (model.moving !== null && moveKeys.has(key) ? SortableListMessage.KeyedHandle({ key }) : undefined),
        { preventDefault: true }
      )
    })
    return {
      moving,
      announcement: model.announcement ?? undefined,
      disabled,
      orientation,
      /** Where the moved row would land beside `id`: `"before"`, `"after"` or `undefined`. */
      dropPosition: (id: string): "before" | "after" | undefined => {
        if (moving === undefined || moving.to === moving.from || p.props.items[moving.to] !== id) return undefined
        return moving.to < moving.from ? "before" : "after"
      },
      list: p.part(heading, (b) => b.style({ role: "list", orientation, disabled })),
      // The key keeps each row's element, and the focus in it, as the order changes.
      item: View.wrapPart(item, <B extends View.PartTarget<"view" | "row" | "col" | "text"> & { readonly key: (key: string) => B }>(
        { element, id }: { readonly element: B; readonly id: string }
      ): ReturnType<B["attr"]> => item(element.key(id), id)),
      handle: View.wrapPart(handle, <B extends View.PartTarget<"view" | "row" | "col">>(
        { element, id }: { readonly element: B; readonly id: string }
      ): ReturnType<B["attr"]> => handle(element, id)),
      status: p.part(heading, (b) => b.style({ role: "status" }))
    }
  }
})
