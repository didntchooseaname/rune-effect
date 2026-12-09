import { assert, describe, expect, it, layer } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Rune, RuneCommand, RuneContent } from "../src/index.ts"
import { events, props, tags } from "../src/internal/protocol.ts"
import { RuneLocator, RunePlay, RuneTest } from "../src/testing/index.ts"
import { RuneWeb } from "../src/web/index.ts"

const Heard = UiSchema.TaggedEnum({
  Background: {},
  Seen: { visible: Schema.Boolean },
  Bottom: { atBottom: Schema.Boolean },
  Far: { far: Schema.Boolean },
  Zoomed: { action: Schema.String },
  Closed: { reason: Schema.String },
  Failed: { message: Schema.String },
  Pill: { pill: Schema.String },
  LinkHover: { inside: Schema.Boolean },
  LinkMenu: { x: Schema.Number },
  Settled: {},
  PressedCarets: {},
  PressedPill: {},
  PressedFind: {},
  PressedSvg: {},
  PressedLanguages: {},
  PressedWeb: {},
  Answered: { value: Schema.String }
})

const notes = Rune.ref("notes")
const doc = Rune.ref("doc")

const pulse = {
  beats: [{ at: 0, opacity: 0.4, scale: 0.9 }, { at: 0.4, translate: [0, 4] as const, easing: "ease-out" as const }],
  mode: "repeat" as const
}

const log = (entry: string) => (l: ReadonlyArray<string>) => [...l, entry]

