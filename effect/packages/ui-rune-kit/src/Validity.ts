/**
 * The constraint checks the kit's controls run on their values, as a browser runs them on a
 * native control, for a consumer that checks a value of its own.
 */

/** Which constraints a value fails, as the DOM's `ValidityState`, with the message to show. */
export interface Validity {
  readonly valid: boolean
  readonly valueMissing: boolean
  readonly typeMismatch: boolean
  readonly patternMismatch: boolean
  readonly tooLong: boolean
  readonly tooShort: boolean
  readonly rangeUnderflow: boolean
  readonly rangeOverflow: boolean
  readonly stepMismatch: boolean
  readonly badInput: boolean
  readonly customError: boolean
  /** Why it fails, as a browser words it, or the `customValidity` message; `""` while valid. */
  readonly message: string
}

type Flag = Exclude<keyof Validity, "valid" | "message">

/** A value that passes every constraint. */
export const valid: Validity = {
  valid: true,
  valueMissing: false,
  typeMismatch: false,
  patternMismatch: false,
  tooLong: false,
  tooShort: false,
  rangeUnderflow: false,
  rangeOverflow: false,
  stepMismatch: false,
  badInput: false,
  customError: false,
  message: ""
}

const failing = (flag: Flag, message: string): Validity => {
  const out: { -readonly [K in keyof Validity]: Validity[K] } = { ...valid, valid: false, message }
  out[flag] = true
  return out
}

/**
 * Adds a custom message, as the DOM's `setCustomValidity`: a non-empty one makes the value
 * invalid with `customError` and becomes the message, whatever else it fails.
 */
export const withCustom = (validity: Validity, customValidity: string | undefined): Validity =>
  customValidity === undefined || customValidity === ""
    ? validity
    : { ...validity, valid: false, customError: true, message: customValidity }

/** What every control takes: `required`, and a `customValidity` message. */
export interface Constraints {
  readonly required?: boolean | undefined
  /** A message that makes the control invalid, as the DOM's `setCustomValidity`; `""` or unset clears it. */
  readonly customValidity?: string | undefined
}

/** The constraints of text, as an `<input>`'s attributes give them. */
export interface TextConstraints extends Constraints {
  /** The fewest UTF-16 code units a non-empty value may have, as HTML's `minlength`. */
  readonly minLength?: number | undefined
  /** The most UTF-16 code units the value may have, as HTML's `maxlength`. */
  readonly maxLength?: number | undefined
  /** A pattern the whole of a non-empty value matches, as HTML's `pattern`; one that doesn't compile is ignored. */
  readonly pattern?: string | undefined
  /** `email` and `url` check the value's form, as those input types do. */
  readonly type?: "text" | "email" | "url" | undefined
}

/** The constraints of a number, as a number input's attributes give them. */
export interface NumberConstraints extends Constraints {
  readonly min?: number | undefined
  readonly max?: number | undefined
  /** The allowed steps from `min`, or from 0 without one; `"any"` allows every value. */
  readonly step?: number | "any" | undefined
  /** How a message writes a number; plain digits by default. */
  readonly format?: ((value: number) => string) | undefined
}

const messages = {
  fill: "Please fill out this field.",
  check: "Please check this box if you want to proceed.",
  radio: "Please select one of these options.",
  list: "Please select an item in the list.",
  email: "Please enter an email address.",
  url: "Please enter a URL.",
  pattern: "Please match the requested format.",
  number: "Please enter a number.",
  incomplete: "Please enter a valid value. The field is incomplete or has an invalid value."
} as const

// The "valid email address" of the HTML standard.
const emailPattern =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/
// An absolute URL: a scheme, a colon and no whitespace.
const urlPattern = /^[a-zA-Z][a-zA-Z0-9+.-]*:\S+$/

const compiled = new Map<string, RegExp | null>()

const patternOf = (pattern: string): RegExp | null => {
  const known = compiled.get(pattern)
  if (known !== undefined) return known
  let regex: RegExp | null
  try {
    regex = new RegExp(`^(?:${pattern})$`, "u")
  } catch {
    regex = null
  }
  if (compiled.size >= 64) compiled.clear()
  compiled.set(pattern, regex)
  return regex
}

