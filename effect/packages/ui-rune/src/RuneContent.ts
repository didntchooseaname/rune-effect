import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Renderer from "effect/ui/Renderer"
import type { MarkdownDialect, RichSelectionPayload } from "./internal/content.ts"
import * as Rune from "./Rune.ts"

/** What a content call answered, or why it failed (no such element, or the host refused). */
export type Outcome<A> =
  | { readonly _tag: "Done"; readonly value: A }
  | { readonly _tag: "Failed"; readonly message: string }

const failed = <A>(message: string): Outcome<A> => ({ _tag: "Failed", message })

const messageOf = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)

const call = <A>(
  op: string,
  ref: Renderer.Ref<any> | undefined,
  args: object
): Effect.Effect<Outcome<A>, never, Renderer.Refs | Rune.Host> =>
  Effect.flatMap(
    ref === undefined ? Effect.succeed(Option.some<unknown>(undefined)) : Renderer.Refs.use((refs) => refs.lookup(ref)),
    (node) =>
      Option.isNone(node)
        ? Effect.succeed(failed<A>("the element isn't drawn"))
        : Rune.Host.use((host) =>
          Effect.promise(() =>
            host.content(op, node.value as Rune.RuneNode | undefined, args).then(
              (value): Outcome<A> => ({ _tag: "Done", value: value as A }),
              (cause): Outcome<A> => failed(messageOf(cause))
            )
          )
        )
  )

const done = <A>(outcome: Outcome<A>, orElse: A): A => outcome._tag === "Done" ? outcome.value : orElse

export interface Found {
  readonly found: boolean
}

const found = (outcome: Outcome<unknown>): Found => ({ found: outcome._tag === "Done" })

export const Seek: Command.Factory<{ readonly ref: Renderer.Ref<any>; readonly seconds: number }, Found> = Command.make(
  "RuneContent.seek",
  { args: { ref: Renderer.Ref, seconds: Schema.Number } },
  ({ ref, seconds }) => Effect.map(call("seek", ref, { seconds }), found)
)

/** Moves the `video` or `audio` element `ref` names to `seconds`; it sends `timeupdate`. */
export const seek = <Msg>(ref: Renderer.Ref<any>, seconds: number, f: (result: Found) => Msg) =>
  Command.map(Seek.make({ ref, seconds }), f)

export const PictureInPicture: Command.Factory<{ readonly ref: Renderer.Ref<any>; readonly on: boolean }, Outcome<boolean>> =
  Command.make(
    "RuneContent.pictureInPicture",
    { args: { ref: Renderer.Ref, on: Schema.Boolean } },
    ({ on, ref }) => call<boolean>("pictureInPicture", ref, { on })
  )

/**
 * Floats the `video` element `ref` names in the system's own window over other apps (`on`), or
 * brings it back. `Done(false)` where it can't: only macOS and browsers have one.
 */
export const pictureInPicture = <Msg>(ref: Renderer.Ref<any>, on: boolean, f: (result: Outcome<boolean>) => Msg) =>
  Command.map(PictureInPicture.make({ ref, on }), f)

/** What a media file holds, read from its container without playing it. */
export interface MediaInfo {
  readonly duration?: number | undefined
  /** Seconds per video frame. */
  readonly frameDuration?: number | undefined
  /** The upright picture size in pixels; none for sound alone. */
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly sound: boolean
  /** Display P3 or wider colours. */
  readonly wideGamut: boolean
}

export const ProbeMedia: Command.Factory<{ readonly src: string }, Outcome<MediaInfo>> = Command.make(
  "RuneContent.probeMedia",
  { args: { src: Schema.String } },
  ({ src }) => call<MediaInfo>("probeMedia", undefined, { src })
)

/** The length, size and tracks of the file or URL `src` (macOS, Windows; fails elsewhere). */
export const probeMedia = <Msg>(src: string, f: (info: Outcome<MediaInfo>) => Msg) => Command.map(ProbeMedia.make({ src }), f)

/** A picture's size, read from its header without decoding its pixels. */
export interface ImageInfo {
  /** As stored. */
  readonly width: number
  readonly height: number
  /** As drawn, once its orientation is applied (as stored when `orientationKnown` is false). */
  readonly uprightWidth: number
  readonly uprightHeight: number
  /** The header says how it is turned; otherwise only decoding it can tell (WebP, AVIF, ICO). */
  readonly orientationKnown: boolean
}

/** A picture to probe: its bytes, or a file path. */
export type ImageSource = { readonly bytes: Uint8Array } | { readonly path: string }

