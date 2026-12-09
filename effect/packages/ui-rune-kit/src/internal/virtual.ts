import type { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"

/**
 * Where `scrollTo` goes: an item by index or by key, a distance from the start of the list, or
 * its end. An item's `offset` shifts the span `align` places, so with `start` the viewport starts
 * `offset` into the item (`start` is the default then).
 */
export const ScrollTarget = UiSchema.TaggedEnum({
  End: {},
  Index: { index: Schema.Number, offset: Schema.optional(Schema.Number) },
  Key: { key: Schema.String, offset: Schema.optional(Schema.Number) },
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

/** One axis of a `rows` event, as Rune reports it. */
export const RowsAxis = {
  start: Schema.Number,
  end: Schema.Number,
  first: Schema.Number,
  last: Schema.Number,
  atStart: Schema.Boolean,
  atEnd: Schema.Boolean,
  offset: Schema.Number,
  viewport: Schema.Number,
  length: Schema.Number,
  scrolling: Schema.Boolean,
  changed: Schema.Boolean,
  /** How far the viewport's start is into `first`. */
  firstOffset: Schema.optional(Schema.Number)
}

export const Rows = { ...RowsAxis, columns: Schema.optional(Schema.Struct(RowsAxis)) }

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

/**
 * The indices to draw: those Rune asked for (`start` up to `end`), or the first `initialCount`
 * (10) before it has asked (`end` below 0).
 */
export const range = (axis: Axis, start: number, end: number): Array<number> => {
  const from = end < 0 ? 0 : Math.max(0, start)
  const to = Math.min(axis.count, end < 0 ? Math.max(1, axis.initialCount ?? 10) : end)
  return to > from ? Array.from({ length: to - from }, (_, i) => from + i) : []
}

const specs = new WeakMap<object, Rune.VirtualSpec>()

const sameSpec = (a: Rune.VirtualSpec, b: Rune.VirtualSpec) =>
  a.count === b.count && a.size === b.size && a.overscan === b.overscan && a.horizontal === b.horizontal &&
  a.keys === b.keys && a.sizes === b.sizes && a.columns?.count === b.columns?.count &&
  a.columns?.size === b.columns?.size && a.columns?.sizes === b.columns?.sizes && a.columns?.overscan === b.columns?.overscan

/**
 * The `virtual` prop for `axis`. With keys or sizes it is the same object while they are, so a
 * list of many keys crosses to Rust only when they change.
 */
export const specOf = (axis: Axis, extra: { readonly horizontal?: boolean; readonly columns?: Axis }): Rune.VirtualSpec => {
  const columns = extra.columns === undefined ? undefined : {
    count: extra.columns.count,
    size: extra.columns.size,
    ...(extra.columns.sizes === undefined ? {} : { sizes: extra.columns.sizes }),
    ...(extra.columns.overscan === undefined ? {} : { overscan: extra.columns.overscan })
  }
  const spec: Rune.VirtualSpec = {
    count: axis.count,
    size: axis.size,
    ...(axis.sizes === undefined ? {} : { sizes: axis.sizes }),
    ...(axis.keys === undefined ? {} : { keys: axis.keys }),
    ...(axis.overscan === undefined ? {} : { overscan: axis.overscan }),
    ...(extra.horizontal === true ? { horizontal: true } : {}),
    ...(columns === undefined ? {} : { columns })
  }
  const anchor = axis.keys ?? axis.sizes ?? extra.columns?.sizes
  if (anchor === undefined) return spec
  const last = specs.get(anchor)
  if (last !== undefined && sameSpec(last, spec)) return last
  specs.set(anchor, spec)
  return spec
}

/** Where an item `to` asks for lands: as asked, or at the start with an offset into it. */
export const alignOf = (to: ScrollTo): Align =>
  to.align ?? ((to.target._tag === "Index" || to.target._tag === "Key") && to.target.offset !== undefined ? "start" : "nearest")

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
      const shift = to.target.offset ?? 0
      const start = offsetOf(axis, index) + shift
      const end = start + sizeOf(axis, index)
      switch (alignOf(to)) {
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
