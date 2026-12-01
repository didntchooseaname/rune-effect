import type { Rune } from "@effect/ui-rune"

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

export const layout = ["view", "row", "col"] as const
export const text = ["text"] as const

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

export const snap = (value: number, min: number, max: number, step: number) =>
  clamp(min + Math.round((value - min) / step) * step, min, max)

export const percent = (value: number, min: number, max: number) =>
  max === min ? 0 : (clamp(value, min, max) - min) / (max - min) * 100

/** Part ids: derived from the `id` prop when the consumer sets one, generated otherwise. */
export const idOf = (p: { readonly props: { readonly id?: string | undefined }; id(name: string, key?: string | number): string }) =>
(name: string, key?: string): string =>
  p.props.id !== undefined ? `${p.props.id}-${name}${key === undefined ? "" : `-${key}`}` : p.id(name, key)
