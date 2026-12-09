import { Rune } from "@effect/ui-rune"
import * as Redacted from "effect/Redacted"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { directionRead, logicalKey, rightToLeft } from "./internal/direction.ts"
import { constraintStyle, formField, layout } from "./internal/parts.ts"
import * as Validity from "./Validity.ts"

export const OTPFieldValidationType = Schema.Literals(["numeric", "alpha", "alphanumeric", "none"])
export type OTPFieldValidationType = typeof OTPFieldValidationType.Type

export const OTPFieldProps = Schema.Struct({
  value: Schema.Redacted(Schema.String),
  length: Schema.Number,
  id: Schema.optional(Schema.String),
  validationType: Schema.optional(OTPFieldValidationType),
  mask: Schema.optional(Schema.Boolean),
  disabled: Schema.optional(Schema.Boolean),
  readOnly: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
  customValidity: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  form: Schema.optional(Schema.String)
})
export type OTPFieldProps = typeof OTPFieldProps.Type

export const OTPFieldUpdateReason = Schema.Literals(["input-change", "input-clear", "input-paste", "keyboard"])
export type OTPFieldUpdateReason = typeof OTPFieldUpdateReason.Type
export const OTPFieldEntryReason = Schema.Literals(["input-change", "input-paste"])
export type OTPFieldEntryReason = typeof OTPFieldEntryReason.Type

export const OTPFieldEvents = UiSchema.TaggedEnum({
  Completed: { value: Schema.Redacted(Schema.String), reason: OTPFieldEntryReason },
  Rejected: { value: Schema.Redacted(Schema.String), reason: OTPFieldEntryReason },
  Updated: { value: Schema.Redacted(Schema.String), reason: OTPFieldUpdateReason }
})
export type OTPFieldEvents = typeof OTPFieldEvents.Type

const OTPFieldMessage = UiSchema.TaggedEnum({
  Typed: { index: Schema.Number, text: Schema.String },
  Keyed: { index: Schema.Number, key: Schema.String },
  Focused: { index: Schema.Number },
  Blurred: {}
})

const patterns: Record<OTPFieldValidationType, RegExp> = {
  numeric: /^[0-9]$/,
  alpha: /^[a-zA-Z]$/,
  alphanumeric: /^[a-zA-Z0-9]$/,
  none: /^.$/u
}

/**
 * A one-time code entered one character per slot. Typing moves to the next slot, Backspace on
 * an empty slot clears the one before, and a paste fills the slots from the one it lands in.
 * Emits `Completed` once every slot holds a character. Left and Right swap under a
 * right-to-left `DirectionProvider`. A code started but not complete fails its constraints, and
 * so does an empty one while `required`, whose slots are each required: a `Form` with `validate` refuses to
 * submit and focuses a slot.
 */
