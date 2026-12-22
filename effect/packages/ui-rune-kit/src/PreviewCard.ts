import { Rune } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import type * as View from "effect/ui/View"
import { wait } from "./internal/menu.ts"
import { layout, mounted, ownId, reading } from "./internal/parts.ts"
import * as Motion from "./Motion.ts"

export const PreviewCardSide = Schema.Literals(["top", "bottom", "left", "right"])
export type PreviewCardSide = typeof PreviewCardSide.Type

export const PreviewCardAlign = Schema.Literals(["start", "center", "end"])
export type PreviewCardAlign = typeof PreviewCardAlign.Type

export const PreviewCardProps = Schema.Struct({
  open: Schema.Boolean,
  side: Schema.optional(PreviewCardSide),
  align: Schema.optional(PreviewCardAlign),
  sideOffset: Schema.optional(Schema.Number),
  triggerId: Schema.optional(Schema.NullOr(Schema.String)),
  keepMounted: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String)
})
export type PreviewCardProps = typeof PreviewCardProps.Type

export const PreviewCardOpenReason = Schema.Literals(["trigger-hover", "trigger-focus"])
export type PreviewCardOpenReason = typeof PreviewCardOpenReason.Type

export const PreviewCardDismissReason = Schema.Literals(["trigger-hover", "trigger-focus", "outside-press", "escape-key"])
export type PreviewCardDismissReason = typeof PreviewCardDismissReason.Type

export const PreviewCardEvents = UiSchema.TaggedEnum({
  RequestedClose: { reason: PreviewCardDismissReason },
  RequestedOpen: { triggerId: Schema.NullOr(Schema.String), reason: PreviewCardOpenReason }
})
export type PreviewCardEvents = typeof PreviewCardEvents.Type

const PreviewCardModel = Schema.Struct({
  trigger: Schema.NullOr(Schema.String),
  pending: Schema.NullOr(Schema.String),
  reason: Schema.NullOr(PreviewCardOpenReason),
  closeDelay: Schema.Number
})

const PreviewCardMessage = UiSchema.TaggedEnum({
  EnteredTrigger: { trigger: Schema.String, reason: PreviewCardOpenReason, delay: Schema.Number, closeDelay: Schema.Number },
  LeftTrigger: { reason: PreviewCardOpenReason, closeDelay: Schema.Number },
  EnteredPopup: {},
  LeftPopup: {},
  CompletedWaitBeforeOpening: {},
  CompletedWaitBeforeClosing: {},
  Dismissed: { reason: Schema.Literals(["escape", "outside"]) }
})

const WaitBeforeOpening = wait("PreviewCard.WaitBeforeOpening", PreviewCardMessage.CompletedWaitBeforeOpening)
const WaitBeforeClosing = wait("PreviewCard.WaitBeforeClosing", PreviewCardMessage.CompletedWaitBeforeClosing)

/** Milliseconds the pointer rests on, or focus stays on, the link before the card opens. */
const DELAY = 600
/** Milliseconds after the pointer leaves the link and the card before the card closes. */
const CLOSE_DELAY = 300

/**
 * A card that previews what a link points at when the pointer rests on it or focus reaches
 * it, whose `open` lives in the consumer's Model. Moving from the link onto the card keeps it
 * open. Draw the positioner inside `previewCard.portal(builder)`, which is `undefined` while the
 * card is closed unless `keepMounted` keeps it drawn and `hidden`.
 */
