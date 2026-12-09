import { assert, describe, expect, it, layer } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Rune, RuneContent } from "../src/index.ts"
import { tags } from "../src/internal/protocol.ts"
import { RuneLocator, RunePlay, RuneTest } from "../src/testing/index.ts"
import { RuneWeb } from "../src/web/index.ts"

const Msg = UiSchema.TaggedEnum({
  Linked: { href: Schema.String },
  Typed: { value: Schema.String, focus: Schema.Number },
  Sorted: { column: Schema.String, direction: Schema.String },
  Ticked: { time: Schema.Number },
  Ended: {},
  Failed: { message: Schema.String },
  PressedSeek: {},
  Seeked: { found: Schema.Boolean },
  PressedBold: {},
  Bolded: { marks: Schema.Array(Schema.String) },
  PressedFind: {},
  Found: { ranges: Schema.String },
  PressedSuggest: {},
  Suggested: { words: Schema.Array(Schema.String) },
  PressedRecord: {},
  Recorded: { outcome: Schema.String }
})

const video = Rune.ref("clip")
const doc = Rune.ref("doc")

const Viewer = Rune.component({
  name: "Viewer",
  model: Schema.Struct({ log: Schema.Array(Schema.String), code: Schema.String }),
  message: Msg
}).make({
  init: () => ({ log: [], code: "let a = 1" }),
  update: {
    Linked: ($, m) => $.evolve({ log: (l) => [...l, `link:${m.href}`] }),
    Typed: ($, m) => $.evolve({ code: () => m.value, log: (l) => [...l, `typed:${m.focus}`] }),
    Sorted: ($, m) => $.evolve({ log: (l) => [...l, `sort:${m.column}:${m.direction}`] }),
    Ticked: ($, m) => $.evolve({ log: (l) => [...l, `time:${m.time}`] }),
    Ended: ($) => $.evolve({ log: (l) => [...l, "ended"] }),
    Failed: ($, m) => $.evolve({ log: (l) => [...l, `failed:${m.message}`] }),
    PressedSeek: ($) => $.run(RuneContent.seek(video, 3, (r) => Msg.Seeked(r))),
    Seeked: ($, m) => $.evolve({ log: (l) => [...l, `seeked:${m.found}`] }),
    PressedBold: ($) =>
      $.run(RuneContent.format(doc, "bold", (s) => Msg.Bolded({ marks: Option.match(s, { onNone: () => [], onSome: (s) => [...s.marks] }) }))),
    Bolded: ($, m) => $.evolve({ log: (l) => [...l, `marks:${m.marks.join(",")}`] }),
    PressedFind: ($) => $.run(RuneContent.findText("Café", "cafe", (r) => Msg.Found({ ranges: JSON.stringify(r) }))),
    Found: ($, m) => $.evolve({ log: (l) => [...l, `found:${m.ranges}`] }),
    PressedSuggest: ($) => $.run(RuneContent.spellSuggestions("teh", (words) => Msg.Suggested({ words: [...words] }))),
    Suggested: ($, m) => $.evolve({ log: (l) => [...l, `suggest:${m.words.join(",")}`] }),
    PressedRecord: ($) =>
      $.run(RuneContent.startRecording("note.wav", (o) => Msg.Recorded({ outcome: o._tag === "Done" ? o.value.state : o.message }))),
    Recorded: ($, m) => $.evolve({ log: (l) => [...l, `record:${m.outcome}`] })
  },
  view: (h, model) =>
    h.col.children(
      h.markdown.style({ id: "md", source: "[Effect](https://effect.website)", streaming: true }).on("link", (p) => Msg.Linked(p)),
      h.codeEditor.style({ id: "code", language: "ts", selection: [0, 3] }).value(model.code).on("input", (p) => Msg.Typed(p)),
      h.table.style({ id: "table", columns: [{ id: "name", sortable: true }], rows: [{ key: "a", cells: ["A"] }] })
        .on("sort", (p) => Msg.Sorted(p)),
      h.video.style({ id: "clip", src: "clip.mp4", playing: true }).ref(video)
        .on("timeupdate", (p) => Msg.Ticked(p))
        .on("ended", Msg.Ended())
        .on("error", (p) => Msg.Failed(p)),
      h.richText.style({ id: "doc", value: "<p>Hi</p>" }).ref(doc),
      h.card.style({ id: "card", title: "Card" }).children(h.badge.style({ id: "badge", text: "New" })),
      h.row.style({ id: "seek" }).on("press", Msg.PressedSeek()).children(h.text("Seek")),
      h.row.style({ id: "bold" }).on("press", Msg.PressedBold()).children(h.text("Bold")),
      h.row.style({ id: "find" }).on("press", Msg.PressedFind()).children(h.text("Find")),
      h.row.style({ id: "suggest" }).on("press", Msg.PressedSuggest()).children(h.text("Suggest")),
      h.row.style({ id: "record" }).on("press", Msg.PressedRecord()).children(h.text("Record")),
      h.text.style({ id: "log" }).children(model.log.join(" "))
    )
})