/** Text's validity: an empty value fails only `required`, as a native input's does. */
export const text = (value: string, constraints: TextConstraints = {}): Validity => {
  const { maxLength, minLength, pattern, type } = constraints
  const check = (): Validity => {
    if (value === "") return constraints.required === true ? failing("valueMissing", messages.fill) : valid
    if (type === "email" && !emailPattern.test(value)) return failing("typeMismatch", messages.email)
    if (type === "url" && !urlPattern.test(value)) return failing("typeMismatch", messages.url)
    if (pattern !== undefined && patternOf(pattern)?.test(value) === false) return failing("patternMismatch", messages.pattern)
    if (maxLength !== undefined && value.length > maxLength) {
      return failing(
        "tooLong",
        `Please shorten this text to ${maxLength} characters or less (you are currently using ${value.length} characters).`
      )
    }
    if (minLength !== undefined && value.length < minLength) {
      return failing(
        "tooShort",
        `Please lengthen this text to ${minLength} characters or more (you are currently using ${value.length} characters).`
      )
    }
    return valid
  }
  return withCustom(check(), constraints.customValidity)
}

const plain = (value: number) => String(Number(value.toPrecision(15)))

/**
 * A number's validity: `null` is no value, and `badInput` says the text typed isn't a number,
 * as a number input's `badInput`.
 */
export const number = (value: number | null, constraints: NumberConstraints = {}, badInput = false): Validity => {
  const { max, min, step } = constraints
  const show = constraints.format ?? plain
  const check = (): Validity => {
    if (badInput) return failing("badInput", messages.number)
    if (value === null) return constraints.required === true ? failing("valueMissing", messages.fill) : valid
    if (min !== undefined && value < min) return failing("rangeUnderflow", `Value must be greater than or equal to ${show(min)}.`)
    if (max !== undefined && value > max) return failing("rangeOverflow", `Value must be less than or equal to ${show(max)}.`)
    if (step !== undefined && step !== "any" && step > 0) {
      const base = min ?? 0
      const steps = (value - base) / step
      if (Math.abs(steps - Math.round(steps)) > 1e-7) {
        const below = base + Math.floor(steps) * step
        const above = below + step
        return failing(
          "stepMismatch",
          max !== undefined && above > max
            ? `Please enter a valid value. The nearest valid value is ${show(below)}.`
            : `Please enter a valid value. The two nearest valid values are ${show(below)} and ${show(above)}.`
        )
      }
    }
    return valid
  }
  return withCustom(check(), constraints.customValidity)
}

/** A checkbox's or a switch's validity: `required` asks for it to be on. */
export const checked = (on: boolean, constraints: Constraints = {}): Validity =>
  withCustom(constraints.required === true && !on ? failing("valueMissing", messages.check) : valid, constraints.customValidity)

/**
 * A choice's validity: `required` asks for something picked. `kind` words the message, a radio
 * group's or a list's.
 */
export const choice = (picked: boolean, constraints: Constraints & { readonly kind?: "radio" | "list" | undefined } = {}): Validity =>
  withCustom(
    constraints.required === true && !picked ? failing("valueMissing", constraints.kind === "radio" ? messages.radio : messages.list) : valid,
    constraints.customValidity
  )

/**
 * The validity of a value read from text, such as a date or a time: `filled` says there is a
 * value, and `badInput` that the text typed isn't one, as a date input's `badInput`.
 */
export const parsed = (filled: boolean, constraints: Constraints = {}, badInput = false): Validity =>
  withCustom(
    badInput
      ? failing("badInput", messages.incomplete)
      : !filled && constraints.required === true
      ? failing("valueMissing", messages.fill)
      : valid,
    constraints.customValidity
  )

/** A code's validity: `required` asks for one, and a code started must have all `length` characters. */
export const code = (value: string, length: number, constraints: Constraints = {}): Validity => {
  const count = [...value].length
  return withCustom(
    count === 0
      ? constraints.required === true ? failing("valueMissing", messages.fill) : valid
      : count < length
      ? failing("patternMismatch", messages.pattern)
      : valid,
    constraints.customValidity
  )
}
