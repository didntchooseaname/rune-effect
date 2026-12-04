import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Renderer from "effect/ui/Renderer"
import type { RichSelectionPayload } from "./internal/content.ts"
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

export const FindMarkdown: Command.Factory<
  { readonly source: string; readonly query: string; readonly case: MatchCase | undefined },
  ReadonlyArray<ReadonlyArray<Range>>
> = Command.make(
  "RuneContent.findMarkdown",
  {
    args: {
      source: Schema.String,
      query: Schema.String,
      case: Schema.UndefinedOr(Schema.Literals(["insensitive", "sensitive", "folded"]))
    }
  },
  ({ case: matchCase, query, source }) =>
    Effect.map(call<ReadonlyArray<ReadonlyArray<Range>>>("findMarkdown", undefined, { source, query, case: matchCase }), (o) => done(o, []))
)

/**
 * Where `query` shows in Markdown `source` as it reads, skipping its markup: each match's ranges
 * of the source in string indices, in order (a `markdown` element's `highlightText` marks the
 * same ones).
 */
export const findMarkdown = <Msg>(
  source: string,
  query: string,
  f: (matches: ReadonlyArray<ReadonlyArray<Range>>) => Msg,
  options?: { readonly case?: MatchCase | undefined }
) => Command.map(FindMarkdown.make({ source, query, case: options?.case }), f)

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
