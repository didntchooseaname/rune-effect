import { Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"
import { button, card } from "./ui.ts"

const Secret = Schema.Redacted(Schema.String)

const SurfaceMessage = UiSchema.TaggedEnum({
  TypedNotes: { value: Schema.String },
  TypedPassword: { value: Secret },
  ToggledReveal: {},
  PressedLink: {},
  ActedOnRow: { name: Schema.String },
  PressedTwice: {},
  MovedOverPad: { x: Schema.Number, y: Schema.Number }
})

const check = `<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
const star = `<path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/>`
const badge = `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#34c759"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#ffffff" stroke-width="2"/></svg>`

const points = [3, 5, 4, 7, 6, 9, 8, 11]
const chart = points.map((y, x) => `${x === 0 ? "M" : "L"}${x} ${12 - y}`).join(" ")

const rows = Array.from({ length: 12 }, (_, i) => `Row ${i + 1}`)

export const Surface = Rune.component({
  name: "Surface",
  model: Schema.Struct({
    notes: Schema.String,
    password: Secret,
    reveal: Schema.Boolean,
    links: Schema.Number,
    action: Schema.String,
    doubles: Schema.Number,
    pad: Schema.String
  }),
  message: SurfaceMessage
}).make({
  init: () => ({ notes: "", password: Redacted.make(""), reveal: false, links: 0, action: "none", doubles: 0, pad: "Move over the pad" }),
  update: {
    TypedNotes: ($, { value }) => $.evolve({ notes: value }),
    TypedPassword: ($, { value }) => $.evolve({ password: () => value }),
    ToggledReveal: ($) => $.evolve({ reveal: (r) => !r }),
    PressedLink: ($) => $.evolve({ links: (n) => n + 1 }),
    ActedOnRow: ($, { name }) => $.evolve({ action: name }),
    PressedTwice: ($) => $.evolve({ doubles: (n) => n + 1 }),
    MovedOverPad: ($, { x, y }) => $.evolve({ pad: `${Math.round(x)}, ${Math.round(y)}` })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "FIELDS").children(
        h.textarea.style({ id: "notes", label: "Notes", placeholder: "Notes, one per line", minRows: 2, maxRows: 5, maxLength: 500, pad: 8, radius: 6, border: "separator", focusWithinRing: { width: 1, offset: -1, color: "accent" } })
          .value(model.notes)
          .on("input", ({ value }) => SurfaceMessage.TypedNotes({ value })),
        h.text.style({ id: "notes-count", size: 11, color: "text-secondary", tabular: true }).children(
          `${model.notes === "" ? 0 : model.notes.split("\n").length} lines, ${model.notes.length} of 500`
        ),
        h.row.style({ gap: 8, align: "center" }).children(
          h.input.style({ id: "password", label: "Password", secure: true, revealed: model.reveal, autofill: "current-password", grow: 1, pad: 6, radius: 6, border: "separator" })
            .value(Redacted.value(model.password))
            .on("input", ({ value }) => SurfaceMessage.TypedPassword({ value: Redacted.make(value) })),
          button(h, "reveal").style({ label: model.reveal ? "Hide password" : "Show password", help: "Show the password", helpKeys: ["mod", "R"] })
            .on("press", SurfaceMessage.ToggledReveal())
            .children(h.text(model.reveal ? "Hide" : "Show"))
        )
      ),
      card(h, "ICONS AND SHAPES").children(
        h.row.style({ gap: 12, align: "center" }).children(
          h.icon.style({ id: "icon-check", src: check, size: 20, color: "accent", label: "Done" }),
          h.icon.style({ id: "icon-star", src: star, size: 20, color: "#ff9f0a", label: "Starred", iconRotation: 12 }),
          h.icon.style({ id: "icon-badge", src: badge, size: 20, label: "Verified" }),
          h.view.style({ id: "spinner", w: 16, h: 16, radius: 8, border: "accent", borderWidth: [2, 2, 2, 0], loop: "spin:1" }),
          h.shape.style({
            id: "chart",
            w: 160,
            h: 40,
            grow: 1,
            label: "Sales over eight weeks",
            viewBox: [points.length - 1, 12],
            paths: [
              { d: `${chart} L${points.length - 1} 12 L0 12 Z`, fill: "#0a84ff30" },
              { d: chart, stroke: "accent", width: 2 }
            ]
          })
        )
      ),
      card(h, "PAINT").children(
        h.view.style({ id: "paint-grid", gridCols: ["1fr", "1fr", "1fr"], rowGap: 10, colGap: 10 }).children(
          h.view.style({ id: "gradient-card", h: 56, corners: [14, 14, 4, 4], gradient: ["#5e5ce6", "#bf5af2", [1, "#ff375f"]], angle: 135, shadow: [{ y: 1, blur: 2, color: "#00000026" }, { y: 8, blur: 24, spread: -6, color: "#00000040" }] }),
          h.view.style({ id: "conic-card", h: 56, radius: 28, aspect: 1, gradient: ["#ff375f", "#ffd60a", "#30d158", "#0a84ff", "#ff375f"], conic: 0 }),
          h.view.style({ id: "glass-card", h: 56, radius: 12, fill: "#ffffff22", backdropBlur: 16, material: "popover", border: "card-border" }),
          h.view.style({ id: "dashed-card", h: 56, radius: 10, border: "accent", borderWidth: 1.5, borderDash: [6, 4] }),
          h.view.style({ id: "sides-card", h: 56, fill: "card", borderWidth: [0, 0, 3, 0], border: "accent" }),
          h.view.style({ id: "blur-card", h: 56, radius: 10, fill: "accent", blur: 2, layerOpacity: 0.6 })
        )
      ),
      card(h, "TEXT").children(
        h.text.style({ id: "rich", wrap: true, textAlign: "justify", highlightText: "rune" }).children(
          "Effect UI apps draw with Rune: ",
          h.span.style({ weight: "bold", color: "accent" }).children("bold"),
          ", ",
          h.span.style({ italic: true, underline: true }).children("underlined"),
          ", ",
          h.span.style({ strike: "#ff453a" }).children("struck"),
          ", ",
          h.span.style({ mono: true, fill: "control-off", pad: 2 }).children("code"),
          " and links in one text."
        ),
        h.text.style({ id: "link-line" }).children(
          h.span.style({ color: "accent", underline: true, help: "Counts presses" }).on("press", SurfaceMessage.PressedLink()).children("Press this link"),
          " to count."
        ),
        h.text.style({ id: "link-count", size: 11, color: "text-secondary" }).children(`The link was pressed ${model.links} times`),
        h.text.style({ id: "upper", textCase: "upper", tracking: 1, size: 11, weight: "semibold", color: "text-secondary" }).children("Small capitals"),
        h.text.style({ id: "middle", w: 180, truncate: "middle", help: "Documents/Projects/rune-effect/examples/kit-gallery/README", helpWhenTruncated: true }).children(
          "Documents/Projects/rune-effect/examples/kit-gallery/README"
        ),
        h.text.style({ id: "stroked", size: 22, weight: "bold", textStroke: { width: 1, color: "accent" }, textShadow: { y: 2, blur: 4, color: "#00000040" } }).children("Outlined")
      ),
      card(h, "INTERACTION").children(
        h.row.style({ gap: 10 }).children(
          h.view.style({ id: "pad", w: 140, h: 70, radius: 8, fill: "control-off", hoverFill: "hover", cursor: "crosshair", center: true })
            .on("pointermove", ({ x, y }) => SurfaceMessage.MovedOverPad({ x, y }))
            .on("doublepress", SurfaceMessage.PressedTwice())
            .children(h.text.style({ id: "pad-state", size: 11 }).children(model.pad)),
          h.col.style({ id: "action-row", grow: 1, pad: 10, radius: 8, fill: "card", border: "card-border", hoverGroup: true, focusable: true, role: "article", label: "A row with actions", actions: ["open", { name: "pin", label: "Pin to top" }], focusRing: { width: 2, offset: 1, color: "accent", radius: 10 } })
            .on("action", ({ name }) => SurfaceMessage.ActedOnRow({ name }))
            .children(
              h.text.style({ id: "action-state" }).children(`Last action: ${model.action}`),
              h.text.style({ id: "action-hint", size: 11, color: "text-secondary", revealOnHover: true }).children("Actions: open, pin")
            )
        ),
        h.text.style({ id: "doubles", size: 11, color: "text-secondary" }).children(`Double presses: ${model.doubles}`)
      ),
      card(h, "STICKY HEADER").children(
        h.scroll.style({ id: "sticky-list", h: 120, radius: 8, border: "separator", clip: 8 }).children(
          h.col.children(
            h.view.style({ id: "sticky-head", px: 10, py: 6, fill: "card", stickyTop: 0, stuckShadow: { y: 2, blur: 6, color: "#00000030" } }).children(
              h.text.style({ weight: "semibold" }).children("Rows")
            ),
            ...rows.map((row, i) => h.view.style({ px: 10, py: 6, role: "row", rowIndex: i + 1 }).children(h.text(row)))
          )
        )
      )
    )
})