export const ProbeImage: Command.Factory<{ readonly source: ImageSource }, Outcome<ImageInfo>> = Command.make(
  "RuneContent.probeImage",
  { args: { source: Schema.Union([Schema.Struct({ bytes: Schema.Uint8Array }), Schema.Struct({ path: Schema.String })]) } },
  ({ source }) => call<ImageInfo>("probeImage", undefined, source)
)

/**
 * The size of a PNG, JPEG, WebP, GIF, BMP, ICO, AVIF or JPEG XL picture from its header, to lay
 * out its place before it loads. Fails for anything else (SVG included), or a header past the
 * image limits.
 */
export const probeImage = <Msg>(source: ImageSource, f: (info: Outcome<ImageInfo>) => Msg) =>
  Command.map(ProbeImage.make({ source }), f)

const DiffEditAction = Schema.Union([
  Schema.TaggedStruct("start", { file: Schema.Number, line: Schema.Number }),
  Schema.TaggedStruct("stop", {}),
  Schema.TaggedStruct("cancel", {})
])

export type DiffEditAction = typeof DiffEditAction.Type

export const EditDiff: Command.Factory<
  { readonly ref: Renderer.Ref<any>; readonly action: DiffEditAction },
  Outcome<string | null>
> = Command.make(
  "RuneContent.editDiff",
  { args: { ref: Renderer.Ref, action: DiffEditAction } },
  ({ action, ref }) =>
    call<string | null>(
      "editDiff",
      ref,
      action._tag === "start" ? { action: "start", file: action.file, line: action.line } : { action: action._tag }
    )
)

/**
 * Edits a file of the `diff` element `ref` in place: `start` makes the file's new side (index
 * `file`, from `before` and `after` or a patch with both whole texts) editable with the caret on
 * its 1-based `line`, `stop` keeps what was typed, `cancel` reverts it. The diff follows each
 * keystroke and sends `input`. Answers the text being edited, before `stop` ends it.
 */
export const editDiff = <Msg>(ref: Renderer.Ref<any>, action: DiffEditAction, f: (text: Outcome<string | null>) => Msg) =>
  Command.map(EditDiff.make({ ref, action }), f)

export type FormatAction =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "code"
  | "link"
  | "color"
  | "paragraph"
  | "bullet"
  | "numbered"
  | "quote"
  | "codeBlock"
  | "rule"
  | "indent"
  | "outdent"
  | "undo"
  | "redo"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"

export const Format: Command.Factory<
  { readonly ref: Renderer.Ref<any>; readonly action: string; readonly value: string | undefined },
  Option.Option<RichSelectionPayload>
> = Command.make(
  "RuneContent.format",
  { args: { ref: Renderer.Ref, action: Schema.String, value: Schema.UndefinedOr(Schema.String) } },
  ({ action, ref, value }) =>
    Effect.map(call<RichSelectionPayload>("format", ref, { action, value }), (o) => o._tag === "Done" ? Option.some(o.value) : Option.none())
)

/**
 * Formats the selection of the `richText` element `ref` names: toggles a mark or a block, sets a
 * link (`value` is its URL, none removes it) or a colour, undoes or redoes. The element sends
 * `input` when its value changed, then `select` with the formatting now at the selection.
 */
export const format = <Msg>(
  ref: Renderer.Ref<any>,
  action: FormatAction,
  f: (selection: Option.Option<RichSelectionPayload>) => Msg,
  value?: string | undefined
) => Command.map(Format.make({ ref, action, value }), f)

export const Zoom: Command.Factory<{ readonly ref: Renderer.Ref<any>; readonly action: string }, Found> = Command.make(
  "RuneContent.zoom",
  { args: { ref: Renderer.Ref, action: Schema.String } },
  ({ action, ref }) => Effect.map(call("zoom", ref, { action }), found)
)

/** Zooms the `imageZoom` or `zoomPan` element `ref` names in, out, or back to fit. */
export const zoom = <Msg>(ref: Renderer.Ref<any>, action: "in" | "out" | "fit", f: (result: Found) => Msg) =>
  Command.map(Zoom.make({ ref, action }), f)

export type Range = readonly [start: number, end: number]

export const FindText: Command.Factory<
  { readonly text: string; readonly query: string; readonly language: string | undefined },
  ReadonlyArray<Range>
> = Command.make(
  "RuneContent.findText",
  { args: { text: Schema.String, query: Schema.String, language: Schema.UndefinedOr(Schema.String) } },
  ({ language, query, text }) => Effect.map(call<ReadonlyArray<Range>>("find", undefined, { text, query, language }), (o) => done(o, []))
)

