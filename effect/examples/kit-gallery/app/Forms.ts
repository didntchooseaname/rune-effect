import { Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { Field, Fieldset, Form, Input, NumberField, OTPField, Switch } from "@effect/ui-rune-kit"
import { button, card } from "./ui.ts"

const FormsMessage = UiSchema.TaggedEnum({
  UpdatedEmailInput: { value: Schema.String },
  UpdatedQuantityField: { value: Schema.NullOr(Schema.Number) },
  UpdatedPriceField: { value: Schema.NullOr(Schema.Number) },
  UpdatedCodeField: { value: Schema.String },
  CompletedCodeField: {},
  ToggledGiftSwitch: { checked: Schema.Boolean },
  SubmittedOrderForm: { fields: Schema.Record(Schema.String, Schema.String) }
})

const inputStyle = { h: 30, px: 8, radius: 6, border: "separator", fill: "bg" } as const

export const Forms = Rune.component({
  name: "Forms",
  model: Schema.Struct({
    email: Schema.String,
    quantity: Schema.NullOr(Schema.Number),
    price: Schema.NullOr(Schema.Number),
    code: Schema.String,
    verified: Schema.Boolean,
    gift: Schema.Boolean,
    saved: Schema.String
  }),
  message: FormsMessage
}).make({
  init: () => ({ email: "", quantity: 1, price: 1234.5, code: "", verified: false, gift: false, saved: "" }),
  update: {
    UpdatedEmailInput: ($, m) => $.evolve({ email: () => m.value }),
    UpdatedQuantityField: ($, m) => $.evolve({ quantity: () => m.value }),
    UpdatedPriceField: ($, m) => $.evolve({ price: () => m.value }),
    UpdatedCodeField: ($, m) => $.evolve({ code: () => m.value, verified: () => false }),
    CompletedCodeField: ($) => $.evolve({ verified: () => true }),
    ToggledGiftSwitch: ($, m) => $.evolve({ gift: () => m.checked }),
    SubmittedOrderForm: ($, m) => $.evolve({ saved: () => Object.entries(m.fields).map(([k, v]) => `${k}=${v}`).join(" ") })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      Form(h, {
        props: { validate: true },
        onEmit: { Submitted: ({ fields }) => FormsMessage.SubmittedOrderForm({ fields }) },
        view: (form) =>
          card(h, "FIELD, FIELDSET AND FORM").children(
            form.root(h.col.style({ id: "order-form", gap: 10 })).children(
              Field(h, {
                props: { id: "email", invalid: model.email !== "" && !model.email.includes("@"), described: true },
                view: (field) =>
                  field.root(h.col.style({ gap: 4 })).children(
                    field.label(h.text.style({ weight: "medium" })).children("Email"),
                    form.input({
                      element: Input(h, {
                        element: field.control(h.input.style({ ...inputStyle, placeholder: "you@example.com" })),
                        props: { value: model.email, type: "email" },
                        onUpdate: ({ value }) => FormsMessage.UpdatedEmailInput({ value })
                      }),
                      name: "email"
                    }),
                    field.description(h.text.style({ size: 11, color: "text-secondary" })).children("Receipts go here."),
                    field.error(h.text.style({ size: 11, color: "#e5484d" }))?.children("An email address has an @.")
                  )
              }),
              Switch(h, {
                props: { checked: model.gift, name: "gift" },
                onToggle: ({ checked }) => FormsMessage.ToggledGiftSwitch({ checked }),
                view: (s) =>
                  h.row.style({ gap: 8, align: "center" }).children(
                    s.root(h.row.style({ id: "gift", label: "Ship as a gift", w: 34, h: 20, radius: 10, pad: 2, fill: s.checked ? "accent" : "control-off", justify: s.checked ? "end" : "start" }))
                      .children(s.thumb(h.view.style({ w: 16, h: 16, radius: 8, fill: "white" }))),
                    h.text("Ship as a gift")
                  )
              }),
              Fieldset(h, {
                props: { disabled: !model.gift },
                view: (fieldset) =>
                  fieldset.root(h.col.style({ gap: 6, pad: 10, radius: 8, border: "separator", opacity: fieldset.disabled ? 0.5 : 1 })).children(
                    fieldset.legend(h.text.style({ weight: "medium" })).children("Gift note"),
                    Field(h, {
                      props: { id: "note" },
                      view: (field) =>
                        field.root(h.col.style({ gap: 4 })).children(
                          field.label(h.text.style({ size: 11, color: "text-secondary" })).children("Note"),
                          form.input({ element: field.control(h.input.style(inputStyle)).value(""), name: "note" }),
                          h.text.style({ id: "note-state", size: 11, color: "text-secondary" }).children(field.disabled ? "Turn on gift shipping to add a note" : "Shown on the packing slip")
                        )
                    })
                  )
              }),
              h.row.style({ gap: 8, align: "center" }).children(
                form.submit(button(h, "save-form")).children(h.text("Save")),
                h.text.style({ id: "saved", color: "text-secondary", size: 11 }).children(model.saved === "" ? "Not saved" : `Saved ${model.saved}`)
              )
            )
          )
      }),
      card(h, "NUMBER FIELD").children(
        NumberField(h, {
          key: "quantity",
          props: { value: model.quantity, min: 1, max: 9, name: "quantity", form: "order-form" },
          onEmit: { Updated: ({ value }) => FormsMessage.UpdatedQuantityField({ value }), Committed: () => undefined },
          view: (n) =>
            n.root(h.row.style({ gap: 8, align: "center" })).children(
              n.scrubArea({ element: h.text.style({ weight: "medium" }), pixelSensitivity: 8 }).children("Quantity"),
              n.group(h.row.style({ gap: 4, align: "center" })).children(
                n.decrement({ element: button(h, "quantity-dec") }).children(h.text("-")),
                n.input(h.input.style({ ...inputStyle, id: "quantity", w: 48, label: "Quantity" })),
                n.increment({ element: button(h, "quantity-inc") }).children(h.text("+"))
              ),
              h.text.style({ id: "quantity-state", color: "text-secondary", size: 11 }).children(`Ordering ${n.value ?? "none"}`)
            )
        }),
        NumberField(h, {
          key: "price",
          props: { value: model.price, min: 0, step: 0.5, locale: "de-DE", format: { style: "currency", currency: "EUR" } },
          onEmit: { Updated: ({ value }) => FormsMessage.UpdatedPriceField({ value }), Committed: () => undefined },
          view: (n) =>
            n.root(h.row.style({ gap: 8, align: "center" })).children(
              n.scrubArea({ element: h.text.style({ weight: "medium" }), pixelSensitivity: 8 }).children("Price"),
              n.group(h.row.style({ gap: 4, align: "center" })).children(
                n.decrement({ element: button(h, "price-dec") }).children(h.text("-")),
                n.input(h.input.style({ ...inputStyle, id: "price", w: 110, label: "Price" })),
                n.increment({ element: button(h, "price-inc") }).children(h.text("+"))
              ),
              h.text.style({ id: "price-state", color: "text-secondary", size: 11 }).children(`Stored as ${n.value ?? "none"}`)
            )
        })
      ),
      card(h, "ONE-TIME CODE").children(
        OTPField(h, {
          props: { value: Redacted.make(model.code), length: 6, id: "code" },
          onEmit: { Updated: ({ value }) => FormsMessage.UpdatedCodeField({ value: Redacted.value(value) }), Completed: () => FormsMessage.CompletedCodeField(), Rejected: () => undefined },
          view: (otp) =>
            otp.root(h.row.style({ gap: 6, label: "Verification code" })).children(
              ...Array.from({ length: otp.length }, (_, index) =>
                otp.input({ element: h.input.style({ ...inputStyle, w: 32, textAlign: "center" }), index }))
            )
        }),
        h.text.style({ id: "code-state", color: "text-secondary", size: 11 }).children(model.verified ? "Code complete" : `${model.code.length} of 6`)
      )
    )
})
