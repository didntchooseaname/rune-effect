import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"

export interface TreeViewItem {
  readonly key: string
  readonly label?: string | undefined
  readonly children?: ReadonlyArray<TreeViewItem> | undefined
  readonly badge?: string | undefined
  readonly icon?: "file" | undefined
}

export const TreeViewItem: Schema.Codec<TreeViewItem> = Schema.Struct({
  key: Schema.String,
  label: Schema.optional(Schema.String),
  children: Schema.optional(Schema.Array(Schema.suspend((): Schema.Codec<TreeViewItem> => TreeViewItem))),
  badge: Schema.optional(Schema.String),
  icon: Schema.optional(Schema.Literal("file"))
})

export const TreeViewProps = Schema.Struct({
  items: Schema.Array(TreeViewItem),
  /** The open branches, controlled: the tree then only reports `Toggled`. */
  expandedKeys: Schema.optional(Schema.Array(Schema.String)),
  defaultExpandedKeys: Schema.optional(Schema.Array(Schema.String)),
  selectedKey: Schema.optional(Schema.NullOr(Schema.String)),
  id: Schema.optional(Schema.String)
})
export type TreeViewProps = typeof TreeViewProps.Type

export const TreeViewEvents = UiSchema.TaggedEnum({
  Toggled: { key: Schema.String, open: Schema.Boolean },
  Selected: { key: Schema.String },
  Opened: { key: Schema.String }
})
export type TreeViewEvents = typeof TreeViewEvents.Type

const TreeViewMessage = UiSchema.TaggedEnum({
  ToggledBranch: { key: Schema.String, open: Schema.Boolean },
  SelectedItem: { key: Schema.String },
  OpenedItem: { value: Schema.String }
})

const TreeViewModel = Schema.Struct({ expanded: Schema.Array(Schema.String), selected: Schema.NullOr(Schema.String) })

/** The keys of `items` and their descendants that have children, depth first. */
export const branchKeys = (items: ReadonlyArray<TreeViewItem>): ReadonlyArray<string> =>
  items.flatMap((item) => item.children === undefined ? [] : [item.key, ...branchKeys(item.children)])

/**
 * A `tree` element whose open branches and selection are kept here, or by the app when it
 * passes `expandedKeys` and `selectedKey`. Arrow keys, type-ahead and Return come from Rune.
 */
export const TreeView = Rune.component({
  name: "TreeView",
  props: TreeViewProps,
  model: TreeViewModel,
  message: TreeViewMessage,
  events: TreeViewEvents
}).make({
  init: ({ props }) => ({ expanded: props.defaultExpandedKeys ?? [], selected: null }),
  update: {
    ToggledBranch: ($, m) => {
      const next = $.props.expandedKeys === undefined
        ? $.evolve({ expanded: (keys) => m.open ? [...keys.filter((k) => k !== m.key), m.key] : keys.filter((k) => k !== m.key) })
        : $
      return next.emit(TreeViewEvents.Toggled(m))
    },
    SelectedItem: ($, m) => {
      const next = $.props.selectedKey === undefined ? $.evolve({ selected: () => m.key }) : $
      return next.emit(TreeViewEvents.Selected(m))
    },
    OpenedItem: ($, m) => $.emit(TreeViewEvents.Opened({ key: m.value }))
  },
  parts: (p, model) => {
    const expandedKeys = p.props.expandedKeys ?? model.expanded
    const selectedKey = p.props.selectedKey === undefined ? model.selected : p.props.selectedKey
    return {
      expandedKeys,
      selectedKey,
      isExpanded: (key: string) => expandedKeys.includes(key),
      tree: p.part(["tree"], (b) =>
        b.style({
          ...(p.props.id === undefined ? {} : { id: p.props.id }),
          items: p.props.items,
          expandedKeys,
          selectedKey: selectedKey ?? undefined
        })
          .on("toggle", (t) => TreeViewMessage.ToggledBranch(t))
          .on("select", (s) => TreeViewMessage.SelectedItem(s))
          .on("submit", (s) => TreeViewMessage.OpenedItem(s)))
    }
  }
})