/**
 * Where `query` occurs in `text`, as string index ranges, ignoring case, width and the accents
 * the query leaves out (`cafe` finds `café`). `language` folds as that language does (Turkish
 * dotted and dotless i).
 */
export const findText = <Msg>(
  text: string,
  query: string,
  f: (ranges: ReadonlyArray<Range>) => Msg,
  options?: { readonly language?: string | undefined }
) => Command.map(FindText.make({ text, query, language: options?.language }), f)

export const SpellSuggestions: Command.Factory<{ readonly word: string }, ReadonlyArray<string>> = Command.make(
  "RuneContent.spellSuggestions",
  { args: { word: Schema.String } },
  ({ word }) => Effect.map(call<ReadonlyArray<string>>("suggest", undefined, { word }), (o) => done(o, []))
)

/** The system checker's suggestions for `word`, best first: none for a word it knows. */
export const spellSuggestions = <Msg>(word: string, f: (suggestions: ReadonlyArray<string>) => Msg) =>
  Command.map(SpellSuggestions.make({ word }), f)

export const LearnSpelling: Command.Factory<{ readonly word: string }, Found> = Command.make(
  "RuneContent.learnSpelling",
  { args: { word: Schema.String } },
  ({ word }) => Effect.map(call("learn", undefined, { word }), found)
)

/** Adds `word` to the checker's dictionary. */
export const learnSpelling = <Msg>(word: string, f: (result: Found) => Msg) => Command.map(LearnSpelling.make({ word }), f)

export interface SpellLanguages {
  /** Languages with a dictionary. */
  readonly available: ReadonlyArray<string>
  /** Languages the checker uses now. */
  readonly active: ReadonlyArray<string>
}

export const GetSpellLanguages: Command.Factory<{}, SpellLanguages> = Command.make(
  "RuneContent.spellLanguages",
  { args: {} },
  () => Effect.map(call<SpellLanguages>("spellLanguages", undefined, {}), (o) => done(o, { available: [], active: [] }))
)

export const spellLanguages = <Msg>(f: (languages: SpellLanguages) => Msg) => Command.map(GetSpellLanguages.make({}), f)

export const SetSpellLanguages: Command.Factory<{ readonly languages: ReadonlyArray<string> }, Found> = Command.make(
  "RuneContent.setSpellLanguages",
  { args: { languages: Schema.Array(Schema.String) } },
  ({ languages }) => Effect.map(call("spellSetLanguages", undefined, { languages }), found)
)

/**
 * Checks spelling in these languages (tags such as `en-US`) from now on; none, or none the
 * system has, follows the system's languages.
 */
export const setSpellLanguages = <Msg>(languages: ReadonlyArray<string>, f: (result: Found) => Msg) =>
  Command.map(SetSpellLanguages.make({ languages }), f)

export const SetWebDictionaries: Command.Factory<{ readonly languages: ReadonlyArray<string> }, Found> = Command.make(
  "RuneContent.setWebDictionaries",
  { args: { languages: Schema.Array(Schema.String) } },
  ({ languages }) => Effect.map(call("spellWebDictionaries", undefined, { languages }), found)
)

/**
 * On the web, the Hunspell dictionaries the page serves beside it (`spell/<tag>.aff` and
 * `spell/<tag>.dic`), fetched the first time a field checks text in them. Natively it fails: the
 * system's dictionaries are used.
 */
export const setWebDictionaries = <Msg>(languages: ReadonlyArray<string>, f: (result: Found) => Msg) =>
  Command.map(SetWebDictionaries.make({ languages }), f)

const Position = Schema.Union([Schema.Number, Schema.Tuple([Schema.Number, Schema.Number])])

const CaretsAction = Schema.Union([
  Schema.TaggedStruct("above", {}),
  Schema.TaggedStruct("below", {}),
  Schema.TaggedStruct("clear", {}),
  Schema.TaggedStruct("add", { at: Position }),
  Schema.TaggedStruct("set", { carets: Schema.Array(Position) })
])

/**
 * What `carets` does: a caret on the line above the topmost one or below the last, every caret
 * but the primary dropped, one more at a string index (or a selection `[anchor, focus]`), or all
 * of them set, the primary first.
 */
export type CaretsAction = typeof CaretsAction.Type

const caretsArgs = (action: CaretsAction): object =>
  action._tag === "add"
    ? { action: "add", at: action.at }
    : action._tag === "set"
    ? { action: "set", carets: action.carets }
    : { action: action._tag }

