import type { Rune } from "@effect/ui-rune"

export interface ToggleProps {
  readonly pressed: boolean
  readonly disabled?: boolean | undefined
}

/** A two-state button. `onToggle` gets the state the user asked for. */
export const Toggle = <Msg>(
  h: Rune.H<Msg>,
  options: {
    readonly element?: ReturnType<Rune.H<Msg>["row"]["style"]> | undefined
    readonly props: ToggleProps
    readonly onToggle?: ((change: { readonly pressed: boolean }) => Msg) | undefined
  }
) => {
  const { onToggle, props } = options
  const disabled = props.disabled === true
  const el = (options.element ?? h.row).style({
    role: "button",
    checked: props.pressed,
    selected: props.pressed,
    disabled,
    focusable: !disabled
  })
  return !disabled && onToggle !== undefined ? el.on("press", () => onToggle({ pressed: !props.pressed })) : el
}