describe("content vocabulary", () => {
  it.effect("sends content props and hears content events", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Viewer, {})
      expect(t.prop("md", "source")).toBe("[Effect](https://effect.website)")
      expect(t.prop("md", "streaming")).toBe(true)
      expect(t.prop("code", "value")).toBe("let a = 1")
      expect(t.prop("code", "selection")).toEqual([0, 3])
      expect(t.prop("table", "columns")).toEqual([{ id: "name", sortable: true }])
      expect(t.ops.some(([op, , tag]) => op === "create" && tag === tags.card)).toBe(true)
      expect(t.text("card")).toBe("")
      expect(t.find("badge")).toBeDefined()
      yield* t.emitTo(t.find("md")!, "link", { href: "https://effect.website" })
      yield* t.emitTo(t.find("code")!, "input", { value: "let a = 12", anchor: 10, focus: 10 })
      expect(t.prop("code", "value")).toBe("let a = 12")
      yield* t.emitTo(t.find("table")!, "sort", { column: "name", direction: "descending" })
      yield* t.emitTo(t.find("clip")!, "timeupdate", { time: 1.5, duration: 4 })
      yield* t.emitTo(t.find("clip")!, "ended", {})
      yield* t.emitTo(t.find("clip")!, "error", { message: "no codec" })
      expect(t.text("log")).toBe("link:https://effect.website typed:10 sort:name:descending time:1.5 ended failed:no codec")
    }).pipe(Effect.scoped))

  it.effect("content Commands call the host and map its answers", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Viewer, {})
      t.answerContent((op, _node, args) => {
        switch (op) {
          case "seek":
            return undefined
          case "format":
            return { anchor: 0, focus: 2, marks: ["bold"], block: "paragraph" }
          case "find":
            return [[0, 4]]
          case "suggest":
            return (args as { word: string }).word === "teh" ? ["the", "ten"] : []
          default:
            throw new Error("recording isn't supported on this platform")
        }
      })
      for (const id of ["seek", "bold", "find", "suggest", "record"]) yield* t.press(id)
      expect(t.text("log")).toBe(
        "seeked:true marks:bold found:[[0,4]] suggest:the,ten record:recording isn't supported on this platform"
      )
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["seek", t.find("clip"), { seconds: 3 }],
        ["format", t.find("doc"), { action: "bold", value: undefined }],
        ["find", -1, { text: "Café", query: "cafe", language: undefined }],
        ["suggest", -1, { word: "teh" }],
        ["recordStart", -1, { path: "note.wav" }]
      ])
    }).pipe(Effect.scoped))

  it.effect("a Command about an element that isn't drawn fails without calling the host", () =>
    Effect.gen(function*() {
      const LonelyMsg = UiSchema.TaggedEnum({ PressedSeek: {}, Seeked: { found: Schema.Boolean } })
      const Lonely = Rune.component({ name: "Lonely", model: Schema.Array(Schema.String), message: LonelyMsg }).make({
        init: () => [],
        update: {
          PressedSeek: ($) => $.run(RuneContent.seek(video, 1, (r) => LonelyMsg.Seeked(r))),
          Seeked: ($, m) => [...$.model, `seeked:${m.found}`]
        },
        view: (h, log) => h.row.style({ id: "seek" }).on("press", LonelyMsg.PressedSeek()).children(h.text(log.join(" ")))
      })
      const t = yield* RuneTest.mount(Lonely, {})
      yield* t.press("seek")
      expect(t.text("seek")).toBe("seeked:false")
      expect(t.ops.some(([op]) => op === "content")).toBe(false)
    }).pipe(Effect.scoped))

  it.effect("media Commands float a video, probe a file and open a clip", () =>
    Effect.gen(function*() {
      const MediaMsg = UiSchema.TaggedEnum({ Float: {}, Probe: {}, Clip: {}, Got: { text: Schema.String } })
      const outcome = <A>(o: RuneContent.Outcome<A>, f: (a: A) => string) =>
        MediaMsg.Got({ text: o._tag === "Done" ? f(o.value) : `failed:${o.message}` })
      const Media = Rune.component({ name: "Media", model: Schema.Array(Schema.String), message: MediaMsg }).make({
        init: () => [],
        update: {
          Float: ($) => $.run(RuneContent.pictureInPicture(video, true, (o) => outcome(o, (on) => `pip:${on}`))),
          Probe: ($) =>
            $.run(RuneContent.probeMedia("clip.mp4", (o) => outcome(o, (i) => `probe:${i.width}x${i.height}:${i.duration}`))),
          Clip: ($) =>
            $.run(
              RuneContent.openAudioClip(
                { bytes: new Uint8Array(4), extension: "wav" },
                { loop: true, silent: true },
                (o) => outcome(o, (s) => `clip:${s.handle}:${s.duration}`)
              )
            ),
          Got: ($, { text }) => [...$.model, text]
        },
        view: (h, log) =>
          h.col.children(
            h.video.style({ id: "clip", src: "clip.mp4" }).ref(video),
            h.row.style({ id: "float" }).on("press", MediaMsg.Float()).children(h.text("Float")),
            h.row.style({ id: "probe" }).on("press", MediaMsg.Probe()).children(h.text("Probe")),
            h.row.style({ id: "play" }).on("press", MediaMsg.Clip()).children(h.text("Play")),
            h.text.style({ id: "log" }).children(log.join(" "))
          )
      })
      const t = yield* RuneTest.mount(Media, {})
      t.answerContent((op) => {
        switch (op) {
          case "pictureInPicture":
            return true
          case "probeMedia":
            return { width: 640, height: 360, duration: 4, sound: true, wideGamut: false }
          case "audioClipOpen":
            return { handle: 1, sampleRate: 48000, channels: 2, duration: 2.5 }
          default:
            return undefined
        }
      })
      for (const id of ["float", "probe", "play"]) yield* t.press(id)
      expect(t.text("log")).toBe("pip:true probe:640x360:4 clip:1:2.5")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["pictureInPicture", t.find("clip"), { on: true }],
        ["probeMedia", -1, { src: "clip.mp4" }],
        ["audioClipOpen", -1, { bytes: new Uint8Array(4), extension: "wav", loop: true, silent: true }]
      ])
    }).pipe(Effect.scoped))
})