export const Carets: Command.Factory<
  { readonly ref: Renderer.Ref<any>; readonly action: CaretsAction },
  Option.Option<ReadonlyArray<Range>>
> = Command.make(
  "RuneContent.carets",
  { args: { ref: Renderer.Ref, action: CaretsAction } },
  ({ action, ref }) =>
    Effect.map(call<ReadonlyArray<Range>>("carets", ref, caretsArgs(action)), (o) => o._tag === "Done" ? Option.some(o.value) : Option.none())
)

/**
 * Edits with several carets in the `input`, `textarea`, `codeEditor` or `richText` element `ref`
 * names: typing goes in at each. Answers every caret as `[anchor, focus]` in string indices.
 */
export const carets = <Msg>(
  ref: Renderer.Ref<any>,
  action: CaretsAction,
  f: (carets: Option.Option<ReadonlyArray<Range>>) => Msg
) => Command.map(Carets.make({ ref, action }), f)

/** Where a virtual list stands: the key of the row that anchors it, and that row's top in points below the viewport's. */
export interface Anchor {
  readonly key: string
  readonly offset: number
}

export const ReadAnchor: Command.Factory<{ readonly ref: Renderer.Ref<any> }, Option.Option<Anchor>> = Command.make(
  "RuneContent.readAnchor",
  { args: { ref: Renderer.Ref } },
  ({ ref }) =>
    Effect.map(
      call<Anchor | undefined>("readAnchor", ref, {}),
      (o) => o._tag === "Done" && o.value !== undefined ? Option.some(o.value) : Option.none()
    )
)

/**
 * Reads where the `virtual` list `ref` names stands once Rune has laid it out, to put it back
 * there later (with `scrollToItem` and the offset); none when it shows no rows.
 */
export const readAnchor = <Msg>(ref: Renderer.Ref<any>, f: (anchor: Option.Option<Anchor>) => Msg) =>
  Command.map(ReadAnchor.make({ ref }), f)

export const InsertPill: Command.Factory<
  { readonly ref: Renderer.Ref<any>; readonly id: string; readonly label: string | undefined; readonly range: Range | undefined },
  Option.Option<RichSelectionPayload>
> = Command.make(
  "RuneContent.insertPill",
  {
    args: {
      ref: Renderer.Ref,
      id: Schema.String,
      label: Schema.UndefinedOr(Schema.String),
      range: Schema.UndefinedOr(Schema.Tuple([Schema.Number, Schema.Number]))
    }
  },
  ({ id, label, range, ref }) =>
    Effect.map(
      call<RichSelectionPayload>("format", ref, { action: "pill", value: id, label, range }),
      (o) => o._tag === "Done" ? Option.some(o.value) : Option.none()
    )
)

/**
 * Puts a pill (one atomic chip, `<span data-pill="id">label</span>` in the value) in the
 * `richText` element `ref` names, over its selection or over `range` of its text (an `@name`
 * typed so far, say), the caret after it. A press on a pill sends `press` with its id.
 */
export const insertPill = <Msg>(
  ref: Renderer.Ref<any>,
  pill: { readonly id: string; readonly label?: string | undefined; readonly range?: Range | undefined },
  f: (selection: Option.Option<RichSelectionPayload>) => Msg
) => Command.map(InsertPill.make({ ref, id: pill.id, label: pill.label, range: pill.range }), f)

export type MatchCase = "insensitive" | "sensitive" | "folded"

const DialectSchema = Schema.Struct({
  autolink: Schema.optional(Schema.Boolean),
  hardBreaks: Schema.optional(Schema.Boolean),
  htmlAsText: Schema.optional(Schema.Boolean),
  mathAllowSuffix: Schema.optional(Schema.Boolean)
})

export const FindMarkdown: Command.Factory<
  {
    readonly source: string
    readonly query: string
    readonly case: MatchCase | undefined
    readonly dialect: typeof DialectSchema.Type | undefined
  },
  ReadonlyArray<ReadonlyArray<Range>>
> = Command.make(
  "RuneContent.findMarkdown",
  {
    args: {
      source: Schema.String,
      query: Schema.String,
      case: Schema.UndefinedOr(Schema.Literals(["insensitive", "sensitive", "folded"])),
      dialect: Schema.UndefinedOr(DialectSchema)
    }
  },
  ({ case: matchCase, dialect, query, source }) =>
    Effect.map(
      call<ReadonlyArray<ReadonlyArray<Range>>>("findMarkdown", undefined, { source, query, case: matchCase, dialect }),
      (o) => done(o, [])
    )
)

