import type { Rune } from "@effect/ui-rune"

export interface SwitchProps {
  readonly checked: boolean
  readonly disabled?: boolean | undefined
  readonly readOnly?: boolean | undefined
  readonly required?: boolean | undefined
  /** The name a `Form` gets the switch's value under: `value` (`"on"` by default) while on, `uncheckedValue` while off. */
  readonly name?: string | undefined
  readonly value?: string | undefined
  readonly uncheckedValue?: string | undefined
}

type Builder = { style(options: Rune.Style): any; on(event: "press", handler: any): any }

export interface SwitchParts {
  readonly checked: boolean
  readonly disabled: boolean
  readonly readOnly: boolean
  /** The switch itself: role, state, focus and the press. */
  readonly root: <B extends Builder>(builder: B) => B
  /** The knob: moves with `layout` springs when the consumer animates it. */
  readonly thumb: <B extends Builder>(builder: B) => B
}

/** A switch whose value lives in the consumer's Model. Returns what `view` returns. */
export const Switch = <Msg, A>(
  _h: Rune.H<Msg>,
  options: {
    readonly props: SwitchProps
    readonly onToggle?: ((change: { readonly checked: boolean }) => Msg) | undefined
    readonly view: (parts: SwitchParts) => A
  }
): A => {
  const { onToggle, props } = options
  const disabled = props.disabled === true
  const readOnly = props.readOnly === true
  const interactive = !disabled && !readOnly && onToggle !== undefined
  return options.view({
    checked: props.checked,
    disabled,
    readOnly,
    root: (b) => {
      const field = props.name === undefined
        ? {}
        : { name: props.name, formValue: props.checked ? props.value ?? "on" : props.uncheckedValue }
      const el = b.style({ role: "switch", checked: props.checked, disabled, focusable: !disabled, ...field })
      return interactive ? el.on("press", () => onToggle({ checked: !props.checked })) : el
    },
    thumb: (b) => b.style({ layout: true })
  })
}
