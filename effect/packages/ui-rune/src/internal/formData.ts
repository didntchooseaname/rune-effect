/** How the form walk reads a host's tree. */
export interface FormTree<N> {
  readonly parent: (node: N) => N | undefined
  readonly children: (node: N) => Iterable<N>
  readonly tag: (node: N) => string | undefined
  readonly prop: (node: N, name: string) => unknown
}

/** The props the walk reads, which a host keeps for it. */
export const formProps: ReadonlySet<string> = new Set(["id", "name", "form", "formValue", "value", "disabled"])

const text = (value: unknown): string | undefined =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined

/**
 * The entries a form submits, as the browser's `FormData` gathers them: in tree order, each
 * element with a `name` inside the form (or naming the form's `id` with `form`) that isn't
 * `disabled` gives its `formValue` (one entry per value of an array, none for `undefined`), or
 * an input its `value`.
 */
export const formEntries = <N>(tree: FormTree<N>, form: N): Array<readonly [string, string]> => {
  const formId = text(tree.prop(form, "id"))
  let top = form
  for (let up = tree.parent(top); up !== undefined; up = tree.parent(up)) top = up
  const inside = (node: N) => {
    for (let at: N | undefined = node; at !== undefined; at = tree.parent(at)) if (at === form) return true
    return false
  }
  const out: Array<readonly [string, string]> = []
  const visit = (node: N) => {
    const name = text(tree.prop(node, "name"))
    const owner = text(tree.prop(node, "form"))
    const belongs = owner === undefined ? inside(node) : owner === formId
    if (name !== undefined && name !== "" && belongs && tree.prop(node, "disabled") !== true) {
      const value = tree.prop(node, "formValue")
      if (Array.isArray(value)) {
        for (const v of value) {
          const t = text(v)
          if (t !== undefined) out.push([name, t])
        }
      } else if (value !== undefined && value !== null) {
        const t = text(value)
        if (t !== undefined) out.push([name, t])
      } else if (tree.tag(node) === "input" || tree.tag(node) === "textarea") {
        out.push([name, text(tree.prop(node, "value")) ?? ""])
      }
    }
    for (const child of tree.children(node)) visit(child)
  }
  visit(top)
  return out
}