/**
 * Where `query` shows in Markdown `source` as it reads, skipping its markup: each match's ranges
 * of the source in string indices, in order (a `markdown` element's `highlightText` marks the
 * same ones, given its `dialect`).
 */
export const findMarkdown = <Msg>(
  source: string,
  query: string,
  f: (matches: ReadonlyArray<ReadonlyArray<Range>>) => Msg,
  options?: { readonly case?: MatchCase | undefined; readonly dialect?: MarkdownDialect | undefined }
) => Command.map(FindMarkdown.make({ source, query, case: options?.case, dialect: options?.dialect }), f)

export const MermaidSvg: Command.Factory<
  { readonly source: string; readonly dark: boolean | undefined; readonly bare: boolean },
  Outcome<string>
> = Command.make(
  "RuneContent.mermaidSvg",
  { args: { source: Schema.String, dark: Schema.UndefinedOr(Schema.Boolean), bare: Schema.Boolean } },
  ({ bare, dark, source }) => call<string>("mermaidSvg", undefined, { source, dark, bare })
)

/**
 * A Mermaid diagram as a self-contained SVG document (no scripts, images or external fonts), in
 * the window's appearance unless `dark` says; `bare` leaves out its card. Fails for a source
 * nothing draws from, or without rune-effect's `mermaid` feature.
 */
export const mermaidSvg = <Msg>(
  source: string,
  f: (svg: Outcome<string>) => Msg,
  options?: { readonly dark?: boolean | undefined; readonly bare?: boolean | undefined }
) => Command.map(MermaidSvg.make({ source, dark: options?.dark, bare: options?.bare ?? false }), f)

export interface RecordingStatus {
  readonly state: "idle" | "starting" | "recording" | "paused" | "stopped" | "interrupted" | "failed"
  /** Seconds recorded. */
  readonly elapsed?: number | undefined
  /** The microphone's level now, from 0 to 1. */
  readonly level?: number | undefined
}

export interface Recorded {
  /** The file: its extension follows the format the recorder used. */
  readonly path: string
  readonly duration: number
}

export const StartRecording: Command.Factory<{ readonly path: string }, Outcome<RecordingStatus>> = Command.make(
  "RuneContent.startRecording",
  { args: { path: Schema.String } },
  ({ path }) => call<RecordingStatus>("recordStart", undefined, { path })
)

/**
 * Records the microphone to `path` (`.wav`, otherwise AAC). Fails where Rune can't record:
 * it records on macOS; elsewhere it answers why not.
 */
export const startRecording = <Msg>(path: string, f: (outcome: Outcome<RecordingStatus>) => Msg) =>
  Command.map(StartRecording.make({ path }), f)

export const StopRecording: Command.Factory<{}, Outcome<Recorded>> = Command.make(
  "RuneContent.stopRecording",
  { args: {} },
  () => call<Recorded>("recordStop", undefined, {})
)

/** Stops the recording and keeps its file. */
export const stopRecording = <Msg>(f: (outcome: Outcome<Recorded>) => Msg) => Command.map(StopRecording.make({}), f)

export const CancelRecording: Command.Factory<{}, Found> = Command.make(
  "RuneContent.cancelRecording",
  { args: {} },
  () => Effect.map(call("recordCancel", undefined, {}), found)
)

/** Stops the recording and deletes its file. */
export const cancelRecording = <Msg>(f: (result: Found) => Msg) => Command.map(CancelRecording.make({}), f)

export const GetRecordingStatus: Command.Factory<{}, RecordingStatus> = Command.make(
  "RuneContent.recordingStatus",
  { args: {} },
  () => Effect.map(call<RecordingStatus>("recordStatus", undefined, {}), (o) => done(o, { state: "idle" }))
)

/** The recording's state, length and level, for a meter that polls it. */
export const recordingStatus = <Msg>(f: (status: RecordingStatus) => Msg) => Command.map(GetRecordingStatus.make({}), f)

export interface AudioOutputOptions {
  /** `f32` (the default) or `i16`, interleaved, little-endian. */
  readonly format?: "f32" | "i16" | undefined
  /** 8000 to 192000 Hz (48000 by default). */
  readonly sampleRate?: number | undefined
  /** 1 to 8 (2 by default). */
  readonly channels?: number | undefined
  /** Milliseconds of samples it queues (2500 by default, at most 10000). */
  readonly bufferMs?: number | undefined
  readonly volume?: number | undefined
  readonly muted?: boolean | undefined
  /** The stream's name in the system's mixer. */
  readonly name?: string | undefined
  /** A clock-paced output that plays nothing: for tests, and machines without audio. */
  readonly silent?: boolean | undefined
}

