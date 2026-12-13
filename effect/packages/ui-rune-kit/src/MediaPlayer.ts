import { Rune, RuneContent } from "@effect/ui-rune"
import * as Schema from "effect/Schema"
import * as UiSchema from "effect/ui/UiSchema"
import { clamp, idOf, layout, targets } from "./internal/parts.ts"

export const MediaPlayerProps = Schema.Struct({
  /** A file path or URL. */
  src: Schema.String,
  autoPlay: Schema.optional(Schema.Boolean),
  loop: Schema.optional(Schema.Boolean),
  muted: Schema.optional(Schema.Boolean),
  /** From 0 to 1. */
  volume: Schema.optional(Schema.Number),
  /** Seconds a seek bar's arrow key moves. */
  seekStep: Schema.optional(Schema.Number),
  id: Schema.optional(Schema.String)
})
export type MediaPlayerProps = typeof MediaPlayerProps.Type

const Status = Schema.Literals(["loading", "ready", "ended", "error"])
export type MediaPlayerStatus = typeof Status.Type

const MediaPlayerModel = Schema.Struct({
  source: Schema.String,
  playing: Schema.Boolean,
  time: Schema.Number,
  duration: Schema.Number,
  status: Status,
  error: Schema.NullOr(Schema.String)
})
type Model = typeof MediaPlayerModel.Type

export const MediaPlayerEvents = UiSchema.TaggedEnum({
  Toggled: { playing: Schema.Boolean },
  Ended: {},
  Failed: { message: Schema.String }
})
export type MediaPlayerEvents = typeof MediaPlayerEvents.Type

const MediaPlayerMessage = UiSchema.TaggedEnum({
  PressedPlay: {},
  Loaded: { duration: Schema.Number },
  Ticked: { time: Schema.Number, duration: Schema.Number },
  Ended: {},
  Failed: { message: Schema.String },
  SteppedSeek: { delta: Schema.Number },
  RequestedSeek: { value: Schema.Number },
  Seeked: { found: Schema.Boolean }
})

const mediaRef = Rune.ref("media-player-media")

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

/** A new source starts over: what the model says about the last one no longer holds. */
const current = (model: Model, props: MediaPlayerProps): Model =>
  model.source === props.src
    ? model
    : { source: props.src, playing: props.autoPlay === true, time: 0, duration: 0, status: "loading", error: null }

/**
 * Plays a `video` or `audio` element: owns playing, time, duration and the error, and gives the
 * parts for a play button and a seek bar. The seek bar is a slider: arrow keys step `seekStep`
 * seconds and assistive technology sets it; both seek with `RuneContent.seek`.
 */
export const MediaPlayer = Rune.component({
  name: "MediaPlayer",
  props: MediaPlayerProps,
  model: MediaPlayerModel,
  message: MediaPlayerMessage,
  events: MediaPlayerEvents
}).make({
  init: ({ props }) => current({ source: "", playing: false, time: 0, duration: 0, status: "loading", error: null }, props),
  update: {
    PressedPlay: ($) => {
      const model = current($.model, $.props)
      if (model.status === "error") return $.model
      const playing = !model.playing
      return $.set({ ...model, playing, ...(playing && model.status === "ended" ? { time: 0, status: "ready" as const } : {}) })
        .emit(MediaPlayerEvents.Toggled({ playing }))
    },
    Loaded: ($, m) => $.set({ ...current($.model, $.props), duration: m.duration, status: "ready" }),
    Ticked: ($, m) => $.set({ ...current($.model, $.props), time: m.time, duration: m.duration }),
    Ended: ($) => $.set({ ...current($.model, $.props), playing: false, status: "ended" }).emit(MediaPlayerEvents.Ended()),
    Failed: ($, m) => $.set({ ...current($.model, $.props), playing: false, status: "error", error: m.message }).emit(MediaPlayerEvents.Failed(m)),
    SteppedSeek: ($, m) => {
      const model = current($.model, $.props)
      const to = clamp(model.time + m.delta * ($.props.seekStep ?? 5), 0, model.duration)
      return $.set({ ...model, time: to }).run(RuneContent.seek(mediaRef, to, (r) => MediaPlayerMessage.Seeked(r)))
    },
    RequestedSeek: ($, m) => {
      const model = current($.model, $.props)
      const to = clamp(m.value, 0, model.duration)
      return $.set({ ...model, time: to }).run(RuneContent.seek(mediaRef, to, (r) => MediaPlayerMessage.Seeked(r)))
    },
    Seeked: ($) => $.model
  },
  parts: (p, stored) => {
    const model = current(stored, p.props)
    const id = idOf(p)
    return {
      ...model,
      /** `0:03 / 1:20`. */
      timeText: `${clock(model.time)} / ${clock(model.duration)}`,
      /** The `video` or `audio` element. */
      media: p.part(["video", "audio"], (b) =>
        b.style({
          id: id("media"),
          src: p.props.src,
          playing: model.playing,
          loop: p.props.loop,
          muted: p.props.muted,
          volume: p.props.volume
        })
          .ref(mediaRef)
          .on("load", (l) => MediaPlayerMessage.Loaded({ duration: l.duration }))
          .on("timeupdate", (t) => MediaPlayerMessage.Ticked(t))
          .on("ended", MediaPlayerMessage.Ended())
          .on("error", (e) => MediaPlayerMessage.Failed({ message: e.message }))),
      playButton: p.part(targets, (b) =>
        b.style({
          id: id("play"),
          role: "button",
          label: model.playing ? "Pause" : "Play",
          focusable: true,
          disabled: model.status === "error"
        }).on("press", MediaPlayerMessage.PressedPlay())),
      seekBar: p.part(layout, (b) =>
        b.style({
          id: id("seek"),
          role: "slider",
          label: "Seek",
          focusable: true,
          range: [model.time, 0, model.duration],
          step: p.props.seekStep ?? 5,
          disabled: model.status === "loading" || model.status === "error"
        })
          .on("step", ({ delta }) => MediaPlayerMessage.SteppedSeek({ delta }))
          .on("setvalue", ({ value }) => MediaPlayerMessage.RequestedSeek({ value }))),
      /** The share played, from 0 to 100, for a seek bar's fill. */
      progress: model.duration > 0 ? clamp(model.time / model.duration * 100, 0, 100) : 0
    }
  }
})