export const OTPField = Rune.component({
  name: "OTPField",
  props: OTPFieldProps,
  model: Schema.Struct({ focus: Schema.NullOr(Schema.Number) }),
  message: OTPFieldMessage,
  events: OTPFieldEvents,
  reads: directionRead
}).make({
  init: () => ({ focus: null }),
  update: ($, message) => {
    const length = Math.max(0, Math.floor($.props.length))
    const chars = [...Redacted.value($.props.value)].slice(0, length)
    const locked = $.props.disabled === true || $.props.readOnly === true
    const focusAt = (i: number) => ({ focus: Math.max(0, Math.min(length - 1, i)) })
    const updated = (next: ReadonlyArray<string>, reason: OTPFieldUpdateReason, focus: number) => {
      const value = Redacted.make(next.join(""))
      const out = $.set(focusAt(focus)).emit(OTPFieldEvents.Updated({ value, reason }))
      return next.length === length && reason !== "keyboard" && reason !== "input-clear"
        ? out.emit(OTPFieldEvents.Completed({ value, reason }))
        : out
    }
    return OTPFieldMessage.match(message, {
      Focused: ({ index }) => ($.model.focus === index ? $.model : $.set({ focus: index })),
      Blurred: () => $.set({ focus: null }),
      Typed: ({ index, text }) => {
        if (locked) return $.model
        const own = chars[index] ?? ""
        const typed = own !== "" && text.length > 1 && text.startsWith(own) ? text.slice(own.length) : text
        if (typed === "") {
          return updated([...chars.slice(0, index), ...chars.slice(index + 1)], "input-clear", index)
        }
        const reason = [...typed].length > 1 ? "input-paste" : "input-change"
        const pattern = patterns[$.props.validationType ?? "numeric"]
        const accepted = [...typed].filter((c) => pattern.test(c))
        if (accepted.length < [...typed].length) {
          return $.emit(OTPFieldEvents.Rejected({ value: Redacted.make(typed), reason }))
        }
        const next = [...chars]
        const at = Math.min(index, chars.length)
        accepted.slice(0, length - at).forEach((c, i) => (next[at + i] = c))
        return updated(next.slice(0, length), reason, at + accepted.length)
      },
      Keyed: ({ index, key }) => {
        switch (logicalKey(key, rightToLeft($.reads.provider))) {
          case "ArrowLeft":
            return $.set(focusAt(index - 1))
          case "ArrowRight":
            return $.set(focusAt(Math.min(index + 1, chars.length)))
          case "Home":
            return $.set(focusAt(0))
          case "End":
            return $.set(focusAt(chars.length))
          case "Backspace":
            if (locked || index === 0 || chars[index] !== undefined) return $.model
            return updated([...chars.slice(0, index - 1), ...chars.slice(index)], "keyboard", index - 1)
          default:
            return $.model
        }
      }
    })
  },
  parts: (p, model) => {
    const length = Math.max(0, Math.floor(p.props.length))
    const chars = [...Redacted.value(p.props.value)].slice(0, length)
    const disabled = p.props.disabled === true
    const readOnly = p.props.readOnly === true
    const required = p.props.required === true
    const validity = Validity.code(chars.join(""), length, { required, customValidity: p.props.customValidity })
    const id = p.props.id ?? p.id("slot")
    const slot = p.part(["input"], (b, index: number) => {
      const el = b.style({
        id: index === 0 ? id : `${id}-${index}`,
        label: `Character ${index + 1} of ${length}`,
        disabled,
        ...(readOnly ? { readOnly } : {}),
        // The root reports the code, so an empty slot doesn't fail on its own.
        ...(required ? { required, validationMessage: "" } : {}),
        ...(p.props.mask === true ? { secure: true } : {})
      }).value(chars[index] ?? "").focused(model.focus === index)
      return disabled ? el : el
        .on("input", (e) => OTPFieldMessage.Typed({ index, text: e.value }))
        .on("focus", OTPFieldMessage.Focused({ index }))
        .on("blur", OTPFieldMessage.Blurred())
        .on("keydown", (k) =>
          ["ArrowLeft", "ArrowRight", "Home", "End"].includes(k.key) || (k.key === "Backspace" && chars[index] === undefined)
            ? OTPFieldMessage.Keyed({ index, key: k.key })
            : undefined, { preventDefault: true })
    })
    return {
      value: p.props.value,
      length,
      complete: chars.length === length,
      filled: chars.length > 0,
      focused: model.focus !== null,
      disabled,
      readOnly,
      required,
      validity,
      root: p.part(layout, (b) =>
        b.style({
          role: "group",
          disabled,
          ...formField(p.props.name, p.props.form, chars.join("")),
          // `required` goes on the slots: a group can't be required.
          ...constraintStyle(validity, false, !disabled && !readOnly)
        })),
      input: <B extends View.PartTarget<"input">>(options: { readonly element: B; readonly index: number }): ReturnType<B["attr"]> =>
        slot(options.element, options.index)
    }
  }
})
