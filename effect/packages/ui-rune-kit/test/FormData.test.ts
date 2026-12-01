import { describe, expect, it, layer } from "@effect/vitest"
import { Rune } from "@effect/ui-rune"
import { RuneLocator, RunePlay, RuneTest } from "@effect/ui-rune/testing"
import { DateTime, Effect, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Checkbox } from "../src/Checkbox.ts"
import { CheckboxGroup } from "../src/CheckboxGroup.ts"
import { DateField } from "../src/DateField.ts"
import { Form } from "../src/Form.ts"
import { NumberField } from "../src/NumberField.ts"
import { OTPField } from "../src/OTPField.ts"
import { RadioGroup } from "../src/RadioGroup.ts"
import { Select } from "../src/Select.ts"
import { Slider } from "../src/Slider.ts"
import { Switch } from "../src/Switch.ts"
import { TimeField } from "../src/TimeField.ts"

const OrderMessage = UiSchema.TaggedEnum({
  SubmittedOrderForm: { entries: Schema.Array(Schema.Tuple([Schema.String, Schema.String])) },
  ToggledGiftCheckbox: { checked: Schema.Boolean },
  ToggledExpressSwitch: { checked: Schema.Boolean }
})

const sizes = [{ value: "s" }, { value: "m" }]
const colors = [{ value: "red", label: "Red" }, { value: "blue", label: "Blue" }]

const Order = Rune.component({
  name: "Order",
  model: Schema.Struct({
    sent: Schema.String,
    gift: Schema.Boolean,
    express: Schema.Boolean
  }),
  message: OrderMessage
}).make({
  init: () => ({ sent: "", gift: false, express: true }),
  update: {
    SubmittedOrderForm: ($, { entries }) => $.evolve({ sent: entries.map(([k, v]) => `${k}=${v}`).join("&") }),
    ToggledGiftCheckbox: ($, { checked }) => $.evolve({ gift: checked }),
    ToggledExpressSwitch: ($, { checked }) => $.evolve({ express: checked })
  },
  view: (h, model) =>
    h.col.children(
      Form(h, {
        onEmit: { Submitted: ({ entries }) => OrderMessage.SubmittedOrderForm({ entries }) },
        view: (form) =>
          form.root(h.col.style({ id: "order" })).children(
            form.input({ element: h.input.style({ id: "who" }).value("Ada"), name: "who" }),
            h.input.style({ name: "locked", disabled: true }).value("no"),
            Checkbox(h, {
              props: { checked: model.gift, name: "gift", value: "yes", uncheckedValue: "no" },
              onEmit: { Toggled: ({ checked }) => OrderMessage.ToggledGiftCheckbox({ checked }) },
              view: (checkbox) => checkbox.root(h.row.style({ id: "gift" }))
            }),
            CheckboxGroup(h, {
              props: { value: ["olives"], name: "topping" },
              view: (group) =>
                group.root(h.col).children(
                  ["cheese", "olives"].map((value) =>
                    Checkbox(h, { key: value, props: { value }, view: (checkbox) => checkbox.root(h.row) })
                  )
                )
            }),
            Switch(h, {
              props: { checked: model.express, name: "express" },
              onToggle: ({ checked }) => OrderMessage.ToggledExpressSwitch({ checked }),
              view: (s) => s.root(h.row.style({ id: "express" }))
            }),
            RadioGroup(h, {
              props: { value: "m", items: sizes, name: "size" },
              view: (radioGroup) => radioGroup.root(h.row).children(sizes.map(({ value }) => radioGroup.radio({ element: h.row, value })))
            }),
            Select(h, {
              props: { open: false, items: colors, value: ["red", "blue"], multiple: true, name: "color" },
              view: (select) => select.trigger(h.row)
            }),
            NumberField(h, {
              props: { value: 3, name: "qty" },
              view: (n) => n.input(h.input)
            }),
            Slider(h, {
              props: { value: [20, 60] },
              view: (slider) =>
                slider.control(h.row).children(
                  slider.thumb({ element: h.view.style({ name: "low" }), index: 0 }),
                  slider.thumb({ element: h.view.style({ name: "high" }), index: 1 })
                )
            }),
            OTPField(h, {
              props: { value: Redacted.make("12"), length: 2, name: "code" },
              view: (otp) => otp.root(h.row).children(otp.input({ element: h.input, index: 0 }), otp.input({ element: h.input, index: 1 }))
            }),
            DateField(h, {
              props: { value: DateTime.makeUnsafe("2026-12-24T00:00:00Z"), locale: "en-US", name: "day" },
              view: (field) => field.input(h.input)
            }),
            TimeField(h, {
              props: { value: null, locale: "en-US", name: "at" },
              view: (field) => field.input(h.input)
            }),
            form.submit(h.row.style({ id: "send" }))
          )
      }),
      h.input.style({ name: "note", form: "order" }).value("ring twice"),
      h.input.style({ name: "elsewhere" }).value("left out"),
      h.text.style({ id: "sent" }).children(model.sent)
    )
})

const all = "who=Ada&gift=no&topping=olives&express=on&size=m&color=red&color=blue&qty=3&low=20&high=60&code=12&day=2026-12-24&at=&note=ring twice"

describe("Form", () => {
  it.effect("collects the named controls inside it and the ones naming it, as FormData does", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Order, {})
      yield* t.press("send")
      expect(t.text("sent")).toBe(all)
      yield* t.press("gift")
      yield* t.press("express")
      yield* t.submit("who", "Ada")
      expect(t.text("sent")).toBe(all.replace("gift=no", "gift=yes").replace("&express=on", ""))
    }).pipe(Effect.scoped))
})

layer(TestHost.layer(), { buildPerTest: true })("Form in a Play", (it) => {
  it.effect("collects the same entries on TestHost", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Order, {})
      yield* play.click(RuneLocator.id("send"))
      yield* play.expect(RuneLocator.id("sent")).toHaveText(all)
    }))
})
