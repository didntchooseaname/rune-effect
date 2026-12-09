/** How the form walk reads a host's tree. */
export interface FormTree<N> {
  readonly parent: (node: N) => N | undefined
  readonly children: (node: N) => Iterable<N>
  readonly tag: (node: N) => string | undefined
  readonly prop: (node: N, name: string) => unknown
}

/** The props the walk reads, which a host keeps for it. */
export const formProps: ReadonlySet<string> = new Set([
  "id",
  "name",
  "form",
  "formValue",
  "value",
  "disabled",
  "validationMessage",
  "required",
  "invalid",
  "readOnly",
  "checked",
  "role",
  "focusable",
  "tabStop",
  "hidden"
])

/** Props only the JS host reads: it keeps them and never sends them to Rune. */
export const localProps: ReadonlySet<string> = new Set(["validationMessage"])

const text = (value: unknown): string | undefined =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined

/** Calls `f` on each element of the tree that belongs to `form`, in tree order. */
const eachOf = <N>(tree: FormTree<N>, form: N, f: (node: N) => void): void => {
  const formId = text(tree.prop(form, "id"))
  let top = form
  for (let up = tree.parent(top); up !== undefined; up = tree.parent(up)) top = up
  const inside = (node: N) => {
    for (let at: N | undefined = node; at !== undefined; at = tree.parent(at)) if (at === form) return true
    return false
  }
  const visit = (node: N) => {
    const owner = text(tree.prop(node, "form"))
    if (owner === undefined ? inside(node) : owner === formId) f(node)
    for (const child of tree.children(node)) visit(child)
  }
  visit(top)
}

/**
 * The entries a form submits, as the browser's `FormData` gathers them: in tree order, each
 * element with a `name` inside the form (or naming the form's `id` with `form`) that isn't
 * `disabled` gives its `formValue` (one entry per value of an array, none for `undefined`), or
 * an input its `value`.
 */
export const formEntries = <N>(tree: FormTree<N>, form: N): Array<readonly [string, string]> => {
  const out: Array<readonly [string, string]> = []
  eachOf(tree, form, (node) => {
    const name = text(tree.prop(node, "name"))
    if (name === undefined || name === "" || tree.prop(node, "disabled") === true) return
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
  })
  return out
}

/** An element of a form that fails its checks, and the element focus goes to for it. */
export interface Invalid<N> {
  readonly node: N
  readonly id: string | undefined
  readonly name: string | undefined
  /** The element itself when it takes focus, else the Tab stop inside it; none when nothing there can. */
  readonly target: N | undefined
  /** Why it fails its constraints; `""` for an element only marked `invalid`. */
  readonly message: string
}

const isEmpty = (value: unknown) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)

const isField = <N>(tree: FormTree<N>, node: N) => tree.tag(node) === "input" || tree.tag(node) === "textarea"

const anyInside = <N>(tree: FormTree<N>, node: N, f: (node: N) => boolean): boolean => {
  for (const child of tree.children(node)) if (f(child) || anyInside(tree, child, f)) return true
  return false
}

/** Why a `required` element without a `validationMessage` has no value, as a native control says it. */
const missing = <N>(tree: FormTree<N>, node: N): string => {
  const role = tree.prop(node, "role")
  if (isField(tree, node)) return isEmpty(tree.prop(node, "value")) ? "Please fill out this field." : ""
  if (role === "checkbox" || role === "switch") {
    return tree.prop(node, "checked") === true ? "" : "Please check this box if you want to proceed."
  }
  if (role === "radiogroup") {
    const picked = anyInside(tree, node, (n) => tree.prop(n, "role") === "radio" && tree.prop(n, "checked") === true)
    return picked ? "" : "Please select one of these options."
  }
  if (tree.prop(node, "name") === undefined || !isEmpty(tree.prop(node, "formValue"))) return ""
  return role === "combobox" || role === "listbox" ? "Please select an item in the list." : "Please fill out this field."
}

/**
 * Why `node` fails its constraints, `""` when it passes them: its `validationMessage` when it has
 * one, else, while `required`, the message for a missing value.
 */
const constraintMessage = <N>(tree: FormTree<N>, node: N): string => {
  const own = tree.prop(node, "validationMessage")
  if (typeof own === "string") return own
  return tree.prop(node, "required") === true ? missing(tree, node) : ""
}

const takesFocus = <N>(tree: FormTree<N>, node: N): boolean => {
  if (tree.prop(node, "disabled") === true && tree.prop(node, "focusable") !== true) return false
  return isField(tree, node) || tree.prop(node, "focusable") === true
}

const shown = <N>(tree: FormTree<N>, node: N): boolean => {
  for (let at: N | undefined = node; at !== undefined; at = tree.parent(at)) if (tree.prop(at, "hidden") === true) return false
  return true
}

/**
 * Where focus goes for an invalid element: the element when it takes focus; else, inside it, a
 * checked radio, then the first Tab stop, then the first element that takes focus.
 */
const targetOf = <N>(tree: FormTree<N>, node: N): N | undefined => {
  if (!shown(tree, node)) return undefined
  if (takesFocus(tree, node)) return node
  let stop: N | undefined
  let any: N | undefined
  const visit = (at: N): N | undefined => {
    for (const child of tree.children(at)) {
      if (tree.prop(child, "hidden") === true) continue
      if (takesFocus(tree, child)) {
        if (tree.prop(child, "role") === "radio" && tree.prop(child, "checked") === true) return child
        if (tree.prop(child, "tabStop") !== false) stop ??= child
        any ??= child
      }
      const found = visit(child)
      if (found !== undefined) return found
    }
    return undefined
  }
  return visit(node) ?? stop ?? any
}

/**
 * The elements of `form` that fail its checks, in tree order. With `marked`, the ones marked
 * `invalid` that have somewhere to take focus. Otherwise the ones a submit checks, as the browser
 * runs constraint validation: every element of the form that isn't `disabled` (nor a `readOnly`
 * input) and has a `validationMessage`, or is `required` with no value.
 */
export const formInvalid = <N>(tree: FormTree<N>, form: N, marked: boolean): Array<Invalid<N>> => {
  const out: Array<Invalid<N>> = []
  const add = (node: N, target: N | undefined, message: string) =>
    out.push({ node, id: text(tree.prop(node, "id")), name: text(tree.prop(node, "name")), target, message })
  eachOf(tree, form, (node) => {
    if (marked) {
      if (tree.prop(node, "invalid") !== true) return
      const target = targetOf(tree, node)
      if (target !== undefined) add(node, target, "")
      return
    }
    if (tree.prop(node, "disabled") === true || (tree.prop(node, "readOnly") === true && isField(tree, node))) return
    const message = constraintMessage(tree, node)
    if (message !== "") add(node, targetOf(tree, node), message)
  })
  return out
}
