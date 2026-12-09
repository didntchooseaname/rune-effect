import { assert, describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay } from "@effect/ui-rune/testing"
import { DateTime, Effect, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Checkbox } from "../src/Checkbox.ts"
import { Combobox } from "../src/Combobox.ts"
import { DateField } from "../src/DateField.ts"
import { Field } from "../src/Field.ts"
import { Form } from "../src/Form.ts"
import { Input } from "../src/Input.ts"
import { NumberField } from "../src/NumberField.ts"
import { OTPField } from "../src/OTPField.ts"
import { RadioGroup } from "../src/RadioGroup.ts"
import { Select } from "../src/Select.ts"
import { Switch } from "../src/Switch.ts"
import * as Validity from "../src/Validity.ts"

describe("Validity", () => {
  it("checks text as a native input does", () => {
    expect(Validity.text("").valid).toBe(true)
    expect(Validity.text("", { required: true, minLength: 3, pattern: "[a-z]+" })).toMatchObject({
      valid: false,
      valueMissing: true,
      patternMismatch: false,
      message: "Please fill out this field."
    })
    expect(Validity.text("ada", { type: "email" }).message).toBe("Please enter an email address.")
    expect(Validity.text("ada@example.com", { type: "email" }).valid).toBe(true)
    expect(Validity.text("example.com", { type: "url" }).typeMismatch).toBe(true)
    expect(Validity.text("https://example.com", { type: "url" }).valid).toBe(true)
    // The pattern matches the whole value.
    expect(Validity.text("abc1", { pattern: "[a-z]+" }).patternMismatch).toBe(true)
    expect(Validity.text("abc", { pattern: "[a-z]+" }).valid).toBe(true)
    expect(Validity.text("abc", { pattern: "[" }).valid).toBe(true)
    expect(Validity.text("ab", { minLength: 3 }).message).toBe(
      "Please lengthen this text to 3 characters or more (you are currently using 2 characters)."
    )
    expect(Validity.text("abcd", { maxLength: 3 })).toMatchObject({
      tooLong: true,
      message: "Please shorten this text to 3 characters or less (you are currently using 4 characters)."
    })
    expect(Validity.text("ok", { customValidity: "Taken" })).toMatchObject({ valid: false, customError: true, message: "Taken" })
    expect(Validity.text("ok", { customValidity: "" }).valid).toBe(true)
  })

  it("checks a number's range and step", () => {
    expect(Validity.number(null).valid).toBe(true)
    expect(Validity.number(null, { required: true }).valueMissing).toBe(true)
    expect(Validity.number(0, { min: 1 }).message).toBe("Value must be greater than or equal to 1.")
    expect(Validity.number(12, { max: 9 }).message).toBe("Value must be less than or equal to 9.")
    expect(Validity.number(4, { min: 1, step: 2 }).message).toBe(
      "Please enter a valid value. The two nearest valid values are 3 and 5."
    )
    expect(Validity.number(8, { min: 1, max: 8, step: 2 }).message).toBe(
      "Please enter a valid value. The nearest valid value is 7."
    )
    expect(Validity.number(0.3, { step: 0.1 }).valid).toBe(true)
    expect(Validity.number(0.25, { step: "any" }).valid).toBe(true)
    expect(Validity.number(null, {}, true)).toMatchObject({ badInput: true, message: "Please enter a number." })
  })

  it("checks a box, a choice, a code and parsed text", () => {
    expect(Validity.checked(false).valid).toBe(true)
    expect(Validity.checked(false, { required: true }).message).toBe("Please check this box if you want to proceed.")
    expect(Validity.checked(true, { required: true }).valid).toBe(true)
    expect(Validity.choice(false, { required: true, kind: "radio" }).message).toBe("Please select one of these options.")
    expect(Validity.choice(false, { required: true }).message).toBe("Please select an item in the list.")
    expect(Validity.code("", 4).valid).toBe(true)
    expect(Validity.code("12", 4).patternMismatch).toBe(true)
    expect(Validity.code("", 4, { required: true }).valueMissing).toBe(true)
    expect(Validity.parsed(false, { required: true }).valueMissing).toBe(true)
    expect(Validity.parsed(false, {}, true).badInput).toBe(true)
  })
})

const OrderMessage = UiSchema.TaggedEnum({
  Fixed: { field: Schema.String },
  Submitted: { entries: Schema.Array(Schema.Tuple([Schema.String, Schema.String])) }
})

const sizes = [{ value: "s" }, { value: "m" }]
const colors = [{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }]
const fruits = [{ value: "apple", label: "Apple" }, { value: "pear", label: "Pear" }]