const Gaps = Rune.component({
  name: "Gaps",
  model: Schema.Struct({ log: Schema.Array(Schema.String) }),
  message: Heard
}).make({
  init: () => ({ log: [] }),
  update: {
    Background: ($) => $.evolve({ log: log("background") }),
    Seen: ($, m) => $.evolve({ log: log(`visible:${m.visible}`) }),
    Bottom: ($, m) => $.evolve({ log: log(`bottom:${m.atBottom}`) }),
    Far: ($, m) => $.evolve({ log: log(`far:${m.far}`) }),
    Zoomed: ($, m) => $.evolve({ log: log(`zoom:${m.action}`) }),
    Closed: ($, m) => $.evolve({ log: log(`closed:${m.reason}`) }),
    Failed: ($, m) => $.evolve({ log: log(`failed:${m.message}`) }),
    Pill: ($, m) => $.evolve({ log: log(`pill:${m.pill}`) }),
    LinkHover: ($, m) => $.evolve({ log: log(`link:${m.inside}`) }),
    LinkMenu: ($, m) => $.evolve({ log: log(`menu:${m.x}`) }),
    Settled: ($) => $.evolve({ log: log("settled") }),
    PressedCarets: ($) =>
      $.run(
        RuneContent.carets(
          notes,
          { _tag: "set", carets: [0, [4, 7]] },
          (c) => Heard.Answered({ value: JSON.stringify(Option.getOrElse(c, () => [])) })
        )
      ),
    PressedPill: ($) =>
      $.run(
        RuneContent.insertPill(
          doc,
          { id: "user:ada", label: "Ada", range: [3, 6] },
          (s) => Heard.Answered({ value: Option.isSome(s) ? "pill" : "none" })
        )
      ),
    PressedFind: ($) =>
      $.run(
        RuneContent.findMarkdown(
          "Hello **world**",
          "world",
          (matches) => Heard.Answered({ value: JSON.stringify(matches) }),
          { case: "folded" }
        )
      ),
    PressedSvg: ($) =>
      $.run(
        RuneContent.mermaidSvg(
          "graph TD; A-->B",
          (o) => Heard.Answered({ value: o._tag === "Done" ? o.value : o.message }),
          { dark: true }
        )
      ),
    PressedLanguages: ($) => $.run(RuneContent.setSpellLanguages(["fr-FR"], (r) => Heard.Answered({ value: String(r.found) }))),
    PressedWeb: ($) => $.run(RuneContent.setWebDictionaries(["fr-FR"], (r) => Heard.Answered({ value: String(r.found) }))),
    Answered: ($, m) => $.evolve({ log: log(m.value) })
  },
  view: (h, model) =>
    h.col.style({ id: "root", sequence: pulse }).children(
      h.scroll.style({ id: "list", h: 100, scrollFade: { width: 16, feather: true, end: { width: 24, linear: true } }, farFromBottom: { min: 40 } })
        .on("atbottom", (p) => Heard.Bottom({ atBottom: p.atBottom }))
        .on("farfrombottom", (p) => Heard.Far({ far: p.far }))
        .children(
          h.view.style({
            id: "row",
            h: 400,
            helpRows: ["Send", { text: "Send later", keys: ["mod", "Enter"] }],
            arrivesWhole: true,
            foldGlide: "0.3:0",
            rowFace: "message"
          })
            .on("visible", (p) => Heard.Seen({ visible: p.visible }))
            .on("growthsettled", Heard.Settled())
        ),
      h.view.style({
        id: "pane",
        hoverGroupPointer: true,
        groupFocusWithin: "root",
        groupTransition: ["ease-out:0.15", "instant"],
        clipFadeLinear: [0, 8, 0, 8],
        shadow: { blur: 4 },
        shadowSequence: { beats: [{ at: 0, blur: 4 }, { at: 0.5, blur: 12, alpha: 0.4, easing: [0.4, 0, 0.2, 1] }] },
        matchedInPlace: true,
        lead: ["0.3:0.1", "0.4"],
        modalClickOutside: false,
        modalScope: "root"
      }).on("backgroundpress", Heard.Background()),
      h.text.style({ id: "line", hangingIndentChars: 2, selectionStyle: "chromium", linkMenu: false, linkCursor: "default" }).children(
        "See ",
        h.span.style({ id: "docs", href: "https://example.com/" })
          .on("hover", (p) => Heard.LinkHover({ inside: p.inside }))
          .on("contextmenu", (p) => Heard.LinkMenu({ x: p.x }))
          .children("docs")
      ),
      h.image.style({ id: "tiles", src: "tile.png", tile: [8, 8] }),
      h.textarea.style({ id: "notes", lineHomeEnd: true }).ref(notes),
      h.richText.style({ id: "doc", value: "<p>Hi @ad</p>", pillStyle: { fill: "accent" } }).ref(doc)
        .on("press", (p) => Heard.Pill({ pill: p.pill })),
      h.markdown.style({ id: "md", source: "Hello **world**", highlightText: { text: "world", current: 0, case: "folded" } }),
      h.imagePreview.style({ id: "preview", src: "photo.png", layer: true }).on("dismiss", (p) => Heard.Closed({ reason: p.reason })),
      h.previewFrame.style({ id: "frame", zoomLevel: "100%", layer: true })
        .on("zoom", (p) => Heard.Zoomed({ action: p.action }))
        .children(h.text("Page")),
      h.thumbnail.style({ id: "thumb", src: "clip.mp4", time: 2, precision: "keyframe" })
        .on("error", (p) => Heard.Failed({ message: p.message })),
      h.row.style({ id: "carets" }).on("press", Heard.PressedCarets()),
      h.row.style({ id: "pill" }).on("press", Heard.PressedPill()),
      h.row.style({ id: "find" }).on("press", Heard.PressedFind()),
      h.row.style({ id: "svg" }).on("press", Heard.PressedSvg()),
      h.row.style({ id: "languages" }).on("press", Heard.PressedLanguages()),
      h.row.style({ id: "web" }).on("press", Heard.PressedWeb()),
      h.text.style({ id: "log" }).children(model.log.join(" "))
    )
})

