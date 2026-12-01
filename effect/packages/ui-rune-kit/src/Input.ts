import type { Rune } from "@effect/ui-rune"

export interface InputProps {
  readonly value: string
  readonly disabled?: boolean | undefined
}

type InputBuilder<Msg> = Rune.H<Msg>["input"]

/** A text input whose value lives in the consumer's Model. `onUpdate` gets each edit. */
export const Input = <Msg>(
  h: Rune.H<Msg>,
  options: {
    readonly element?: InputBuilder<Msg> | undefined
    readonly props: InputProps
    readonly onUpdate?: ((event: { readonly value: string }) => NoInfer<Msg> | undefined) | undefined
  }
): InputBuilder<Msg> => {
  const disabled = options.props.disabled === true
  const el = (disabled ? (options.element ?? h.input).style({ disabled }) : options.element ?? h.input).value(options.props.value)
  const onUpdate = options.onUpdate
  return !disabled && onUpdate !== undefined ? el.on("input", (p) => onUpdate({ value: p.value })) : el
}
