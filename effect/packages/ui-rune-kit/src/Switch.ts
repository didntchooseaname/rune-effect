import type { Rune } from "@effect/ui-rune"
import { constraintStyle } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"
import * as Motion from "./Motion.ts"

export interface SwitchProps {
  readonly checked: boolean
  readonly disabled?: boolean | undefined
  readonly readOnly?: boolean | undefined
  /** A `Form` with `validate` refuses to submit while a required switch is off. */
  readonly required?: boolean | undefined
  /** A message that makes the switch invalid, as the DOM's `setCustomValidity`. */
  readonly customValidity?: string | undefined
  /** The name a `Form` gets the switch's value under: `value` (`"on"` by default) while on, `uncheckedValue` while off. */
  readonly name?: string | undefined
  readonly value?: string | undefined
  readonly uncheckedValue?: string | undefined
}

type Builder = {
  style(options: Rune.Style): any
  on(event: "press", handler: any): any
  readonly handlers: Readonly<Record<string, unknown>>
}

export interface SwitchParts {
  readonly checked: boolean
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly required: boolean
  /** Whether the switch passes its constraints, and why not. */
  readonly validity: Validity.Validity
  /** The switch itself: role, state, focus and the press. */
  readonly root: <B extends Builder>(builder: B) => B
  /** The knob: moves with `layout` springs when the consumer animates it. */
  readonly thumb: <B extends Builder>(builder: B) => B
}

/**
 * A switch whose value lives in the consumer's Model. Returns what `view` returns. A required
 * switch that is off fails its constraints: a `Form` with `validate` refuses to submit and focuses it, unless
 * it is disabled.
 */
export const Switch = <Msg, A>(
  _h: Rune.H<Msg>,
  options: {
    readonly props: SwitchProps
    readonly onToggle?: ((change: { readonly checked: boolean }) => Msg | undefined) | undefined
    readonly view: (parts: SwitchParts) => A
  }
): A => {
  const { onToggle, props } = options
  const disabled = props.disabled === true
  const readOnly = props.readOnly === true
  const required = props.required === true
  const interactive = !disabled && !readOnly && onToggle !== undefined
  const validity = Validity.checked(props.checked, props)
  return options.view({
    checked: props.checked,
    disabled,
    readOnly,
    required,
    validity,
    root: (b) => {
      const field = props.name === undefined
        ? {}
        : { name: props.name, formValue: props.checked ? props.value ?? "on" : props.uncheckedValue }
      const el = b.style({
        role: "switch",
        checked: props.checked,
        disabled,
        focusable: !disabled,
        ...field,
        ...constraintStyle(validity, required, !disabled)
      })
      if (interactive && b.handlers.press !== undefined) {
        throw new Error("Switch: the element already handles press, which onToggle would replace; use onToggle or the handler, not both")
      }
      return interactive ? el.on("press", () => onToggle({ checked: !props.checked })) : el
    },
    thumb: (b) => b.style({ layout: true, spring: Motion.spatial.fast.slice("spring:".length) })
  })
}