describe("content on the web transport", () => {
  it.effect("maps content calls onto the module's export", () =>
    Effect.gen(function*() {
      const calls: Array<ReadonlyArray<unknown>> = []
      const module = new Proxy({}, {
        get: (_, name) => (...args: ReadonlyArray<unknown>) => {
          calls.push([String(name), ...args])
          return name === "effect_content" ? Promise.resolve(["the"]) : undefined
        }
      }) as RuneWeb.Module
      const answer = yield* Effect.promise(() => RuneWeb.transport(module).content("suggest", -1, { word: "teh" }))
      expect(answer).toEqual(["the"])
      expect(calls).toEqual([["effect_content", "suggest", -1, { word: "teh" }]])
    }))
})

layer(TestHost.layer(), { buildPerTest: true })("content in RunePlay", (it) => {
  it.effect("records content calls and answers them", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Viewer, {})
      play.answerContent((op) => op === "find" ? [[0, 4]] : undefined)
      yield* play.click(RuneLocator.id("find"))
      yield* play.click(RuneLocator.id("seek"))
      yield* play.expect(RuneLocator.id("log")).toHaveText("found:[[0,4]] seeked:true")
      assert.deepStrictEqual(play.calls, [
        ["find", undefined, { text: "Café", query: "cafe", language: undefined }],
        ["seek", "clip", { seconds: 3 }]
      ])
    }))
})