describe("the rest of Rune's surface", () => {
  it.effect("sends the new tags and props", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gaps, {})
      const created = t.ops.filter((op) => op[0] === "create").map((op) => op[2])
      expect(created).toEqual(expect.arrayContaining([tags.imagePreview, tags.previewFrame, tags.thumbnail]))
      expect(t.prop("root", "sequence")).toEqual(pulse)
      expect(t.prop("list", "farFromBottom")).toEqual({ min: 40 })
      expect(t.prop("list", "scrollFade")).toEqual({ width: 16, feather: true, end: { width: 24, linear: true } })
      expect(t.prop("row", "helpRows")).toEqual(["Send", { text: "Send later", keys: ["mod", "Enter"] }])
      expect(t.prop("pane", "lead")).toEqual(["0.3:0.1", "0.4"])
      expect(t.prop("pane", "modalClickOutside")).toBe(false)
      expect(t.prop("tiles", "tile")).toEqual([8, 8])
      expect(t.prop("frame", "zoomLevel")).toBe("100%")
      expect(t.prop("thumb", "precision")).toBe("keyframe")
      expect(t.prop("md", "highlightText")).toEqual({ text: "world", current: 0, case: "folded" })
      expect(t.text("frame")).toBe("Page")
      expect(Object.keys(events)).toEqual(expect.arrayContaining(["backgroundpress", "visible", "atbottom", "farfrombottom", "zoom"]))
      expect(Object.keys(events).length).toBeLessThanOrEqual(53)
      expect(props.pillStyle).toBeGreaterThan(props.mirrorInRtl)
    }).pipe(Effect.scoped))

  it.effect("routes the new events to their handlers", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gaps, {})
      yield* t.emitTo(t.find("list")!, "atbottom", { atBottom: true })
      yield* t.emitTo(t.find("list")!, "farfrombottom", { far: false })
      yield* t.emitTo(t.find("row")!, "visible", { visible: true })
      yield* t.emitTo(t.find("pane")!, "backgroundpress")
      yield* t.emitTo(t.find("frame")!, "zoom", { action: "in" })
      yield* t.emitTo(t.find("preview")!, "dismiss", { reason: "close" })
      yield* t.emitTo(t.find("doc")!, "press", { pill: "user:ada" })
      yield* t.emitTo(t.find("docs")!, "hover", { inside: true })
      yield* t.emitTo(t.find("docs")!, "contextmenu", { x: 12, y: 4 })
      yield* t.emitTo(t.find("thumb")!, "error", { message: "unsupported" })
      yield* t.emitTo(t.find("row")!, "growthsettled")
      expect(t.text("log")).toBe(
        "bottom:true far:false visible:true background zoom:in closed:close pill:user:ada link:true menu:12 failed:unsupported settled"
      )
    }).pipe(Effect.scoped))

  it.effect("the new content Commands call the host and map its answers", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Gaps, {})
      t.answerContent((op) => {
        switch (op) {
          case "carets":
            return [[0, 0], [4, 7]]
          case "format":
            return { anchor: 6, focus: 6, marks: [], block: "paragraph" }
          case "findMarkdown":
            return [[[8, 13]]]
          case "mermaidSvg":
            return "<svg/>"
          case "spellSetLanguages":
            return null
          default:
            throw new Error("only on the web")
        }
      })
      for (const id of ["carets", "pill", "find", "svg", "languages", "web"]) yield* t.press(id)
      expect(t.text("log")).toBe("[[0,0],[4,7]] pill [[[8,13]]] <svg/> true false")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["carets", t.find("notes"), { action: "set", carets: [0, [4, 7]] }],
        ["format", t.find("doc"), { action: "pill", value: "user:ada", label: "Ada", range: [3, 6] }],
        ["findMarkdown", -1, { source: "Hello **world**", query: "world", case: "folded" }],
        ["mermaidSvg", -1, { source: "graph TD; A-->B", dark: true, bare: false }],
        ["spellSetLanguages", -1, { languages: ["fr-FR"] }],
        ["spellWebDictionaries", -1, { languages: ["fr-FR"] }]
      ])
    }).pipe(Effect.scoped))
})

const AudioMessage = UiSchema.TaggedEnum({
  PressedOpen: {},
  PressedPush: {},
  PressedRead: {},
  PressedClose: {},
  Answered: { value: Schema.String }
})

