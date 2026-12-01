import type { Rune } from "@effect/ui-rune"

export interface ButtonProps {
  readonly disabled?: boolean | undefined
  readonly focusableWhenDisabled?: boolean | undefined
}

/** A pressable button. Returns the `element` builder (`h.row` by default) with the button's role and state. */
export const Button = <Msg>(
  h: Rune.H<Msg>,
  options?: {
    readonly element?: ReturnType<Rune.H<Msg>["row"]["style"]> | undefined
    readonly props?: ButtonProps | undefined
    readonly onPress?: NoInfer<Msg> | undefined
  }
) => {
  const disabled = options?.props?.disabled === true
  const el = (options?.element ?? h.row).style({
    role: "button",
    disabled,
    focusable: !disabled || options?.props?.focusableWhenDisabled === true
  })
  return !disabled && options?.onPress !== undefined ? el.on("press", options.onPress) : el
}