export interface AudioInputOptions {
  /** 48000 Hz by default. */
  readonly sampleRate?: number | undefined
  /** 1 by default. */
  readonly channels?: number | undefined
  /** Milliseconds of samples it keeps before dropping the oldest (500 by default). */
  readonly bufferMs?: number | undefined
  /** An input device's id; the system's default without. */
  readonly device?: string | undefined
  /** An input that hears nothing: for tests, and machines without a microphone. */
  readonly silent?: boolean | undefined
}

/** An open stream: `handle` names it to the other audio Commands. */
export interface AudioStream {
  readonly handle: number
  readonly sampleRate: number
  readonly channels: number
  /** The output's backend, such as `pulseaudio` or `silent`. */
  readonly backend?: string | undefined
}

export interface AudioOutputStatus {
  readonly state: "paused" | "playing" | "draining" | "ended" | "lost" | "unknown"
  /** Why the device was lost. */
  readonly error?: string | undefined
  /** Seconds heard so far. */
  readonly heard: number
  /** Frames queued and not yet heard. */
  readonly queued: number
  /** Seconds between a push and when it is heard. */
  readonly latency: number
  /** Bytes the next push can take. */
  readonly free: number
  readonly volume: number
  readonly muted: boolean
  /** What happened since the last status: it ran dry, it ended, it moved to another device, the device was lost. */
  readonly events: ReadonlyArray<AudioEvent>
}

export type AudioEvent = "underrun" | "ended" | "deviceChanged" | "lost" | "unknown"

export interface AudioInputStatus {
  readonly state: "running" | "stopped" | "lost" | "unknown"
  readonly error?: string | undefined
  /** Samples waiting to be read. */
  readonly available: number
  /** Samples dropped because nothing read them in time. */
  readonly dropped: number
  /** The level now, from 0 to 1: its RMS and its peak. */
  readonly level: number
  readonly peak: number
}

export interface AudioSamples {
  /** Interleaved samples. */
  readonly samples: Float32Array
  readonly level: number
  readonly dropped: number
}

export const OpenAudio: Command.Factory<{ readonly options: unknown; readonly input: boolean }, Outcome<AudioStream>> = Command.make(
  "RuneContent.openAudio",
  { args: { options: Schema.Unknown, input: Schema.Boolean } },
  ({ input, options }) => call<AudioStream>(input ? "audioInputOpen" : "audioOpen", undefined, options as object)
)

/**
 * Opens a PCM output: push samples to it (`pushAudio`) and play it (`controlAudio`). Rune plays
 * it on Linux (PulseAudio or ALSA); elsewhere, and on the web, it fails unless `silent`.
 */
export const openAudioOutput = <Msg>(options: AudioOutputOptions, f: (stream: Outcome<AudioStream>) => Msg) =>
  Command.map(OpenAudio.make({ options, input: false }), f)

/**
 * Opens the microphone as PCM: read what it heard with `readAudio`. Rune captures on Linux, macOS
 * and Windows; on the web it fails unless `silent`.
 */
export const openAudioInput = <Msg>(options: AudioInputOptions, f: (stream: Outcome<AudioStream>) => Msg) =>
  Command.map(OpenAudio.make({ options, input: true }), f)

export const PushAudio: Command.Factory<
  { readonly handle: number; readonly bytes: Uint8Array },
  Outcome<{ readonly accepted: number; readonly free: number }>
> = Command.make(
  "RuneContent.pushAudio",
  { args: { handle: Schema.Number, bytes: Schema.Uint8Array } },
  ({ bytes, handle }) => call<{ readonly accepted: number; readonly free: number }>("audioPush", undefined, { handle, bytes })
)

/**
 * Queues PCM bytes (whole frames in the stream's format) on an output. A full queue takes none
 * (`accepted` is 0): push again once `free` has room.
 */
export const pushAudio = <Msg>(
  handle: number,
  bytes: Uint8Array,
  f: (outcome: Outcome<{ readonly accepted: number; readonly free: number }>) => Msg
) => Command.map(PushAudio.make({ handle, bytes }), f)

export const ControlAudio: Command.Factory<
  {
    readonly handle: number
    readonly action: string | undefined
    readonly volume: number | undefined
    readonly muted: boolean | undefined
  },
  Outcome<AudioOutputStatus>