const Audio = Rune.component({ name: "Audio", model: Schema.Array(Schema.String), message: AudioMessage }).make({
  init: () => [],
  update: {
    PressedOpen: ($) =>
      $.run(
        RuneContent.openAudioOutput(
          { format: "i16", silent: true },
          (o) => AudioMessage.Answered({ value: o._tag === "Done" ? `open:${o.value.handle}` : o.message })
        )
      ),
    PressedPush: ($) =>
      $.run(
        RuneContent.pushAudio(
          1,
          new Uint8Array(8),
          (o) => AudioMessage.Answered({ value: o._tag === "Done" ? `push:${o.value.accepted}` : o.message })
        )
      ),
    PressedRead: ($) =>
      $.run(
        RuneContent.readAudio(
          2,
          (o) => AudioMessage.Answered({ value: o._tag === "Done" ? `read:${Array.from(o.value.samples).join(",")}` : o.message }),
          2
        )
      ),
    PressedClose: ($) => $.run(RuneContent.closeAudio(1, (r) => AudioMessage.Answered({ value: `close:${r.found}` }))),
    Answered: ($, m) => [...$.model, m.value]
  },
  view: (h, log) =>
    h.col.children(
      h.row.style({ id: "open" }).on("press", AudioMessage.PressedOpen()),
      h.row.style({ id: "push" }).on("press", AudioMessage.PressedPush()),
      h.row.style({ id: "read" }).on("press", AudioMessage.PressedRead()),
      h.row.style({ id: "close" }).on("press", AudioMessage.PressedClose()),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("audio streams", () => {
  it.effect("open, push, read and close through content calls", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Audio, {})
      t.answerContent((op) => {
        switch (op) {
          case "audioOpen":
            return { handle: 1, sampleRate: 48000, channels: 2, backend: "silent" }
          case "audioPush":
            return { accepted: 8, free: 1024 }
          case "audioRead":
            return { samples: new Uint8Array(new Float32Array([0.5, -0.25]).buffer), level: 0.1, dropped: 0 }
          default:
            return null
        }
      })
      for (const id of ["open", "push", "read", "close"]) yield* t.press(id)
      expect(t.text("log")).toBe("open:1 push:8 read:0.5,-0.25 close:true")
      const calls = t.ops.filter(([op]) => op === "content").map(([, name, node, args]) => [name, node, args])
      expect(calls).toEqual([
        ["audioOpen", -1, { format: "i16", silent: true }],
        ["audioPush", -1, { handle: 1, bytes: new Uint8Array(8) }],
        ["audioRead", -1, { handle: 2, max: 2 }],
        ["audioClose", -1, { handle: 1 }]
      ])
    }).pipe(Effect.scoped))
})

describe("the new calls on the web transport", () => {
  it.effect("go through the module's content export", () =>
    Effect.gen(function*() {
      const calls: Array<ReadonlyArray<unknown>> = []
      const module = new Proxy({}, {
        get: (_, name) => (...args: ReadonlyArray<unknown>) => {
          calls.push([String(name), ...args])
          return name === "effect_content" ? Promise.resolve("<svg/>") : undefined
        }
      }) as RuneWeb.Module
      const answer = yield* Effect.promise(() => RuneWeb.transport(module).content("mermaidSvg", -1, { source: "graph TD; A-->B" }))
      expect(answer).toBe("<svg/>")
      expect(calls).toEqual([["effect_content", "mermaidSvg", -1, { source: "graph TD; A-->B" }]])
    }))
})

const PaneMessage = UiSchema.TaggedEnum({ Background: {}, Dismissed: {}, PressedOpen: {} })

const Panes = Rune.component({
  name: "Panes",
  model: Schema.Struct({ open: Schema.Boolean, log: Schema.Array(Schema.String) }),
  message: PaneMessage
}).make({
  init: () => ({ open: false, log: [] }),
  update: {
    Background: ($) => $.evolve({ log: log("background") }),
    Dismissed: ($) => $.evolve({ open: false, log: log("dismissed") }),
    PressedOpen: ($) => $.evolve({ open: true })
  },
  view: (h, model) =>
    h.col.children(
      h.view.style({ id: "pane", w: 100, h: 40 }).on("backgroundpress", PaneMessage.Background()),
      h.row.style({ id: "open" }).on("press", PaneMessage.PressedOpen()).children(h.text("Open")),
      model.open &&
        h.col.style({ id: "sheet", role: "dialog", label: "Sheet", modal: true, modalClickOutside: false, layer: true })
          .on("dismiss", PaneMessage.Dismissed())
          .children(h.text("Inside")),
      h.text.style({ id: "log" }).children(model.log.join(" "))
    )
})

