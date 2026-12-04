import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"

const Direction = Schema.Literals(["ascending", "descending"])
const Sort = Schema.Tuple([Schema.String, Direction])

export const DataTableColumn = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  width: Schema.optional(Schema.Number),
  minWidth: Schema.optional(Schema.Number),
  flex: Schema.optional(Schema.Number),
  align: Schema.optional(Schema.Literals(["start", "center", "end"])),
  sortable: Schema.optional(Schema.Boolean),
  /** Sorts as numbers rather than text. */
  numeric: Schema.optional(Schema.Boolean),
  mono: Schema.optional(Schema.Boolean),
  muted: Schema.optional(Schema.Boolean)
})
export type DataTableColumn = typeof DataTableColumn.Type

export const DataTableRow = Schema.Struct({ key: Schema.String, cells: Schema.Array(Schema.String) })
export type DataTableRow = typeof DataTableRow.Type

export const DataTableProps = Schema.Struct({
  columns: Schema.Array(DataTableColumn),
  rows: Schema.Array(DataTableRow),
  /** The sort, controlled: the table then only reports `Sorted`. */
  sort: Schema.optional(Schema.NullOr(Sort)),
  defaultSort: Schema.optional(Sort),
  /** The selected row, controlled. */
  selectedKey: Schema.optional(Schema.NullOr(Schema.String)),
  id: Schema.optional(Schema.String)
})
export type DataTableProps = typeof DataTableProps.Type

export const DataTableEvents = UiSchema.TaggedEnum({
  Sorted: { column: Schema.String, direction: Direction },
  Selected: { key: Schema.String },
  Opened: { key: Schema.String }
})
export type DataTableEvents = typeof DataTableEvents.Type

const DataTableMessage = UiSchema.TaggedEnum({
  PressedHeader: { column: Schema.String, direction: Direction },
  SelectedRow: { key: Schema.String },
  OpenedRow: { value: Schema.String }
})

const DataTableModel = Schema.Struct({ sort: Schema.NullOr(Sort), selected: Schema.NullOr(Schema.String) })

/** `rows` in `sort`'s order: numeric columns by value, the rest by text with numbers in order. */
export const sortRows = (
  columns: ReadonlyArray<DataTableColumn>,
  rows: ReadonlyArray<DataTableRow>,
  sort: readonly [string, "ascending" | "descending"] | null
): ReadonlyArray<DataTableRow> => {
  if (sort === null) return rows
  const at = columns.findIndex((c) => c.id === sort[0])
  if (at < 0) return rows
  const numeric = columns[at]!.numeric === true
  const sign = sort[1] === "descending" ? -1 : 1
  const compare = (a: DataTableRow, b: DataTableRow) => {
    const x = a.cells[at] ?? ""
    const y = b.cells[at] ?? ""
    if (numeric) return (Number(x) - Number(y)) * sign
    return x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" }) * sign
  }
  // A stable sort keeps equal rows in the order the app gave.
  return rows.map((row, i) => [row, i] as const).sort(([a, i], [b, j]) => compare(a, b) || i - j).map(([row]) => row)
}

/**
 * A `table` element that sorts its rows when a sortable header is pressed and keeps the
 * selection, both controllable. `dataTable.rows` are the rows in the order shown.
 */
export const DataTable = Rune.component({
  name: "DataTable",
  props: DataTableProps,
  model: DataTableModel,
  message: DataTableMessage,
  events: DataTableEvents
}).make({
  init: ({ props }) => ({ sort: props.defaultSort ?? null, selected: null }),
  update: {
    PressedHeader: ($, m) => {
      const next = $.props.sort === undefined ? $.evolve({ sort: () => [m.column, m.direction] as const }) : $
      return next.emit(DataTableEvents.Sorted(m))
    },
    SelectedRow: ($, m) => {
      const next = $.props.selectedKey === undefined ? $.evolve({ selected: () => m.key }) : $
      return next.emit(DataTableEvents.Selected(m))
    },
    OpenedRow: ($, m) => $.emit(DataTableEvents.Opened({ key: m.value }))
  },
  parts: (p, model) => {
    const sort = p.props.sort === undefined ? model.sort : p.props.sort
    const selectedKey = p.props.selectedKey === undefined ? model.selected : p.props.selectedKey
    const rows = sortRows(p.props.columns, p.props.rows, sort)
    return {
      sort,
      selectedKey,
      rows,
      table: p.part(["table"], (b) =>
        b.style({
          ...(p.props.id === undefined ? {} : { id: p.props.id }),
          columns: p.props.columns,
          rows,
          sort: sort ?? undefined,
          selectedKey: selectedKey ?? undefined
        })
          .on("sort", (s) => DataTableMessage.PressedHeader(s))
          .on("select", (s) => DataTableMessage.SelectedRow(s))
          .on("submit", (s) => DataTableMessage.OpenedRow(s)))
    }
  }
})
