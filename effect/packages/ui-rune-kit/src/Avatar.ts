import { Rune } from "@effect/ui-rune"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Subscription from "effect/ui/Subscription"
import * as UiSchema from "effect/ui/UiSchema"
import * as View from "effect/ui/View"
import { layout } from "./internal/parts.ts"

export const AvatarProps = Schema.Struct({
  src: Schema.optional(Schema.Union([Schema.String, Schema.Uint8Array])),
  fallbackDelay: Schema.optional(Schema.Number)
})
export type AvatarProps = typeof AvatarProps.Type

export type AvatarImageLoadingStatus = "loading" | "loaded" | "error"

const Status = Schema.Literals(["loading", "loaded", "error"])

// What a report was about: the URL or path, or the bytes' length and a hash of them.
const sourceKey = (src: string | Uint8Array | undefined): string => {
  if (src === undefined || src.length === 0) return ""
  if (typeof src === "string") return `url:${src}`
  let hash = 2166136261
  for (const byte of src) hash = Math.imul(hash ^ byte, 16777619)
  return `bytes:${src.length}:${hash >>> 0}`
}

const AvatarModel = Schema.Struct({
  report: Schema.NullOr(Schema.Struct({ source: Schema.String, status: Status })),
  delayElapsed: Schema.Boolean
})

const AvatarMessage = UiSchema.TaggedEnum({
  Loaded: { source: Schema.String, status: Status },
  ElapsedFallbackDelay: {}
})

/**
 * An image with a fallback, such as initials, while it loads or when it fails. The image
 * stays mounted while it loads, out of flow and transparent, so Rune can decode it; the
 * fallback shows once `fallbackDelay` milliseconds have passed and the image isn't loaded.
 */
export const Avatar = Rune.component({
  name: "Avatar",
  props: AvatarProps,
  model: AvatarModel,
  message: AvatarMessage
}).make({
  init: ({ props }) => ({ report: null, delayElapsed: !((props.fallbackDelay ?? 0) > 0) }),
  update: {
    Loaded: ($, m) => $.evolve({ report: () => ({ source: m.source, status: m.status }) }),
    ElapsedFallbackDelay: ($) => $.evolve({ delayElapsed: () => true })
  },
  subscriptions: ({ model, props }) => [
    !model.delayElapsed &&
    Subscription.make("fallbackDelay", props.fallbackDelay ?? 0, (delay) =>
      Stream.fromEffect(Effect.sleep(delay)).pipe(Stream.as(AvatarMessage.ElapsedFallbackDelay())))
  ],
  parts: (p, model) => {
    const source = sourceKey(p.props.src)
    const status: AvatarImageLoadingStatus = source === ""
      ? "error"
      : model.report !== null && model.report.source === source
      ? model.report.status
      : "loading"
    const src = p.props.src
    const image = p.part(["image"], (b) => {
      const el = b.style({ src, ...(status === "loaded" ? {} : { opacity: 0, at: [0, 0] as const }) })
      return el.on("load", ({ status }) => AvatarMessage.Loaded({ source, status }))
    })
    const fallback = p.part(["text", ...layout], (b) => b)
    const showsFallback = status !== "loaded" && model.delayElapsed
    return {
      imageLoadingStatus: status,
      root: p.part(layout, (b) => b),
      /** The image; `undefined` without a source. */
      image: View.wrapPart(image, <B extends View.PartTarget<"image">>(element: B): ReturnType<B["attr"]> | undefined => {
        const shown = image(element)
        return status === "error" && source === "" ? undefined : shown
      }),
      /** The fallback; `undefined` while the image shows or the delay runs. */
      fallback: View.wrapPart(fallback, <B extends View.PartTarget<"text" | "view" | "row" | "col">>(element: B): ReturnType<B["attr"]> | undefined => {
        const shown = fallback(element)
        return showsFallback ? shown : undefined
      })
    }
  }
})
