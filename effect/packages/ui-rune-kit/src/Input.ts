import type { Rune } from "@effect/ui-rune"
import { constraintStyle } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"

/**
 * The value, the disabled state and the constraints of an `Input`: `required`, `minLength`,
 * `maxLength`, `pattern`, `type` (`email` or `url`) and `customValidity`, as a native input's
 * attributes. `maxLength` also stops typing past it, as HTML's `maxlength` does.
 */
export interface InputProps extends Validity.TextConstraints {
  readonly value: string
  readonly disabled?: boolean | undefined
}

type InputBuilder<Msg> = Rune.H<Msg>["input"]

/**
 * A text input whose value lives in the consumer's Model. `onUpdate` gets each edit. The input
 * checks its value against its constraints as a native one does: a `Form` with `validate` refuses to submit
 * while it fails and focuses it. `Validity.text(value, props)` gives the same answer, to show it.
 */
export const Input = <Msg>(
  h: Rune.H<Msg>,
  options: {
    readonly element?: InputBuilder<Msg> | undefined
    readonly props: InputProps
    readonly onUpdate?: ((event: { readonly value: string }) => NoInfer<Msg> | undefined) | undefined
  }
): InputBuilder<Msg> => {
  const { props } = options
  const disabled = props.disabled === true
  const base = options.element ?? h.input
  // The keyboard a native email or URL input asks for, unless the consumer chose one.
  const typed = (props.type === "email" || props.type === "url") && base.elementProps.inputMode === undefined
    ? base.style({ inputMode: props.type })
    : base
  const el = typed.style({
    ...(disabled ? { disabled } : {}),
    ...(props.maxLength === undefined ? {} : { maxLength: { max: props.maxLength, unit: "utf16" as const, userOnly: true } }),
    ...constraintStyle(Validity.text(props.value, props), props.required === true, !disabled)
  }).value(props.value)
  const onUpdate = options.onUpdate
  if (!disabled && onUpdate !== undefined && typed.handlers.input !== undefined) {
    throw new Error("Input: the element already handles input, which onUpdate would replace; use onUpdate or the handler, not both")
  }
  return !disabled && onUpdate !== undefined ? el.on("input", (p) => onUpdate({ value: p.value })) : el
}
