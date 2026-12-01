import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"

export const ScrollTarget = UiSchema.TaggedEnum({
  End: {},
  Index: { index: Schema.Number },
  Key: { key: Schema.String },
  Offset: { offset: Schema.Number }
})
export type ScrollTarget = typeof ScrollTarget.Type

export const Align = Schema.Literals(["start", "center", "end", "nearest"])
export type Align = typeof Align.Type

export const ScrollTo = Schema.Struct({
  target: ScrollTarget,
  align: Schema.optional(Align),
  id: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  behavior: Schema.optional(Schema.Literals(["instant", "smooth"]))
})
export type ScrollTo = typeof ScrollTo.Type

/** One axis of a virtual list or grid: how many items, and how long each is. */
export interface Axis {
  readonly count: number
  readonly size: number
  readonly sizes?: ReadonlyArray<number> | undefined
  readonly overscan?: number | undefined
  readonly initialCount?: number | undefined
  readonly keys?: ReadonlyArray<string> | undefined
}

export const sizeOf = (axis: Axis, index: number) => axis.sizes?.[index] ?? axis.size

export const offsetOf = (axis: Axis, index: number) => {
  if (axis.sizes === undefined) return index * axis.size
  let at = 0
  for (let i = 0; i < index; i++) at += sizeOf(axis, i)
  return at
}

export const lengthOf = (axis: Axis) => offsetOf(axis, axis.count)

const indexAt = (axis: Axis, offset: number) => {
  if (axis.sizes === undefined) return Math.floor(offset / Math.max(1, axis.size))
  let at = 0
  for (let i = 0; i < axis.count; i++) {
    at += sizeOf(axis, i)
    if (at > offset) return i
  }
  return axis.count - 1
}

/** What a window of an axis shows: the items to draw and the room left before and after them. */
export const windowOf = (axis: Axis, offset: number, viewport: number) => {
  const length = lengthOf(axis)
  const atStart = offset <= 0
  const atEnd = offset + viewport >= length - 0.5
  if (axis.count <= 0) return { items: [] as Array<number>, first: 0, last: -1, before: 0, after: 0, length, atStart: true, atEnd: true }
  const overscan = Math.max(0, axis.overscan ?? 3)
  const first = Math.min(axis.count - 1, Math.max(0, indexAt(axis, offset)))
  const last = viewport > 0
    ? Math.min(axis.count - 1, Math.max(first, indexAt(axis, offset + viewport - 0.5)))
    : Math.min(axis.count - 1, first + Math.max(1, axis.initialCount ?? 10) - 1)
  const from = Math.max(0, first - overscan)
  const to = Math.min(axis.count - 1, last + overscan)
  const items = Array.from({ length: to - from + 1 }, (_, i) => from + i)
  return { items, first, last, before: offsetOf(axis, from), after: Math.max(0, length - offsetOf(axis, to + 1)), length, atStart, atEnd }
}

/** The offset that brings `target` into a viewport of `viewport` at `offset`, aligned as asked. */
export const targetOffset = (axis: Axis, to: ScrollTo, offset: number, viewport: number): number | undefined => {
  const length = lengthOf(axis)
  const max = Math.max(0, length - viewport)
  const clampTo = (n: number) => Math.min(max, Math.max(0, n))
  switch (to.target._tag) {
    case "End":
      return max
    case "Offset":
      return clampTo(to.target.offset)
    case "Index":
    case "Key": {
      const index = to.target._tag === "Index" ? to.target.index : (axis.keys ?? []).indexOf(to.target.key)
      if (index < 0 || index >= axis.count) return undefined
      const start = offsetOf(axis, index)
      const end = start + sizeOf(axis, index)
      switch (to.align ?? "nearest") {
        case "start":
          return clampTo(start)
        case "end":
          return clampTo(end - viewport)
        case "center":
          return clampTo((start + end - viewport) / 2)
        case "nearest":
          return start < offset ? clampTo(start) : end > offset + viewport ? clampTo(end - viewport) : offset
      }
    }
  }
}

/** A key for a `scrollTo` request, so a new request, or the same one with a new `id`, runs once. */
export const requestKey = (to: ScrollTo | undefined) => (to === undefined ? null : JSON.stringify(to))