layer(TestHost.layer(), { buildPerTest: true })("the rest of Rune's surface in RunePlay", (it) => {
  it.effect("a pane hears a click as backgroundpress", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Panes, {})
      yield* play.click(RuneLocator.id("pane"))
      yield* play.expect(RuneLocator.id("log")).toHaveText("background")
    }))

  it.effect("a modal that keeps outside presses refuses a click behind it", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Panes, {})
      yield* play.click("Open")
      yield* play.expect(RuneLocator.role("dialog", { name: "Sheet" })).toExist()
      const behind = yield* Effect.exit(play.click(RuneLocator.id("pane")))
      assert.isTrue(behind._tag === "Failure")
      yield* play.expect(RuneLocator.role("dialog", { name: "Sheet" })).toExist()
      yield* play.expect(RuneLocator.id("log")).toHaveText("")
    }))
})

const Watch = UiSchema.TaggedEnum({
  Crossed: { ratio: Schema.Number },
  Wheeled: { dy: Schema.Number },
  Released: { key: Schema.String },
  Dropped: { text: Schema.String },
  Pressed: { activation: Schema.String },
  PressedRelease: {},
  PressedCenter: {},
  PressedAnchor: {},
  Answered: { value: Schema.String }
})

const feed = Rune.ref("feed")
const card = Rune.ref("card")

const Watches = Rune.component({ name: "Watches", model: Schema.Array(Schema.String), message: Watch }).make({
  init: () => [],
  update: {
    Crossed: ($, m) => [...$.model, `crossed:${m.ratio}`],
    Wheeled: ($, m) => [...$.model, `wheel:${m.dy}`],
    Released: ($, m) => [...$.model, `up:${m.key}`],
    Dropped: ($, m) => [...$.model, `drop:${m.text}`],
    Pressed: ($, m) => [...$.model, `press:${m.activation}`],
    PressedRelease: ($) =>
      $.run(RuneCommand.act(feed, { _tag: "releaseStickBottom" }, (r) => Watch.Answered({ value: `release:${r.found}` }))),
    PressedCenter: ($) =>
      $.run(
        RuneCommand.act(
          card,
          { _tag: "scrollCenterUnlessVisible", within: "feed", smooth: true },
          (r) => Watch.Answered({ value: `center:${r.found}` })
        )
      ),
    PressedAnchor: ($) =>
      $.run(
        RuneContent.readAnchor(
          feed,
          (a) => Watch.Answered({ value: Option.match(a, { onNone: () => "none", onSome: (x) => `${x.key}@${x.offset}` }) })
        )
      ),
    Answered: ($, m) => [...$.model, m.value]
  },
  view: (h, log) =>
    h.col.children(
      h.scroll.style({ id: "feed", h: 100, stickBottom: true, scrollResizeProportion: true, farFromBottom: { gap: 120 } }).ref(feed)
        .children(
          h.view.style({
            id: "card",
            h: 40,
            intersection: { root: "feed", margin: [0, 0, 40, 0], thresholds: [0, 0.5, 1] },
            slant: 8,
            hoverGroupFill: "accent",
            childExitMotion: "ease-out:0.2:proportional",
            a11yScrollY: [0, 0, 400],
            tabAlways: true,
            dropText: true
          }).ref(card)
            .on("intersection", (p) => Watch.Crossed({ ratio: p.ratio }))
            .on("wheel", (p) => Watch.Wheeled({ dy: p.dy }))
            .on("keyup", (p) => Watch.Released({ key: p.key }))
            .on("drop", (p) => Watch.Dropped({ text: p.text ?? "" }))
            .on("press", (p) => Watch.Pressed({ activation: p.activation ?? "none" }))
        ),
      h.text.style({ id: "clip", truncate: { tail: 8, ellipsis: "..." }, textColumns: { count: 2, gap: 12 }, doubleUnderline: true }).children(
        "Signed in as ",
        h.span.style({ id: "secret", conceal: true, a11yText: "hidden", baselineOffset: -2 }).children("hunter2")
      ),
      h.input.style({ id: "field", maxLength: { max: 4, unit: "utf16", userOnly: true }, fieldMenu: false }),
      h.image.style({ id: "gif", src: "spin.gif", playing: false, rate: 2, loop: false }),
      h.shape.style({ id: "bars", paths: [{ rect: [0, 0, 4, 4], fill: "accent", crisp: true }] }),
      h.row.style({ id: "release" }).on("press", Watch.PressedRelease()),
      h.row.style({ id: "center" }).on("press", Watch.PressedCenter()),
      h.row.style({ id: "anchor" }).on("press", Watch.PressedAnchor()),
      h.text.style({ id: "log" }).children(log.join(" "))
    )
})