> = Command.make(
  "RuneContent.controlAudio",
  {
    args: {
      handle: Schema.Number,
      action: Schema.UndefinedOr(Schema.String),
      volume: Schema.UndefinedOr(Schema.Number),
      muted: Schema.UndefinedOr(Schema.Boolean)
    }
  },
  ({ action, handle, muted, volume }) => call<AudioOutputStatus>("audioControl", undefined, { handle, action, volume, muted })
)

/**
 * Plays, pauses, drops what is queued (`flush`) or plays out what is queued and ends (`finish`),
 * and sets the volume or muting; answers the status after.
 */
export const controlAudio = <Msg>(
  handle: number,
  control: {
    readonly action?: "play" | "pause" | "flush" | "finish" | undefined
    readonly volume?: number | undefined
    readonly muted?: boolean | undefined
  },
  f: (status: Outcome<AudioOutputStatus>) => Msg
) => Command.map(ControlAudio.make({ handle, action: control.action, volume: control.volume, muted: control.muted }), f)

export type AnyAudioStatus = AudioOutputStatus | AudioInputStatus | AudioClipStatus | VoiceStatus

export const AudioStatus: Command.Factory<{ readonly handle: number }, Outcome<AnyAudioStatus>> = Command.make(
  "RuneContent.audioStatus",
  { args: { handle: Schema.Number } },
  ({ handle }) => call<AnyAudioStatus>("audioStatus", undefined, { handle })
)

/** Where an output, input or clip stands, for a meter or a feeder that polls it. */
export const audioStatus = <Msg>(handle: number, f: (status: Outcome<AnyAudioStatus>) => Msg) =>
  Command.map(AudioStatus.make({ handle }), f)

/**
 * A whole sound to play from memory: WAV, MP3, AAC, Ogg (Vorbis, Opus), FLAC or AIFF. `extension`
 * is a hint such as `mp3`.
 */
export type AudioClipSource =
  | { readonly bytes: Uint8Array; readonly extension?: string | undefined }
  | { readonly path: string }

export interface AudioClipControl {
  readonly action?: "play" | "pause" | "stop" | undefined
  /** Where to play from. */
  readonly seconds?: number | undefined
  /** Loops without a gap, over `loopStart` to `loopEnd` when both are given (seconds). */
  readonly loop?: boolean | undefined
  readonly loopStart?: number | undefined
  readonly loopEnd?: number | undefined
  readonly volume?: number | undefined
  readonly muted?: boolean | undefined
}

export interface AudioClipStatus {
  readonly state: AudioOutputStatus["state"]
  readonly error?: string | undefined
  /** Seconds into the clip. */
  readonly time: number
  readonly duration: number
  /** Loops heard since it started or was last moved. */
  readonly loops: number
  readonly volume: number
  readonly muted: boolean
  readonly events: ReadonlyArray<AudioEvent>
}

export const OpenAudioClip: Command.Factory<{ readonly options: unknown }, Outcome<AudioStream & { readonly duration: number }>> =
  Command.make(
    "RuneContent.openAudioClip",
    { args: { options: Schema.Unknown } },
    ({ options }) => call<AudioStream & { readonly duration: number }>("audioClipOpen", undefined, options as object)
  )

/**
 * Decodes a sound and opens an output for it (`silent` plays nothing, for tests): play, loop and
 * move it with `controlAudioClip`, close it with `closeAudio`.
 */
export const openAudioClip = <Msg>(
  source: AudioClipSource,
  options: AudioClipControl & { readonly silent?: boolean | undefined },
  f: (clip: Outcome<AudioStream & { readonly duration: number }>) => Msg
) => Command.map(OpenAudioClip.make({ options: { ...source, ...options } }), f)

export const ControlAudioClip: Command.Factory<{ readonly handle: number; readonly control: unknown }, Outcome<AudioClipStatus>> =
  Command.make(
    "RuneContent.controlAudioClip",
    { args: { handle: Schema.Number, control: Schema.Unknown } },
    ({ control, handle }) => call<AudioClipStatus>("audioControl", undefined, { ...(control as object), handle })
  )

/** Plays, pauses, stops, moves or loops a clip, and sets its volume; answers the status after. */
export const controlAudioClip = <Msg>(handle: number, control: AudioClipControl, f: (status: Outcome<AudioClipStatus>) => Msg) =>
  Command.map(ControlAudioClip.make({ handle, control }), f)

const toFloats = (bytes: Uint8Array): Float32Array => {
  const out = new Float32Array(Math.floor(bytes.byteLength / 4))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true)
  return out
}

interface AudioBytes {
  readonly samples: Uint8Array
  readonly level: number
  readonly dropped: number
}

