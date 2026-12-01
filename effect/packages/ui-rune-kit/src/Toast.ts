import { Rune, RuneCommand } from "@effect/ui-rune"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import { heading, layout } from "./internal/parts.ts"

export const ToastData = Schema.Struct({
  id: Schema.String,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  type: Schema.optional(Schema.String),
  timeout: Schema.optional(Schema.Number),
  priority: Schema.optional(Schema.Literals(["low", "high"]))
})
export type ToastData = typeof ToastData.Type

/** A toast as the provider's parts draw it. Rune's `enter` and `exit` transitions animate it in and out. */
export interface ToastItem extends ToastData {
  readonly transitionStatus: "starting" | "ending" | undefined
  readonly limited: boolean
}

export const ToastSwipeDirection = Schema.Literals(["up", "down", "left", "right"])
export type ToastSwipeDirection = typeof ToastSwipeDirection.Type

export const ToastProviderProps = Schema.Struct({
  timeout: Schema.optional(Schema.Number),
  limit: Schema.optional(Schema.Number),
  topLayer: Schema.optional(Schema.Boolean),
  swipeDirections: Schema.optional(Schema.Array(ToastSwipeDirection))
})
export type ToastProviderProps = typeof ToastProviderProps.Type

export const ToastProviderEvents = UiSchema.TaggedEnum({ Dismissed: { id: Schema.String } })
export type ToastProviderEvents = typeof ToastProviderEvents.Type

// The first three are what senders post; the rest come from the parts and the timers.
const ToastProviderMessage = UiSchema.TaggedEnum({
  RequestedAdd: { toast: ToastData },
  RequestedUpdate: ToastData.fields,
  RequestedClose: { id: Schema.String },
  ClickedClose: { id: Schema.String },
  PressedEscape: { id: Schema.String },
  HoveredToast: { id: Schema.String, inside: Schema.Boolean },
  FocusedToast: { id: Schema.String, focused: Schema.Boolean },
  Swiped: { id: Schema.String, phase: Schema.String, dx: Schema.Number, dy: Schema.Number },
  CompletedWaitBeforeDismissal: { id: Schema.String }
})

// Newest first. The timers run while no toast is hovered, focused or swiped.
const ToastProviderModel = Schema.Struct({
  toasts: Schema.Array(ToastData),
  hovering: Schema.Array(Schema.String),
  focused: Schema.Array(Schema.String),
  swiping: Schema.Array(Schema.String)
})
type Model = typeof ToastProviderModel.Type

const sleep = (millis: number) => (millis > 0 ? Effect.sleep(millis) : Effect.yieldNow)

// One run per toast: a new run replaces the running one, and a pause interrupts them all.
const WaitBeforeDismissal = Command.make(
  "WaitBeforeDismissal",
  { args: { id: Schema.String, timeout: Schema.Number }, mode: "switch", group: ["id"] },
  ({ id, timeout }) => Effect.as(sleep(timeout), ToastProviderMessage.CompletedWaitBeforeDismissal({ id }))
)

const SWIPE_DISTANCE = 40

const expandedBy = (model: Model) => model.hovering.length > 0 || model.focused.length > 0
const pausedBy = (model: Model) => expandedBy(model) || model.swiping.length > 0
const timeoutOf = (toast: ToastData, props: ToastProviderProps) => toast.timeout ?? props.timeout ?? 5000
const timed = (toast: ToastData, props: ToastProviderProps) => toast.type !== "loading" && timeoutOf(toast, props) > 0
const wait = (toast: ToastData, props: ToastProviderProps) =>
  WaitBeforeDismissal.make({ id: toast.id, timeout: timeoutOf(toast, props) })
const stop = (id: string) => Command.interrupt(WaitBeforeDismissal, { id })
const without = (ids: ReadonlyArray<string>, id: string) => ids.filter((other) => other !== id)
const shown = (model: Model, id: string) => model.toasts.find((toast) => toast.id === id)
const replace = (model: Model, next: ToastData) => model.toasts.map((toast) => (toast.id === next.id ? next : toast))
const spoken = (toast: ToastData) => [toast.title, toast.description].filter((s) => s !== undefined && s !== "").join(". ")
const announce = (toast: ToastData) => RuneCommand.announce(spoken(toast), { assertive: toast.priority === "high" })