describe("element observers, finer input and their acts", () => {
  it.effect("sends the new props", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Watches, {})
      expect(t.prop("card", "intersection")).toEqual({ root: "feed", margin: [0, 0, 40, 0], thresholds: [0, 0.5, 1] })
      expect(t.prop("card", "childExitMotion")).toBe("ease-out:0.2:proportional")
      expect(t.prop("card", "a11yScrollY")).toEqual([0, 0, 400])
      expect(t.prop("card", "dropText")).toBe(true)
      expect(t.prop("feed", "farFromBottom")).toEqual({ gap: 120 })
      expect(t.prop("clip", "truncate")).toEqual({ tail: 8, ellipsis: "..." })
      expect(t.prop("secret", "conceal")).toBe(true)
      expect(t.prop("field", "maxLength")).toEqual({ max: 4, unit: "utf16", userOnly: true })
      expect(t.prop("gif", "playing")).toBe(false)
      expect(t.prop("bars", "paths")).toEqual([{ rect: [0, 0, 4, 4], fill: "accent", crisp: true }])
      expect(Object.keys(events)).toEqual(expect.arrayContaining(["intersection", "wheel", "keyup"]))
      expect(Object.keys(events).length).toBeLessThanOrEqual(53)
      expect(props.dropText).toBeGreaterThan(props.intersection)
    }).pipe(Effect.scoped))

  it.effect("routes intersection, wheel, keyup, dropped text and press activation", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Watches, {})
      const card = t.find("card")!
      const rect = { x: 0, y: 0, width: 10, height: 10 }
      yield* t.emitTo(card, "intersection", { intersecting: true, ratio: 0.5, rect, target: rect, root: rect })
      yield* t.emitTo(card, "wheel", { dx: 0, dy: -12, x: 4, y: 4, phase: "moved" })
      yield* t.emitTo(card, "keyup", { key: "Escape", shift: false, ctrl: false, alt: false, meta: false, mod: false })
      yield* t.emitTo(card, "drop", { paths: [], text: "hello" })
      yield* t.emitTo(card, "press", { activation: "activating" })
      expect(t.text("log")).toBe("crossed:0.5 wheel:-12 up:Escape drop:hello press:activating")
    }).pipe(Effect.scoped))

  it.effect("asks for the new acts and reads a list's anchor", () =>
    Effect.gen(function*() {
      const t = yield* RuneTest.mount(Watches, {})
      t.answerContent((op) => op === "readAnchor" ? { key: "row-4", offset: -12 } : undefined)
      for (const id of ["release", "center", "anchor"]) yield* t.press(id)
      expect(t.text("log")).toBe("release:true center:true row-4@-12")
      expect(t.ops.filter((op) => op[0] === "act")).toEqual([
        ["act", t.find("feed"), "releaseStickBottom", { _tag: "releaseStickBottom" }],
        ["act", t.find("card"), "scrollCenterUnlessVisible", { _tag: "scrollCenterUnlessVisible", within: "feed", smooth: true }]
      ])
      expect(t.ops.filter(([op]) => op === "content").map(([, name, node]) => [name, node])).toEqual([["readAnchor", t.find("feed")]])
      t.answerContent(() => undefined)
      yield* t.press("anchor")
      expect(t.text("log")).toBe("release:true center:true row-4@-12 none")
    }).pipe(Effect.scoped))
})
