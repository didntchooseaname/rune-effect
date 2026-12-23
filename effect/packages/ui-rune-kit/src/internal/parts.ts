import type { Rune } from "@effect/ui-rune"
import type * as View from "effect/ui/View"
import type { Validity } from "../Validity.ts"

type Styled = { readonly elementProps: Readonly<Record<string, unknown>>; style(options: any): any }

/** Applies `style` without overriding what the consumer set on the same keys. */
export const defaults = <B extends Styled>(builder: B, style: Rune.Style & Rune.TextStyle): B => {
  const own = builder.elementProps
  const missing: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(style)) if (own[k] === undefined) missing[k] = v
  return builder.style(missing)
}

/** Applies `style`, replacing what the consumer set on the same keys. */
export const force = <B extends Styled>(builder: B, style: Rune.Style & Rune.TextStyle): B => builder.style(style)

export const layout = ["view", "row", "col", "scroll"] as const
export const text = ["text"] as const
export const heading = ["view", "row", "col", "scroll", "text", "span"] as const
/** The tags that take events: everything but `span`, `input`, `spacer` and `image`. */
export const targets = ["view", "row", "col", "scroll", "text"] as const
export type LayoutTag = typeof layout[number]
export type HeadingTag = typeof heading[number]

/** A key held with Alt, Ctrl or Meta: the kit leaves it to the app's and the system's shortcuts. */
export const chorded = (k: Pick<Rune.KeyPayload, "alt" | "ctrl" | "meta">): boolean => k.alt || k.ctrl || k.meta

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export const snap = (value: number, min: number, max: number, step: number) =>
  clamp(min + Math.round((value - min) / step) * step, min, max)

export const percent = (value: number, min: number, max: number) =>
  max === min ? 0 : (clamp(value, min, max) - min) / (max - min) * 100

/** A part with a value, called as `part({ element, value })` like effect/ui/kit's keyed parts. */
export type Keyed<Tag extends string, V, R = never> =
  & (<B extends View.PartTarget<Tag>>(options: { readonly element: B; readonly value: V }) => ReturnType<B["attr"]>)
  & Pick<View.Part<Tag, [value: V], R>, "~R">

export const keyed = <Tag extends string, V, R>(part: View.Part<Tag, [value: V], R>): Keyed<Tag, V, R> =>
  ((options: { readonly element: any; readonly value: V }) => part(options.element, options.value)) as Keyed<Tag, V, R>

/**
 * The `id` the consumer set on a builder, if any. A part decorates a blank builder that is
 * merged onto the consumer's, so read it before applying the part.
 */
export const ownId = (builder: object): string | undefined => {
  const id = (builder as { readonly elementProps?: Readonly<Record<string, unknown>> }).elementProps?.id
  return typeof id === "string" ? id : undefined
}

/** A part whose extra argument is read from the consumer's builder before it applies. */
export const reading = <Tag extends string, A, R>(
  part: View.Part<Tag, [A], R>,
  read: (builder: object) => A
): View.Part<Tag, [], R> => ((builder: any) => part(builder, read(builder))) as View.Part<Tag, [], R>

/**
 * The form props of an element a `Form` gets a value from: `name` and `form` when the component
 * has a `name`, and the `formValue` it submits.
 */
export const formField = (
  name: string | undefined,
  form: string | undefined,
  value: string | ReadonlyArray<string> | undefined
): { readonly name?: string; readonly form?: string; readonly formValue?: string | ReadonlyArray<string> } =>
  name === undefined ? {} : { name, ...(form === undefined ? {} : { form }), ...(value === undefined ? {} : { formValue: value }) }

/**
 * The constraint props of a control's element: `required`, and the `validationMessage` a `Form`
 * reads, which is `""` while the control is valid or doesn't `check` (it is disabled or barred,
 * as a read-only input is). A `Form` checks a required element without one by its value, so a
 * required control always writes it.
 */
export const constraintStyle = (
  validity: Validity,
  required: boolean,
  checks: boolean
): { readonly required?: true; readonly validationMessage?: string } => ({
  ...(required ? { required: true as const } : {}),
  ...(required || (checks && !validity.valid) ? { validationMessage: checks ? validity.message : "" } : {})
})

/** Toggles `item` in `value`: alone unless `multiple`, appended or removed otherwise. */
export const toggled = (value: ReadonlyArray<string>, item: string, on: boolean, multiple: boolean): ReadonlyArray<string> =>
  !on ? value.filter((v) => v !== item) : !multiple ? [item] : value.includes(item) ? value : [...value, item]

/** Part ids: derived from the `id` prop when the consumer sets one, generated otherwise. */
export const idOf = (p: { readonly props: { readonly id?: string | undefined }; id(name: string, key?: string | number): string }) =>
(name: string, key?: string): string =>
  p.props.id !== undefined ? `${p.props.id}-${name}${key === undefined ? "" : `-${key}`}` : p.id(name, key)

/** A part for one item of a virtual list or grid, called as `part({ element, index })`. */
export type Indexed<Tag extends string, R = never> =
  & (<B extends View.PartTarget<Tag>>(options: { readonly element: B; readonly index: number }) => ReturnType<B["attr"]>)
  & Pick<View.Part<Tag, [index: number], R>, "~R">

/**
 * A part with an index that only styles its element. It writes on the consumer's builder itself:
 * Effect's own parts merge a layer onto it, for handlers and refs, which costs several times what a
 * row does, and a list draws one for each row it holds.
 */
export const styled = <Tag extends string>(tags: ReadonlyArray<Tag>, styleOf: (index: number) => Rune.Style): Indexed<Tag> =>
  ((options: { readonly element: Styled & { readonly tag: Tag }; readonly index: number }) => {
    const { element, index } = options
    if (!tags.includes(element.tag)) throw new Error(`an item is a <${tags.join("> or <")}>, not a <${element.tag}>`)
    return element.style(styleOf(index))
  }) as Indexed<Tag>

/**
 * A part drawn while `open`, or kept drawn and `hidden` while closed with `keepMounted`, and
 * `undefined` otherwise, as effect/ui/kit's panels and portals are.
 */
export const mounted = <Tag extends string, R>(part: View.Part<Tag, [hidden: boolean], R>, open: boolean, keepMounted: boolean) =>
<B extends View.PartTarget<Tag>>(builder: B): ReturnType<B["attr"]> | undefined =>
  open || keepMounted ? part(builder, !open) : undefined