const Order = Rune.component({
  name: "Order",
  props: Schema.Struct({ validate: Schema.Boolean }),
  model: Schema.Struct({ fixed: Schema.Array(Schema.String), sent: Schema.String }),
  message: OrderMessage
}).make({
  init: () => ({ fixed: [], sent: "" }),
  update: {
    Fixed: ($, { field }) => $.evolve({ fixed: (fixed) => [...fixed, field] }),
    Submitted: ($, { entries }) => $.evolve({ sent: entries.map(([k, v]) => `${k}=${v}`).join("&") })
  },
  view: (h, model) => {
    const fixed = (field: string) => model.fixed.includes(field)
    return h.col.children(
      Form(h, {
        props: { validate: h.props.validate },
        onEmit: { Submitted: ({ entries }) => OrderMessage.Submitted({ entries }) },
        view: (form) =>
          form.root(h.col.style({ id: "order" })).children(
            Checkbox(h, {
              props: { checked: fixed("terms"), required: true, name: "terms" },
              view: (checkbox) => checkbox.root(h.row.style({ id: "terms" }))
            }),
            Switch(h, {
              props: { checked: fixed("news"), required: true, name: "news" },
              view: (s) => s.root(h.row.style({ id: "news" }))
            }),
            RadioGroup(h, {
              props: { value: fixed("size") ? "m" : null, items: sizes, required: true, name: "size" },
              view: (group) =>
                group.root(h.row.style({ id: "size" })).children(
                  sizes.map(({ value }) => group.radio({ element: h.row.style({ id: `size-${value}` }), value }))
                )
            }),
            Select(h, {
              props: { open: false, items: colors, value: fixed("color") ? "red" : null, required: true, name: "color", id: "color" },
              view: (select) => select.trigger(h.row)
            }),
            Combobox(h, {
              props: {
                open: false,
                inputValue: "",
                items: fruits,
                value: fixed("fruit") ? "apple" : null,
                required: true,
                name: "fruit",
                id: "fruit"
              },
              view: (combo) => combo.input(h.input)
            }),
            Input(h, {
              element: h.input.style({ id: "handle", name: "handle" }),
              props: { value: fixed("handle") ? "ada" : "Ada", pattern: "[a-z]+" }
            }),
            Input(h, {
              element: h.input.style({ id: "nick", name: "nick" }),
              props: { value: fixed("nick") ? "abc" : "ab", minLength: 3 }
            }),
            Input(h, {
              element: h.input.style({ id: "mail", name: "mail" }),
              props: { value: fixed("mail") ? "ada@example.com" : "ada", type: "email" }
            }),
            NumberField(h, {
              props: { value: fixed("qty") ? 3 : 4, min: 1, max: 9, step: 2, locale: "en-US", name: "qty" },
              view: (n) => n.input(h.input.style({ id: "qty" }))
            }),
            OTPField(h, {
              props: { value: Redacted.make(fixed("code") ? "1234" : "12"), length: 4, id: "code", name: "code" },
              view: (otp) =>
                otp.root(h.row).children(...Array.from({ length: otp.length }, (_, index) => otp.input({ element: h.input, index })))
            }),
            DateField(h, {
              props: {
                value: fixed("day") ? DateTime.makeUnsafe("2026-12-24T00:00:00Z") : null,
                locale: "en-US",
                required: true,
                name: "day"
              },
              view: (field) => field.input(h.input.style({ id: "day" }))
            }),
            form.submit(h.row.style({ id: "send" })).children(h.text("Send")),
            h.text.style({ id: "refusal" }).children(form.refused ? form.message : "not refused")
          )
      }),
      ...["terms", "news", "size", "color", "fruit", "handle", "nick", "mail", "qty", "code", "day"].map((field) =>
        h.row.style({ id: `fix-${field}` }).on("press", OrderMessage.Fixed({ field }))
      ),
      h.text.style({ id: "sent" }).children(model.sent)
    )
  }
})

const send = RuneLocator.id("send")
const refusal = RuneLocator.id("refusal")

// The control each submit stops at, where focus goes, and why.
const refusals: ReadonlyArray<readonly [field: string, focus: string, message: string]> = [
  ["terms", "terms", "Please check this box if you want to proceed."],
  ["news", "news", "Please check this box if you want to proceed."],
  ["size", "size-s", "Please select one of these options."],
  ["color", "color", "Please select an item in the list."],
  ["fruit", "fruit", "Please select an item in the list."],
  ["handle", "handle", "Please match the requested format."],
  ["nick", "nick", "Please lengthen this text to 3 characters or more (you are currently using 2 characters)."],
  ["mail", "mail", "Please enter an email address."],
  ["qty", "qty", "Please enter a valid value. The two nearest valid values are 3 and 5."],
  ["code", "code", "Please match the requested format."],
  ["day", "day", "Please fill out this field."]
]

const ProfileMessage = UiSchema.TaggedEnum({
  Submitted: { entries: Schema.Array(Schema.Tuple([Schema.String, Schema.String])) }
})