export const ReadAudio: Command.Factory<{ readonly handle: number; readonly max: number | undefined }, Outcome<AudioSamples>> = Command.make(
  "RuneContent.readAudio",
  { args: { handle: Schema.Number, max: Schema.UndefinedOr(Schema.Number) } },
  ({ handle, max }) =>
    Effect.map(
      call<AudioBytes>("audioRead", undefined, { handle, max }),
      (o): Outcome<AudioSamples> =>
        o._tag === "Done"
          ? { _tag: "Done", value: { samples: toFloats(o.value.samples), level: o.value.level, dropped: o.value.dropped } }
          : o
    )
)

/** Takes up to `max` samples (a second of 48 kHz stereo at most) the input heard since the last read. */
export const readAudio = <Msg>(handle: number, f: (samples: Outcome<AudioSamples>) => Msg, max?: number | undefined) =>
  Command.map(ReadAudio.make({ handle, max }), f)

export const CloseAudio: Command.Factory<{ readonly handle: number }, Found> = Command.make(
  "RuneContent.closeAudio",
  { args: { handle: Schema.Number } },
  ({ handle }) => Effect.map(call("audioClose", undefined, { handle }), found)
)

/** Stops a stream and lets its device go. */
export const closeAudio = <Msg>(handle: number, f: (result: Found) => Msg) => Command.map(CloseAudio.make({ handle }), f)

export interface VoiceOptions {
  /** 48000 Hz by default. */
  readonly sampleRate?: number | undefined
  /** 1 by default. */
  readonly channels?: number | undefined
  /** On by default: the microphone doesn't hear what the speaker plays. */
  readonly echoCancellation?: boolean | undefined
  /** Starts with the microphone sending silence. */
  readonly muted?: boolean | undefined
  /** Milliseconds each way keeps (500 ms of microphone and 2 s of speaker by default). */
  readonly bufferMs?: number | undefined
  /** A session on stand-in devices that hear and play nothing: for tests, and other platforms. */
  readonly silent?: boolean | undefined
}

export type VoiceEvent =
  | "started"
  | "stopped"
  | "deviceChanged"
  | "interrupted"
  | "interruptionEnded"
  | "mediaServerReset"
  | "failed"
  | "unknown"

export interface VoiceStatus {
  readonly state: "stopped" | "starting" | "running" | "rebuilding" | "interrupted" | "failed" | "unknown"
  readonly error?: string | undefined
  readonly muted: boolean
  readonly echoCancellation: boolean
  /** Microphone samples waiting to be read, and dropped because nothing read them in time. */
  readonly available: number
  readonly dropped: number
  /** Speaker frames queued and not yet played, and frames played so far. */
  readonly queued: number
  readonly played: number
  /** Bytes the next push can take. */
  readonly free: number
  /** What happened since the last status. */
  readonly events: ReadonlyArray<VoiceEvent>
}

export const OpenVoice: Command.Factory<{ readonly options: unknown }, Outcome<AudioStream>> = Command.make(
  "RuneContent.openVoice",
  { args: { options: Schema.Unknown } },
  ({ options }) => call<AudioStream>("voiceOpen", undefined, options as object)
)

/**
 * Opens echo-cancelled two-way audio, for calls and voice assistants, and starts it: `pushAudio`
 * queues `f32` samples on its speaker, `readAudio` takes what the microphone heard without the
 * speaker's sound, `controlVoice` starts, stops or mutes it, `closeAudio` ends it. macOS and iOS;
 * elsewhere it fails unless `silent`.
 */
export const openVoice = <Msg>(options: VoiceOptions, f: (stream: Outcome<AudioStream>) => Msg) =>
  Command.map(OpenVoice.make({ options }), f)

export interface VoiceControl {
  /** `clear` drops what the speaker still had queued, when the person talks over it. */
  readonly action?: "start" | "stop" | "clear" | undefined
  readonly muted?: boolean | undefined
  readonly echoCancellation?: boolean | undefined
}

export const ControlVoice: Command.Factory<{ readonly handle: number; readonly control: unknown }, Outcome<VoiceStatus>> =
  Command.make(
    "RuneContent.controlVoice",
    { args: { handle: Schema.Number, control: Schema.Unknown } },
    ({ control, handle }) => call<VoiceStatus>("audioControl", undefined, { ...(control as object), handle })
  )

/** Starts, stops or mutes a voice session, or drops its queued speech; answers the status after. */
export const controlVoice = <Msg>(handle: number, control: VoiceControl, f: (status: Outcome<VoiceStatus>) => Msg) =>
  Command.map(ControlVoice.make({ handle, control }), f)
