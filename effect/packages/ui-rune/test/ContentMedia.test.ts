import { describe, expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneContent } from "../src/index.ts"
import { props, tags } from "../src/internal/protocol.ts"
import { RuneTest } from "../src/testing/index.ts"

const Heard = UiSchema.TaggedEnum({
  Loaded: { markers: Schema.Array(Schema.String), duration: Schema.Number },
  Ended: {},
  Failed: { message: Schema.String },
  PressedProbe: {},
  PressedProbeFile: {},
  PressedVoice: {},
  PressedMute: {},
  Answered: { value: Schema.String }
})

const clip = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])
const anim = new Uint8Array([123, 125])

const Media = Rune.component({ name: "Media", model: Schema.Array(Schema.String), message: Heard }).make({
  init: () => [],
  update: {
    Loaded: ($, m) => [...$.model, `load:${m.markers.join(",")}:${m.duration}`],
    Ended: ($) => [...$.model, "ended"],
    Failed: ($, m) => [...$.model, `failed:${m.message}`],
    PressedProbe: ($) =>
      $.run(
        RuneContent.probeImage(
          { bytes: new Uint8Array([137, 80, 78, 71]) },
          (o) => Heard.Answered({ value: o._tag === "Done" ? `${o.value.uprightWidth}x${o.value.uprightHeight}` : o.message })
        )
      ),
    PressedProbeFile: ($) =>
      $.run(
        RuneContent.probeImage({ path: "photo.jpg" }, (o) => Heard.Answered({ value: o._tag === "Done" ? "done" : o.message }))
      ),
    PressedVoice: ($) =>
      $.run(
        RuneContent.openVoice(
          { silent: true, echoCancellation: true },
          (o) => Heard.Answered({ value: o._tag === "Done" ? `voice:${o.value.handle}` : o.message })
        )
      ),
    PressedMute: ($) =>
      $.run(
        RuneContent.controlVoice(
          1,
          { action: "clear", muted: true },
          (o) => Heard.Answered({ value: o._tag === "Done" ? `${o.value.state}:${o.value.muted}` : o.message })
        )
      ),
    Answered: ($, m) => [...$.model, m.value]
  },
  view: (h, log) =>
    h.col.children(
      h.lottie.style({ id: "spinner", w: 64, h: 64, src: anim, loop: false, marker: "intro", progress: 0.25, fps: 30, fit: "cover" })
        .on("load", (p) => Heard.Loaded({ markers: p.markers, duration: p.duration }))
        .on("ended", () => Heard.Ended())
        .on("error", (p) => Heard.Failed({ message: p.message })),
      h.video.style({ id: "clip", w: 160, h: 90, src: clip, fit: "fill" }),
      h.markdown.style({
        id: "md",
        source: "Ask [Gmail](plugin:gmail), then `Ctrl+K`",
        streaming: true,
        streamingMotion: false,
        reveal: 0.2,
        revealUnit: "grapheme",
        shortcutKeycaps: false,
        linkPills: [{ prefix: "plugin:", fill: "accent", ring: "border", ringWidth: 1, radius: 999, image: "gmail.png" }]
      }),
      h.row.style({ id: "probe" }).on("press", Heard.PressedProbe()),
      h.row.style({ id: "probeFile" }).on("press", Heard.PressedProbeFile()),
      h.row.style({ id: "voice" }).on("press", Heard.PressedVoice()),
      h.row.style({ id: "mute" }).on("press", Heard.PressedMute()),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("Lottie, media bytes and image headers", () => {
  it.effect("sends the lottie tag, its props and in-memory media", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Media, {})
      const created = t.ops.filter((op) => op[0] === "create").map((op) => op[2])
      expect(created).toContain(tags.lottie)
      expect(t.prop("spinner", "src")).toEqual(anim)
      expect(t.prop("spinner", "marker")).toBe("intro")
      expect(t.prop("spinner", "progress")).toBe(0.25)
      expect(t.prop("spinner", "fit")).toBe("cover")
      expect(t.prop("clip", "src")).toEqual(clip)
      expect(t.prop("clip", "fit")).toBe("fill")
      expect(props.marker).toBeGreaterThan(props.lineLayouts)
      expect(t.prop("md", "streamingMotion")).toBe(false)
      expect(t.prop("md", "revealUnit")).toBe("grapheme")
      expect(t.prop("md", "shortcutKeycaps")).toBe(false)
      expect(t.prop("md", "linkPills")).toEqual([
        { prefix: "plugin:", fill: "accent", ring: "border", ringWidth: 1, radius: 999, image: "gmail.png" }
      ])
    }).pipe(Effect.scoped))

  it.effect("routes a lottie's load, ended and error", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Media, {})
      const spinner = t.find("spinner")!
      yield* t.emitTo(spinner, "load", {
        status: "loaded",
        width: 100,
        height: 100,
        duration: 1,
        frames: 60,
        frameRate: 60,
        markers: ["intro", "outro"]
      })
      yield* t.emitTo(spinner, "ended", {})
      yield* t.emitTo(spinner, "error", { message: "bad archive" })
      expect(t.text("log")).toBe("load:intro,outro:1 ended failed:bad archive")
    }).pipe(Effect.scoped))

  it.effect("probes an image header through a content call", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Media, {})
      t.answerContent((op, _node, args) => {
        if (op !== "probeImage") throw new Error("unexpected")
        if ("path" in (args as object)) throw new Error("photo.jpg: not found")
        return { width: 3, height: 2, uprightWidth: 2, uprightHeight: 3, orientationKnown: true }
      })
      yield* t.press("probe")
      yield* t.press("probeFile")
      expect(t.text("log")).toBe("2x3 photo.jpg: not found")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["probeImage", -1, { bytes: new Uint8Array([137, 80, 78, 71]) }],
        ["probeImage", -1, { path: "photo.jpg" }]
      ])
    }).pipe(Effect.scoped))

  it.effect("opens and mutes a voice session through content calls", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Media, {})
      t.answerContent((op) =>
        op === "voiceOpen"
          ? { handle: 1, sampleRate: 48000, channels: 1 }
          : { state: "running", muted: true, echoCancellation: true, available: 0, dropped: 0, queued: 0, played: 0, free: 0, events: [] }
      )
      yield* t.press("voice")
      yield* t.press("mute")
      expect(t.text("log")).toBe("voice:1 running:true")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["voiceOpen", -1, { silent: true, echoCancellation: true }],
        ["audioControl", -1, { action: "clear", muted: true, handle: 1 }]
      ])
    }).pipe(Effect.scoped))
})
