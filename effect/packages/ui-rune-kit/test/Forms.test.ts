import { describe, expect, it } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneTest } from "@effect/ui-rune/testing"
import { Effect, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Field } from "../src/Field.ts"
import { Fieldset } from "../src/Fieldset.ts"
import { Form } from "../src/Form.ts"
import { Input } from "../src/Input.ts"
import { formatNumber, NumberField, parseNumber } from "../src/NumberField.ts"
import { OTPField } from "../src/OTPField.ts"

const Msg = UiSchema.TaggedEnum({
  Name: { value: Schema.String },
  Submitted: { fields: Schema.Record(Schema.String, Schema.String) },
  Qty: { value: Schema.NullOr(Schema.Number) },
  Committed: { reason: Schema.String },
  Code: { value: Schema.String },
  Done: {},
  Lock: {}
})

const Page = Rune.component({
  name: "Page",
  model: Schema.Struct({
    name: Schema.String,
    sent: Schema.String,
    qty: Schema.NullOr(Schema.Number),
    commits: Schema.Array(Schema.String),
    code: Schema.String,
    done: Schema.Boolean,
    locked: Schema.Boolean
  }),
  message: Msg
}).make({
  init: () => ({ name: "", sent: "", qty: 2, commits: [], code: "", done: false, locked: false }),
  update: {
    Name: ($, m) => $.evolve({ name: () => m.value }),
    Submitted: ($, m) => $.evolve({ sent: () => JSON.stringify(m.fields) }),
    Qty: ($, m) => $.evolve({ qty: () => m.value }),
    Committed: ($, m) => $.evolve({ commits: (c) => [...c, m.reason] }),
    Code: ($, m) => $.evolve({ code: () => m.value }),
    Done: ($) => $.evolve({ done: () => true }),
    Lock: ($) => $.evolve({ locked: (l) => !l })
  },
  view: (h, model) =>
    h.col.children(
      Form(h, {
        onEmit: { Submitted: ({ fields }) => Msg.Submitted({ fields }) },
        view: (form) =>
          form.root(h.col.style({ id: "form" })).children(
            Fieldset(h, {
              props: { disabled: model.locked },
              view: (fieldset) =>
                fieldset.root(h.col.style({ id: "fieldset" })).children(
                  fieldset.legend(h.text).children("Profile"),
                  Field(h, {
                    props: { id: "name", invalid: model.name === "x", described: true },
                    view: (field) =>
                      field.root(h.col).children(
                        field.label(h.text).children("Name"),
                        form.input({
                          element: Input(h, { element: field.control(h.input), props: { value: model.name }, onUpdate: ({ value }) => Msg.Name({ value }) }),
                          name: "name"
                        }),
                        field.description(h.text).children("Your full name"),
                        field.error(h.text)?.children("Not x"),
                        h.text.style({ id: "name-state" }).children(`${field.focused} ${field.touched} ${field.disabled}`)
                      )
                  })
                )
            }),
            form.submit(h.row.style({ id: "send" })).children(h.text("Send"))
          )
      }),
      h.row.style({ id: "lock" }).on("press", Msg.Lock()),
      NumberField(h, {
        props: { value: model.qty, min: 0, max: 10, step: 1 },
        onEmit: { Updated: ({ value }) => Msg.Qty({ value }), Committed: ({ reason }) => Msg.Committed({ reason }) },
        view: (n) =>
          n.root(h.row).children(
            n.decrement({ element: h.row.style({ id: "qty-dec" }) }),
            n.input(h.input.style({ id: "qty" })),
            n.increment({ element: h.row.style({ id: "qty-inc" }) }),
            n.scrubArea({ element: h.view.style({ id: "qty-scrub" }), pixelSensitivity: 10 })
          )
      }),
      OTPField(h, {
        props: { value: Redacted.make(model.code), length: 4, id: "otp" },
        onEmit: {
          Updated: ({ value }) => Msg.Code({ value: Redacted.value(value) }),
          Completed: () => Msg.Done(),
          Rejected: () => undefined
        },
        view: (otp) =>
          otp.root(h.row.style({ id: "otp-root" })).children(
            ...Array.from({ length: otp.length }, (_, index) => otp.input({ element: h.input, index }))
          )
      }),
      h.text.style({ id: "state" }).children(`${model.qty}|${model.commits.join(",")}|${model.code}|${model.done}|${model.sent}`)
    )
})

const part = (t: { text: (id: string) => string | undefined }, i: number) => t.text("state")!.split("|")[i]

