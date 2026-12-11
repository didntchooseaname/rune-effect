import type { Rune } from "@effect/ui-rune"

export interface ButtonProps {
  readonly disabled?: boolean | undefined
  /** A disabled button stays a Tab stop and reads as disabled (`aria-disabled`), but presses nothing. */
  readonly focusableWhenDisabled?: boolean | undefined
  /**
   * Return presses the focused button as Space does, as a DOM button's Enter does. Otherwise
   * Return goes to the window's `defaultButton`, as native buttons leave it.
   */
  readonly pressOnReturn?: boolean | undefined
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
    focusable: !disabled || options?.props?.focusableWhenDisabled === true,
    ...(!disabled && options?.props?.pressOnReturn === true ? { pressOnReturn: true } : {})
  })
  return !disabled && options?.onPress !== undefined ? el.on("press", options.onPress) : el
}
