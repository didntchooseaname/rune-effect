import * as Schema from "effect/Schema"

export interface ListItem<V extends string = string> {
  readonly value: V
  readonly label: string
  readonly disabled?: boolean | undefined
  readonly group?: string | undefined
}

export const FilterMode = Schema.Literals(["contains", "startsWith", "endsWith", "none"])
export type FilterMode = typeof FilterMode.Type

export const PopupSide = Schema.Literals(["top", "bottom", "left", "right"])
export const PopupAlign = Schema.Literals(["start", "center", "end"])

/** The items whose label matches `query` by `mode`, ignoring case, at most `limit`. */
export const filterItems = <I extends ListItem>(items: ReadonlyArray<I>, query: string, mode: FilterMode, limit?: number): ReadonlyArray<I> => {
  const q = query.trim().toLowerCase()
  const match = (label: string) => {
    const l = label.toLowerCase()
    return mode === "startsWith" ? l.startsWith(q) : mode === "endsWith" ? l.endsWith(q) : l.includes(q)
  }
  const shown = mode === "none" || q === "" ? items : items.filter((i) => match(i.label))
  return limit !== undefined && limit >= 0 ? shown.slice(0, limit) : shown
}

const enabled = <I extends ListItem>(items: ReadonlyArray<I>) => items.filter((i) => i.disabled !== true)

/** The enabled item `by` steps from `from`, wrapping when `loop`; the first or last from none. */
export const moveHighlight = <I extends ListItem>(
  items: ReadonlyArray<I>,
  from: string | null,
  by: 1 | -1,
  loop: boolean
): I | undefined => {
  const list = enabled(items)
  if (list.length === 0) return undefined
  const at = list.findIndex((i) => i.value === from)
  if (at < 0) return by > 0 ? list[0] : list[list.length - 1]
  const next = at + by
  if (next < 0 || next >= list.length) return loop ? list[(next + list.length) % list.length] : list[at]
  return list[next]
}

export const valuesOf = <V extends string>(value: V | ReadonlyArray<V> | null | undefined): ReadonlyArray<V> =>
  value === null || value === undefined ? [] : typeof value === "string" ? [value] : value

/** Groups in first-seen order, items without a group under `""`. */
export const groupsOf = <I extends ListItem>(items: ReadonlyArray<I>) => {
  const groups: Array<{ readonly value: string; readonly items: Array<I> }> = []
  for (const item of items) {
    const name = item.group ?? ""
    let g = groups.find((x) => x.value === name)
    if (g === undefined) groups.push(g = { value: name, items: [] })
    g.items.push(item)
  }
  return groups
}

/** An id safe to build from a value. */
export const slug = (value: string) => value.replace(/[^A-Za-z0-9_-]/g, "_")