export const PreviewCard = Rune.component({
  name: "PreviewCard",
  props: PreviewCardProps,
  model: PreviewCardModel,
  message: PreviewCardMessage,
  events: PreviewCardEvents
}).make({
  init: () => ({ trigger: null, pending: null, reason: null, closeDelay: CLOSE_DELAY }),
  update: {
    EnteredTrigger: ($, m) =>
      $.props.open
        ? $.run(Command.interrupt(WaitBeforeClosing))
        : $.evolve({ pending: () => m.trigger, reason: () => m.reason, closeDelay: () => m.closeDelay })
          .run(WaitBeforeOpening.make({ delay: m.delay })),
    LeftTrigger: ($, m) =>
      $.props.open
        ? $.evolve({ reason: () => m.reason }).run(WaitBeforeClosing.make({ delay: m.closeDelay }))
        : $.evolve({ pending: () => null }).run(Command.interrupt(WaitBeforeOpening)),
    EnteredPopup: ($) => $.run(Command.interrupt(WaitBeforeClosing)),
    LeftPopup: ($) => ($.props.open ? $.run(WaitBeforeClosing.make({ delay: $.model.closeDelay })) : $.model),
    CompletedWaitBeforeOpening: ($) =>
      $.props.open || $.model.pending === null
        ? $.model
        : $.evolve({ trigger: () => $.model.pending, pending: () => null })
          .emit(PreviewCardEvents.RequestedOpen({ triggerId: $.model.pending, reason: $.model.reason ?? "trigger-hover" })),
    CompletedWaitBeforeClosing: ($) =>
      $.props.open ? $.emit(PreviewCardEvents.RequestedClose({ reason: $.model.reason ?? "trigger-hover" })) : $.model,
    Dismissed: ($, m) =>
      $.props.open
        ? $.run(Command.interrupt(WaitBeforeClosing)).emit(
          PreviewCardEvents.RequestedClose({ reason: m.reason === "escape" ? "escape-key" : "outside-press" })
        )
        : $.model
  },
  parts: (p, model) => {
    const props = p.props
    const popupId = props.id ?? p.id("popup")
    let drawnTrigger = p.id("trigger")
    const anchorId = () => props.triggerId ?? model.trigger ?? drawnTrigger
    const side = props.side ?? "bottom"
    const align = props.align ?? "center"
    const triggerPart = p.part(layout, (b, id: string, delay: number, closeDelay: number) =>
      b.style({ id, role: "link", focusable: true, ...(props.open && anchorId() === id ? { describedBy: popupId } : {}) })
        .on("hover", (h) =>
          h.inside
            ? PreviewCardMessage.EnteredTrigger({ trigger: id, reason: "trigger-hover", delay, closeDelay })
            : PreviewCardMessage.LeftTrigger({ reason: "trigger-hover", closeDelay }))
        .on("focus", PreviewCardMessage.EnteredTrigger({ trigger: id, reason: "trigger-focus", delay, closeDelay }))
        .on("blur", PreviewCardMessage.LeftTrigger({ reason: "trigger-focus", closeDelay: 0 }))
        // The card isn't modal, so Escape on the focused link closes it too.
        .on("keydown", (k) => (k.key === "Escape" && props.open ? PreviewCardMessage.Dismissed({ reason: "escape" }) : undefined), {
          preventDefault: true
        }))
    return {
      open: props.open,
      triggerId: props.open ? anchorId() : null,
      openReason: props.open ? model.reason : null,
      side,
      align,
      trigger: <B extends View.PartTarget<"view" | "row" | "col">>(o: {
        readonly element: B
        readonly delay?: number | undefined
        readonly closeDelay?: number | undefined
      }) => {
        drawnTrigger = ownId(o.element) ?? drawnTrigger
        return triggerPart(o.element as any, drawnTrigger, o.delay ?? DELAY, o.closeDelay ?? CLOSE_DELAY) as ReturnType<B["attr"]>
      },
      portal: mounted(p.part(layout, (b, hidden: boolean) => b.style({ hidden })), props.open, props.keepMounted === true),
      backdrop: p.part(layout, (b) => b.style({ layer: true, w: "full", h: "full" })),
      positioner: p.part(layout, (b) =>
        b.style({ layer: true, anchor: anchorId(), side, anchorAlign: align, anchorGap: props.sideOffset ?? 8, anchorFit: true })
          .on("dismiss", (d) => PreviewCardMessage.Dismissed({ reason: d.reason }))
          .on("hover", (h) => (h.inside ? PreviewCardMessage.EnteredPopup() : PreviewCardMessage.LeftPopup()))),
      popup: reading(
        p.part(layout, (b, id: string) => b.style({ id, ...Motion.appears })),
        (b) => ownId(b) ?? popupId
      ),
      arrow: p.part(layout, (b) => b),
      viewport: p.part(layout, (b) => b)
    }
  }
})