describe("Field and Fieldset", () => {
  it.effect("label, description and error describe the control, and focus is tracked", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      expect(t.prop("name", "labelledBy")).toBe("name-label")
      expect(t.text("name-label")).toBe("Name")
      expect(t.prop("name", "describedBy")).toBe("name-description")
      expect(t.prop("fieldset", "role")).toBe("group")
      yield* t.emitTo(t.find("name")!, "focus")
      expect(t.text("name-state")).toBe("true false false")
      yield* t.emitTo(t.find("name")!, "blur")
      expect(t.text("name-state")).toBe("false true false")
      yield* t.input("name", "x")
      expect(t.prop("name", "describedBy")).toBe("name-error")
      expect(t.prop("name-error", "role")).toBe("alert")
      yield* t.press("lock")
      expect(t.text("name-state")).toBe("false true true")
      expect(t.prop("name", "disabled")).toBe(true)
      expect(t.find("name-error")).toBeUndefined()
    }).pipe(Effect.scoped))
})

describe("Form", () => {
  it.effect("submits the named inputs on Enter and on the submit button", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      yield* t.input("name", "Ada")
      yield* t.submit("name", "Ada")
      expect(t.text("state")!.split("|")[4]).toBe(`{"name":"Ada"}`)
      yield* t.input("name", "Grace")
      yield* t.press("send")
      expect(t.text("state")!.split("|")[4]).toBe(`{"name":"Grace"}`)
    }).pipe(Effect.scoped))
})

describe("NumberField", () => {
  it("formats and parses without Intl", () => {
    expect(formatNumber(1.5, { minimumFractionDigits: 2 })).toBe("1.50")
    expect(formatNumber(1.23456, { maximumFractionDigits: 2 })).toBe("1.23")
    expect(parseNumber(" 3,5 ")).toBe(3.5)
    expect(parseNumber("")).toBe(null)
    expect(parseNumber("abc")).toBe(undefined)
  })

  it.effect("steps with the buttons and keys, clamps on blur and scrubs", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      expect(t.prop("qty", "role")).toBe("spinbutton")
      expect(t.prop("qty", "value")).toBe("2")
      yield* t.press("qty-inc")
      expect(part(t, 0)).toBe("3")
      yield* t.emitTo(t.find("qty")!, "keydown", { key: "ArrowUp", shift: true, alt: false, ctrl: false, meta: false, mod: false })
      expect(part(t, 0)).toBe("10")
      expect(t.prop("qty-inc", "disabled")).toBe(true)
      yield* t.press("qty-dec")
      yield* t.input("qty", "42")
      expect(part(t, 0)).toBe("42")
      expect(t.prop("qty", "value")).toBe("42")
      yield* t.emitTo(t.find("qty")!, "blur")
      expect(part(t, 0)).toBe("10")
      expect(t.prop("qty", "value")).toBe("10")
      yield* t.emitTo(t.find("qty-scrub")!, "drag", { phase: "down", x: 0, y: 0, width: 10, height: 10, dx: 0, dy: 0 })
      yield* t.emitTo(t.find("qty-scrub")!, "drag", { phase: "move", x: 0, y: 0, width: 10, height: 10, dx: -35, dy: 0 })
      expect(part(t, 0)).toBe("7")
      yield* t.emitTo(t.find("qty-scrub")!, "drag", { phase: "up", x: 0, y: 0, width: 10, height: 10, dx: -35, dy: 0 })
      expect(part(t, 1)).toBe("increment-press,keyboard,decrement-press,input-blur,scrub")
    }).pipe(Effect.scoped))
})

describe("OTPField", () => {
  it.effect("fills slots in turn, rejects letters, accepts a paste and goes back on Backspace", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Page, {})
      expect(t.prop("otp", "label")).toBe("Character 1 of 4")
      yield* t.input("otp", "1")
      expect(part(t, 2)).toBe("1")
      expect(t.prop("otp-1", "focused")).toBe(true)
      yield* t.input("otp-1", "a")
      expect(part(t, 2)).toBe("1")
      yield* t.input("otp-1", "234")
      expect(part(t, 2)).toBe("1234")
      expect(part(t, 3)).toBe("true")
      yield* t.input("otp-3", "")
      expect(part(t, 2)).toBe("123")
      yield* t.emitTo(t.find("otp-3")!, "keydown", { key: "Backspace", shift: false, alt: false, ctrl: false, meta: false, mod: false })
      expect(part(t, 2)).toBe("12")
      expect(t.prop("otp-2", "focused")).toBe(true)
    }).pipe(Effect.scoped))
})