const swiped = (directions: ReadonlyArray<ToastSwipeDirection>, dx: number, dy: number) =>
  directions.some((d) =>
    d === "up" ? dy <= -SWIPE_DISTANCE : d === "down" ? dy >= SWIPE_DISTANCE : d === "left" ? dx <= -SWIPE_DISTANCE : dx >= SWIPE_DISTANCE
  )

/**
 * Holds the toasts that components and services post with `$.send(ToastProvider, ...)` or
 * through `Toaster`. Each toast closes after its timeout, which pauses while a toast is hovered,
 * focused or swiped; Escape on a focused toast and its close part dismiss it. New toasts are
 * announced, at once when `priority` is `"high"`.
 */
export const ToastProvider = Rune.component({
  name: "ToastProvider",
  props: ToastProviderProps,
  model: ToastProviderModel,
  message: ToastProviderMessage,
  events: ToastProviderEvents,
  shares: { value: () => ({}), receives: ["RequestedAdd", "RequestedUpdate", "RequestedClose"] }
}).make({
  init: () => ({ toasts: [], hovering: [], focused: [], swiping: [] }),
  update: ($, message) => {
    const timer = (toast: ToastData) => (timed(toast, $.props) ? (pausedBy($.model) ? [] : [wait(toast, $.props)]) : [stop(toast.id)])
    // Moves to `next`, pausing every timer or starting them again when the pause changes.
    const settle = (next: Model) => {
      const step = $.set(next)
      if (!pausedBy($.model) && pausedBy(next)) return step.run(Command.interrupt(WaitBeforeDismissal))
      if (pausedBy($.model) && !pausedBy(next)) {
        return step.run(...next.toasts.filter((toast) => timed(toast, $.props)).map((toast) => wait(toast, $.props)))
      }
      return step
    }
    const close = (id: string, user: boolean) => {
      if (shown($.model, id) === undefined) return $.model
      const step = settle({
        toasts: $.model.toasts.filter((toast) => toast.id !== id),
        hovering: without($.model.hovering, id),
        focused: without($.model.focused, id),
        swiping: without($.model.swiping, id)
      }).run(stop(id))
      return user ? step.emit(ToastProviderEvents.Dismissed({ id })) : step
    }
    switch (message._tag) {
      case "RequestedAdd": {
        const { toast } = message
        const existing = shown($.model, toast.id)
        const toasts = existing === undefined ? [toast, ...$.model.toasts] : replace($.model, toast)
        return $.set({ ...$.model, toasts }).run(...timer(toast), announce(toast))
      }
      case "RequestedUpdate": {
        const { _tag, id, ...changes } = message
        const entry = shown($.model, id)
        if (entry === undefined) return $.model
        const next = { ...entry, ...changes }
        const step = $.set({ ...$.model, toasts: replace($.model, next) })
        const said = spoken(next) !== spoken(entry) ? [announce(next)] : []
        const running = timed(entry, $.props) && timed(next, $.props) && changes.timeout === undefined
        return running ? step.run(...said) : step.run(...timer(next), ...said)
      }
      case "RequestedClose":
        return close(message.id, false)
      case "ClickedClose":
      case "PressedEscape":
        return close(message.id, true)
      case "CompletedWaitBeforeDismissal":
        return pausedBy($.model) ? $.model : close(message.id, true)
      case "HoveredToast": {
        const hovering = without($.model.hovering, message.id)
        return settle({ ...$.model, hovering: message.inside ? [...hovering, message.id] : hovering })
      }
      case "FocusedToast": {
        const focused = without($.model.focused, message.id)
        return settle({ ...$.model, focused: message.focused ? [...focused, message.id] : focused })
      }
      case "Swiped": {
        const { dx, dy, id, phase } = message
        if (shown($.model, id) === undefined) return $.model
        if (phase === "up") {
          if (swiped($.props.swipeDirections ?? [], dx, dy)) return close(id, true)
          return settle({ ...$.model, swiping: without($.model.swiping, id) })
        }
        return $.model.swiping.includes(id) ? $.model : settle({ ...$.model, swiping: [...$.model.swiping, id] })
      }
    }
  },
  parts: (p, model) => {
    const expanded = expandedBy(model)
    const limit = p.props.limit ?? 3
    const toasts: ReadonlyArray<ToastItem> = model.toasts.map((toast, index) => ({
      ...toast,
      transitionStatus: undefined,
      limited: index >= limit
    }))
    const directions = p.props.swipeDirections ?? []
    const viewport = p.part(layout, (b, label: string) =>
      b.style({ role: "region", label, ...(p.props.topLayer === false ? {} : { layer: true }) }))
    const rootPart = p.part(layout, (b, toast: ToastItem, motion: { readonly enter: string; readonly exit: string }) => {
      const el = b.style({
        role: toast.priority === "high" ? "alertdialog" : "dialog",
        focusable: !toast.limited,
        disabled: toast.limited,
        labelledBy: toast.title === undefined ? undefined : p.id("title", toast.id),
        describedBy: toast.description === undefined ? undefined : p.id("description", toast.id),
        enter: motion.enter,
        exit: motion.exit
      })
        .on("keydown", ({ key }) => (key === "Escape" ? ToastProviderMessage.PressedEscape({ id: toast.id }) : undefined))
        .on("hover", ({ inside }) => ToastProviderMessage.HoveredToast({ id: toast.id, inside }))
        .on("focus", ToastProviderMessage.FocusedToast({ id: toast.id, focused: true }))
        .on("blur", ToastProviderMessage.FocusedToast({ id: toast.id, focused: false }))
      return directions.length === 0
        ? el
        : el.on("drag", (d) => ToastProviderMessage.Swiped({ id: toast.id, phase: d.phase, dx: d.dx, dy: d.dy }))
    })
    const withToast = <P extends View.Part<any, [toast: ToastItem], any>>(part: P) =>
      View.wrapPart(part, <B extends View.PartTarget<"view" | "row" | "col" | "text">>(
        { element, toast }: { readonly element: B; readonly toast: ToastItem }
      ): ReturnType<B["attr"]> => part(element, toast))
    const own = (element: object) => (element as { readonly elementProps: Readonly<Record<string, unknown>> }).elementProps
    return {
      toasts,
      expanded,
      viewport: View.wrapPart(viewport, <B extends View.PartTarget<"view" | "row" | "col">>(element: B): ReturnType<B["attr"]> => {
        const label = own(element).label
        return viewport(element, typeof label === "string" ? label : "Notifications")
      }),
      // The key keeps a toast's element as the list changes; a part can't set it.
      root: View.wrapPart(rootPart, <B extends View.PartTarget<"view" | "row" | "col"> & { readonly key: (key: string) => B }>(
        { element, toast }: { readonly element: B; readonly toast: ToastItem }
      ): ReturnType<B["attr"]> => {
        const props = own(element)
        const motion = {
          enter: typeof props.enter === "string" ? props.enter : "fade slide-up:12",
          exit: typeof props.exit === "string" ? props.exit : "fade"
        }
        return rootPart(element.key(toast.id), toast, motion)
      }),
      content: withToast(p.part(layout, (b, _toast: ToastItem) => b)),
      title: withToast(p.part(heading, (b, toast: ToastItem) => b.style({ id: p.id("title", toast.id) }))),
      description: withToast(p.part(heading, (b, toast: ToastItem) => b.style({ id: p.id("description", toast.id) }))),
      action: withToast(p.part(layout, (b, _toast: ToastItem) => b.style({ role: "button", focusable: true }))),
      close: withToast(p.part(layout, (b, toast: ToastItem) =>
        b.style({ role: "button", focusable: true }).on("press", ToastProviderMessage.ClickedClose({ id: toast.id }))))
    }
  }
})