const Profile = Rune.component({
  name: "Profile",
  props: Schema.Struct({ validate: Schema.Boolean }),
  model: Schema.Struct({ taken: Schema.Boolean, sent: Schema.String }),
  message: ProfileMessage
}).make({
  init: () => ({ taken: false, sent: "" }),
  update: {
    // As a server answers: the nickname is taken.
    Submitted: ($, { entries }) => $.evolve({ taken: true, sent: entries.map(([k, v]) => `${k}=${v}`).join("&") })
  },
  view: (h, model) =>
    Form(h, {
      props: { validate: h.props.validate },
      onEmit: { Submitted: ({ entries }) => ProfileMessage.Submitted({ entries }) },
      view: (form) =>
        form.root(h.col.style({ id: "profile" })).children(
          Field(h, {
            props: { id: "nick", invalid: model.taken },
            view: (field) =>
              field.root(h.col).children(
                field.label(h.text).children("Nickname"),
                Input(h, { element: field.control(h.input.style({ name: "nick" })), props: { value: "ada" } }),
                field.error(h.text)?.children("Taken")
              )
          }),
          Checkbox(h, {
            props: { checked: false, required: true, name: "terms" },
            view: (checkbox) => checkbox.root(h.row.style({ id: "terms" }))
          }),
          form.submit(h.row.style({ id: "send" })).children(h.text("Send")),
          h.text.style({ id: "sent" }).children(model.sent)
        )
    })
})

layer(TestHost.layer(), { buildPerTest: true })("Form validation", (it) => {
  it.effect("submits controls that fail their constraints by default, as the DOM kit's Form does", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Order, { validate: false })
      yield* play.expect(RuneLocator.id("terms")).toHaveProp("validationMessage", "Please check this box if you want to proceed.")
      yield* play.click(send)
      yield* play.expect(RuneLocator.id("sent")).toHaveText(
        "color=&fruit=&handle=Ada&nick=ab&mail=ada&qty=4&code=12&day="
      )
      yield* play.expect(refusal).toHaveText("not refused")
      yield* play.expect(send).toBeFocused()
      assert.deepStrictEqual(play.calls.filter(([name]) => name === "announce" || name === "act"), [])
    }))

  it.effect("with validate, refuses a submit while a control fails its constraints, focusing it and saying why", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Order, { validate: true })
      yield* play.expect(refusal).toHaveText("not refused")
      yield* play.expect(RuneLocator.id("terms")).toHaveProp("required", true)
      yield* play.expect(RuneLocator.id("terms")).toHaveProp("validationMessage", "Please check this box if you want to proceed.")
      yield* play.expect(RuneLocator.id("mail")).toHaveProp("inputMode", "email")
      for (const [field, focus, message] of refusals) {
        yield* play.click(send)
        yield* play.expect(RuneLocator.id(focus)).toBeFocused()
        yield* play.expect(refusal).toHaveText(message)
        yield* play.expect(RuneLocator.id("sent")).toHaveText("")
        yield* play.click(RuneLocator.id(`fix-${field}`))
      }
      yield* play.expect(RuneLocator.id("terms")).toHaveProp("validationMessage", "")
      yield* play.click(send)
      yield* play.expect(RuneLocator.id("sent")).toHaveText(
        "terms=on&news=on&size=m&color=red&fruit=apple&handle=ada&nick=abc&mail=ada@example.com&qty=3&code=1234&day=2026-12-24"
      )
      yield* play.expect(refusal).toHaveText("not refused")
      const announced: ReadonlyArray<unknown> = play.calls.filter(([name]) => name === "announce").map(([, text]) => text)
      assert.deepStrictEqual(announced, refusals.map(([, , message]) => message))
    }))

  it.effect("focuses the control a Field marks invalid once Submitted is handled", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Profile, { validate: false })
      yield* play.click(send)
      // Without `validate` the unticked required checkbox goes through.
      yield* play.expect(RuneLocator.id("sent")).toHaveText("nick=ada")
      yield* play.expect(RuneLocator.id("nick")).toHaveProp("invalid", true)
      yield* play.expect(RuneLocator.id("nick")).toBeFocused()
      assert.deepStrictEqual(play.calls.filter(([name]) => name === "announce"), [])
    }))

  it.effect("with validate, refuses the unticked required checkbox", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Profile, { validate: true })
      yield* play.click(send)
      yield* play.expect(RuneLocator.id("terms")).toBeFocused()
      yield* play.expect(RuneLocator.id("sent")).toHaveText("")
      yield* play.expect(RuneLocator.id("nick")).toHaveProp("invalid", undefined)
      assert.deepStrictEqual(play.calls.filter(([name]) => name === "announce"), [
        ["announce", "Please check this box if you want to proceed.", false]
      ])
    }))
})
