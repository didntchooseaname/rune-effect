import type {
  Color,
  Highlight,
  ImageStyle,
  LoadPayload,
  PressPayload,
  SetValuePayload,
  Style,
  TextStyle,
  ValuePayload
} from "../Rune.ts"

/** Content elements that hold nothing. */
export const contentVoidTags = [
  "markdown",
  "code",
  "codeEditor",
  "diff",
  "mermaid",
  "math",
  "note",
  "barChart",
  "lineChart",
  "table",
  "tree",
  "imageZoom",
  "richText",
  "video",
  "audio",
  "badge",
  "keybind",
  "spinner",
  "loader",
  "progressCircle",
  "rollingText",
  "colorPicker",
  "imagePreview",
  "thumbnail",
  "skeleton",
  "descriptionList",
  "lottie",
  "ansiLog",
  "numberPad",
  "wheelPicker"
] as const

/**
 * Content elements that lay out their children: zoomed, in a card, split in two, previewed, or
 * under a callout's title.
 */
export const contentLayoutTags = ["zoomPan", "card", "splitPane", "previewFrame", "callout"] as const

export type ContentVoidTag = typeof contentVoidTags[number]
export type ContentLayoutTag = typeof contentLayoutTags[number]

export interface MarkdownStyle extends Style {
  readonly source?: string | undefined
  /** The source is still arriving: unfinished fences, emphasis and tables draw as they will end. */
  readonly streaming?: boolean | undefined
  /** Seconds each new word of a streamed source fades in over. */
  readonly reveal?: number | undefined
  /** One selection across every block; on by default. */
  readonly selectable?: boolean | undefined
  /**
   * Marks every match of a search in the rendered text, skipping markup: ignoring case, exactly
   * (`sensitive`), or as a person expects (`folded`: width and accents too). The `current`th
   * match (from 0) draws as the current one. Match `n` scrolls into view as `<id>-match-<n>`.
   */
  readonly highlightText?:
    | string
    | {
      readonly text: string
      readonly current?: number | undefined
      readonly case?: "insensitive" | "sensitive" | "folded" | undefined
      readonly color?: Color | undefined
      readonly fg?: Color | undefined
      readonly radius?: number | undefined
    }
    | undefined
  /** Ranges of the source (UTF-16 code units, as `findMarkdown` answers) marked after `highlightText`'s. */
  readonly highlights?: ReadonlyArray<Highlight & { readonly current?: boolean | undefined }> | undefined
  /** How the source parses; `findMarkdown` takes the same options to find what it draws. */
  readonly dialect?: MarkdownDialect | undefined
  /**
   * The link destinations that draw as links, by prefix (such as `["https:", "mailto:"]`); the
   * others draw their label as plain text. Every destination is a link without it.
   */
  readonly linkTargets?: ReadonlyArray<string> | undefined
  /** Links found in the text outside code, links and math; a press sends `link` with the target. */
  readonly textLinks?: ReadonlyArray<TextLinkPattern> | undefined
  /**
   * While `streaming`, whether it moves as it grows (cards, diagrams and table columns glide,
   * new blocks fade in); `false` keeps the streaming layout without the motion. On by default.
   */
  readonly streamingMotion?: boolean | undefined
  /** What `reveal` fades in one at a time: words (the default) or characters as written. */
  readonly revealUnit?: "word" | "grapheme" | undefined
  /** Inline code that names only a keyboard shortcut (`⌘⇧K`, `Ctrl+Shift+P`) draws as keycaps; on by default. */
  readonly shortcutKeycaps?: boolean | undefined
  /** Links drawn as chips, by destination prefix (the first that matches), any scheme. */
  readonly linkPills?: ReadonlyArray<LinkPill> | undefined
}

/** How a link whose destination starts with `prefix` draws as a chip; it stays a link. */
export interface LinkPill {
  readonly prefix: string
  readonly fill?: Color | undefined
  readonly color?: Color | undefined
  readonly ring?: Color | undefined
  /** In points, 1 by default. */
  readonly ringWidth?: number | undefined
  readonly radius?: number | undefined
  /** A picture at the chip's start: a URL or a file path, such as a service's logo. */
  readonly image?: string | undefined
}

export interface MarkdownDialect {
  /** Bare `https://`, `http://` and `www.` URLs are links (on by default). */
  readonly autolink?: boolean | undefined
  /** A single line break in a paragraph breaks the line. */
  readonly hardBreaks?: boolean | undefined
  /** Raw HTML draws as text instead of being dropped. */
  readonly htmlAsText?: boolean | undefined
  /** Inline `$...$` math may be followed by letters, as in `$n$th`. */
  readonly mathAllowSuffix?: boolean | undefined
}

export type TextLinkPattern =
  /** Every occurrence of `text` links to `target`, drawn as `label` when given. */
  | { readonly text: string; readonly target: string; readonly label?: string | undefined }
  /**
   * `prefix` at the start of a word links the word after it to `target` followed by that word:
   * `{ prefix: "#", target: "issue:" }` links `#42` to `issue:42`.
   */
  | { readonly prefix: string; readonly target: string }

export interface ImagePreviewStyle extends Style {
  /** A URL, a file path or the encoded bytes. */
  readonly src?: string | Uint8Array | undefined
}

export interface PreviewFrameStyle extends Style {
  /** Shows the zoom controls with this level (such as `"100%"`); they send `zoom`. */
  readonly zoomLevel?: string | undefined
}

export interface ThumbnailStyle extends Style {
  /** The video: a file path or URL. */
  readonly src?: string | undefined
  /** Seconds into it. */
  readonly time?: number | undefined
  /** The longest side it decodes at, in pixels (320 by default). */
  readonly maxSize?: number | undefined
  /** `keyframe` decodes the nearest keyframe, faster for filmstrips. */
  readonly precision?: "exact" | "keyframe" | undefined
  /** `contain` letterboxes (the default), `cover` crops, `fill` stretches. */
  readonly fit?: "contain" | "cover" | "fill" | undefined
}

export interface SourceStyle extends Style {
  readonly source?: string | undefined
}

export interface CodeStyle extends Style {
  readonly source?: string | undefined
  /** A name or alias of one of the 80 highlighted languages, such as `rust`, `ts` or `py`. */
  readonly language?: string | undefined
  readonly lineNumbers?: boolean | undefined
  /** Wraps long lines instead of scrolling sideways. */
  readonly softWrap?: boolean | undefined
  /** Lines that fold under their first, with an arrow by its number; a press sends `toggle`. */
  readonly folds?: ReadonlyArray<CodeFold> | undefined
}

/** Lines `start` to `end`, counted as the numbers are: `start` stays, the rest hide when `collapsed`. */
export interface CodeFold {
  readonly start: number
  readonly end: number
  readonly collapsed?: boolean | undefined
}

/** A press on a fold's arrow: its first line, and whether it asks to open (else to fold). */
export interface FoldTogglePayload {
  readonly line: number
  readonly open: boolean
}

/** A range of a text in UTF-16 code units, marked in the kit's find colours unless it says. */
export interface MarkRange extends Highlight {
  /** Drawn as the current match. */
  readonly current?: boolean | undefined
}

/** Every match of a search: ignoring ASCII case, exactly, or as a person expects. */
export type MarkText =
  | string
  | {
    readonly text: string
    /** The match drawn as the current one, from 0. */
    readonly current?: number | undefined
    readonly case?: "insensitive" | "sensitive" | "folded" | undefined
    readonly color?: Color | undefined
    readonly fg?: Color | undefined
    readonly radius?: number | undefined
  }

export interface CodeViewStyle extends Omit<CodeStyle, "softWrap"> {
  /** Wraps long lines; `anywhere` also breaks long words. */
  readonly softWrap?: boolean | "anywhere" | undefined
  /** The number of the first line (1 by default). */
  readonly firstLine?: number | undefined
  /** Marks the line with this number across the gutter and the code. */
  readonly activeLine?: number | undefined
  readonly highlightText?: MarkText | undefined
  /** Ranges of the source, marked after `highlightText`'s. */
  readonly highlights?: ReadonlyArray<MarkRange> | undefined
}

export interface CodeEditorStyle extends CodeStyle {
  readonly value?: string | undefined
  /** `[anchor, focus]` in string indices; set it to move the caret or select. */
  readonly selection?: readonly [number, number] | undefined
  readonly placeholder?: string | undefined
  readonly tabSize?: number | undefined
  readonly spellcheck?: boolean | undefined
  /** On macOS, Home and End go to the line's ends rather than the text's. */
  readonly lineHomeEnd?: boolean | undefined
  /** Scrolls the views around it to show the caret when it takes focus. */
  readonly revealCaretOnFocus?: boolean | undefined
}

export interface DiffStyle extends Style {
  readonly before?: string | undefined
  readonly after?: string | undefined
  /** A unified diff (`git diff`, `diff -u`), instead of `before` and `after`. */
  readonly patch?: string | undefined
  /** The file's path: its extension picks the highlighting. */
  readonly path?: string | undefined
  /** Highlights every file as this language, whatever its path. */
  readonly language?: string | undefined
  /** Old and new side by side, instead of one column. */
  readonly split?: boolean | undefined
  /** Wraps long lines instead of scrolling sideways. */
  readonly softWrap?: boolean | undefined
  /** Every match on the changed files' lines, in their order. */
  readonly highlightText?: MarkText | undefined
  /** Ranges of lines: `start` and `end` index the line's text, `file` (0 by default) the files. */
  readonly highlights?:
    | ReadonlyArray<MarkRange & { readonly file?: number | undefined; readonly side: "old" | "new"; readonly line: number }>
    | undefined
  /** The diff's colours over the kit's. */
  readonly diffColors?: DiffColors | undefined
  /** Whole lines to mark, such as those with comments; `file` is 0 by default. */
  readonly markedLines?:
    | ReadonlyArray<{ readonly file?: number | undefined; readonly side: "old" | "new"; readonly line: number }>
    | undefined
  /**
   * A keyboard line cursor: the diff takes focus, arrows, Home, End and the page keys move a
   * line at a time, Shift extends the selection, Space selects a line and Enter sends `submit`
   * for the lines (as the "+" a `submit` handler shows by the hovered line does).
   */
  readonly lineCursor?: boolean | undefined
}

/** The rows a diff draws, as it scrolls: file headers, lines and folds, `length` in all. */
export interface DiffRowsPayload {
  readonly start: number
  readonly end: number
  readonly length: number
}

/** A file of a diff edited in place (`RuneContent.editDiff`). */
export interface DiffEditPayload {
  readonly file: number
  /** `started` by a press in a file not edited yet, `changed` as it is typed, `left` for another file, `stopped` by Escape. */
  readonly phase: "started" | "changed" | "left" | "stopped"
  /** The file's whole new side, with its own line endings. */
  readonly text: string | null
}

export interface DiffColors {
  /** The viewport, unchanged lines and their gutters. */
  readonly bg?: Color | undefined
  readonly text?: Color | undefined
  readonly muted?: Color | undefined
  readonly faint?: Color | undefined
  readonly border?: Color | undefined
  /** File headers. */
  readonly header?: Color | undefined
  readonly hover?: Color | undefined
  /** Added lines' wash, gutter and changed words: all three, or none. */
  readonly added?: { readonly line: Color; readonly gutter: Color; readonly word: Color } | undefined
  readonly addedBar?: Color | undefined
  readonly addedNumber?: Color | undefined
  readonly addedCount?: Color | undefined
  readonly removed?: { readonly line: Color; readonly gutter: Color; readonly word: Color } | undefined
  readonly removedBar?: Color | undefined
  readonly removedNumber?: Color | undefined
  readonly removedCount?: Color | undefined
  /** Folded unchanged ranges, as a summary row and as a line of buttons. */
  readonly gap?: Color | undefined
  readonly separator?: Color | undefined
  /** The empty half across from a one-sided line, side by side. */
  readonly empty?: Color | undefined
  readonly selected?: { readonly line: Color; readonly gutter: Color } | undefined
  /** Selected code text. */
  readonly selection?: Color | undefined
  /** The comment button. */
  readonly accent?: { readonly bg: Color; readonly icon: Color } | undefined
}

export interface ChartStyle extends Style {
  /** `[low, high]` of the value axis; it takes in zero by default. */
  readonly domain?: readonly [number, number] | undefined
  /** Appended to the values the chart labels, such as `%` or ` ms`. */
  readonly unit?: string | undefined
  readonly decimals?: number | undefined
}

export interface BarChartStyle extends ChartStyle {
  readonly bars?: ReadonlyArray<{ readonly label: string; readonly value: number }> | undefined
}

export interface LineSeries {
  readonly name: string
  /** One per label; `null` leaves a gap. */
  readonly values: ReadonlyArray<number | null>
  readonly color?: Color | undefined
}

export interface LineChartStyle extends ChartStyle {
  readonly labels?: ReadonlyArray<string> | undefined
  readonly series?: ReadonlyArray<LineSeries> | undefined
  /**
   * The most labels under the plot (they fit its width, up to 12, by default); 0 hides them. Every
   * label still names its point on hover.
   */
  readonly maxLabels?: number | undefined
}

export interface TableColumn {
  readonly id: string
  readonly title?: string | undefined
  readonly width?: number | undefined
  readonly minWidth?: number | undefined
  readonly maxWidth?: number | undefined
  readonly flex?: number | undefined
  readonly align?: "start" | "center" | "end" | undefined
  /** Its header sorts: a press sends `sort`. */
  readonly sortable?: boolean | undefined
  readonly mono?: boolean | undefined
  readonly muted?: boolean | undefined
  /** Holds the disclosure chevrons of nested rows (the first column by default). */
  readonly tree?: boolean | undefined
}

export interface TableRow {
  /** Unique among the rows: selection follows it through a sort. */
  readonly key: string
  /** One per column, in the columns' order. */
  readonly cells: ReadonlyArray<string>
  /**
   * How deep the row nests, from 0. With `depth` or `open` on any row the table is a tree grid:
   * the app lists the rows it shows, in order, and a chevron or an arrow key sends `toggle`.
   */
  readonly depth?: number | undefined
  /** Whether a branch row is open; leave it out for a leaf. */
  readonly open?: boolean | undefined
  /** The row's height in points, known before it is drawn (the table's row height by default). */
  readonly height?: number | undefined
}

export type SortDirection = "ascending" | "descending"

export interface TableStyle extends Style {
  readonly columns?: ReadonlyArray<TableColumn> | undefined
  /** In the order to show them: the app sorts. */
  readonly rows?: ReadonlyArray<TableRow> | undefined
  readonly sort?: readonly [column: string, direction: SortDirection] | undefined
  readonly selectedKey?: string | undefined
  readonly striped?: boolean | undefined
}

export interface TreeItem {
  readonly key: string
  readonly label?: string | undefined
  /** A branch, even when empty. */
  readonly children?: ReadonlyArray<TreeItem> | undefined
  readonly badge?: string | undefined
  /** `file` draws an icon for the label's extension. */
  readonly icon?: "file" | undefined
}

export interface TreeStyle extends Style {
  readonly items?: ReadonlyArray<TreeItem> | undefined
  readonly expandedKeys?: ReadonlyArray<string> | undefined
  readonly selectedKey?: string | undefined
}

export interface ZoomPanStyle extends Style {
  /** The children's size in points, which zooming scales. */
  readonly contentSize?: readonly [number, number] | undefined
}

export interface RichTextStyle extends TextStyle {
  /**
   * HTML: `b`, `i`, `u`, `s`, `code`, `a`, `p`, `h1` to `h6`, `ul`, `ol`, `blockquote`, `pre`,
   * `hr`, and `<span data-pill="id">label</span>` for a pill.
   */
  readonly value?: string | undefined
  readonly placeholder?: string | undefined
  readonly spellcheck?: boolean | undefined
  /** The pills' chip colour and their label's. */
  readonly pillStyle?: { readonly fill?: Color | undefined; readonly color?: Color | undefined } | undefined
  /** On macOS, Home and End go to the line's ends rather than the text's. */
  readonly lineHomeEnd?: boolean | undefined
  /** Scrolls the views around it to show the caret when it takes focus. */
  readonly revealCaretOnFocus?: boolean | undefined
}

export interface MediaStyle extends Style {
  /** A file path, a URL, or the file's bytes in memory (played without a temporary file). */
  readonly src?: string | Uint8Array | undefined
  readonly playing?: boolean | undefined
  readonly loop?: boolean | undefined
  readonly muted?: boolean | undefined
  /** From 0 to 1. */
  readonly volume?: number | undefined
  readonly rate?: number | undefined
}

export interface VideoStyle extends MediaStyle {
  /** `contain` letterboxes (the default), `cover` crops, `fill` stretches to the element. */
  readonly fit?: "contain" | "cover" | "fill" | undefined
}

/** A key of a `numberPad`: a digit, or one of its other keys. */
export type PadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "decimal" | "sign" | "backspace" | "clear" | "action"

/**
 * An on-screen numeric keypad that keeps focus where it is. Each press sends `input` with its
 * key; the draft lives in the app's Model.
 */
export interface NumberPadStyle extends Style {
  /** `neutral` raised keys (the default), `subtle` flat tinted keys, `ghost` keys drawn only when pressed. */
  readonly variant?: "neutral" | "subtle" | "ghost" | undefined
  /** The keys beside the digits (backspace alone by default). `letters` puts ABC under 2 to 9. */
  readonly keys?: ReadonlyArray<"decimal" | "sign" | "clear" | "backspace" | "letters"> | undefined
  /** Adds an action key with this label; pressing it also sends `submit`. */
  readonly title?: string | undefined
  /** Also types each key into the focused field. */
  readonly routeToFocus?: boolean | undefined
}

export interface PadKeyPayload {
  readonly key: PadKey
}

export interface WheelOption {
  readonly value: string | number
  /** Drawn on the wheel; the value by default. */
  readonly label?: string | undefined
  readonly disabled?: boolean | undefined
}

/** A touch scroll wheel over its options, as on a phone: drag, fling, press a row, or use the arrow keys. */
export interface WheelPickerStyle extends Style {
  readonly items?: ReadonlyArray<WheelOption> | undefined
  /** The option centred while the wheel rests. */
  readonly value?: string | number | undefined
  /** Wraps around from the last option to the first. */
  readonly loop?: boolean | undefined
}

/** The option the wheel settled on. */
export interface WheelPickPayload {
  readonly value: string
  readonly index: number
}

/**
 * A terminal's output with its ANSI colours and styles (16, 256 and 24-bit colours, bold, dim,
 * italic, underlines, inverse; other escapes are dropped), selectable, drawing only the lines in
 * view and following new output while scrolled to the end.
 */
export interface AnsiLogStyle extends Style {
  /** The output so far. Appending to it parses only what was added, so a growing log stays cheap. */
  readonly source?: string | undefined
  readonly lineNumbers?: boolean | undefined
  /** The number of the first line (1 by default). */
  readonly firstLine?: number | undefined
  /** Wraps long lines instead of scrolling sideways. */
  readonly softWrap?: boolean | undefined
  /** Marks every match, ignoring case unless `case` is `sensitive`. */
  readonly highlightText?: string | { readonly text: string; readonly case?: "insensitive" | "sensitive" | undefined } | undefined
}

/**
 * A Lottie animation (Bodymovin `.json`) or a dotLottie archive (`.lottie`), drawn as vector
 * shapes that repaint each frame without rebuilding the view. Its accessible name is the
 * composition's unless `label` says; `a11yHidden` for a decorative one.
 */
export interface LottieStyle extends Style {
  /** A file path, an `https:` URL (on the web; natively, fetch it and pass the bytes), or the bytes. */
  readonly src?: string | Uint8Array | undefined
  /** `false` pauses it where it is; on by default. */
  readonly playing?: boolean | undefined
  /** `false` plays it once and sends `ended`; on by default. */
  readonly loop?: boolean | undefined
  /** Speed: 1 by default. */
  readonly rate?: number | undefined
  /** The most frames a second it samples (the display's rate by default). */
  readonly fps?: number | undefined
  /** Plays only the composition's marker of this name (`load` lists them). */
  readonly marker?: string | undefined
  /** Seeks to this fraction of its length (0 to 1) whenever the value changes: a scrubber. */
  readonly progress?: number | undefined
  /** Seeks to these seconds whenever the value changes. */
  readonly time?: number | undefined
  /** `contain` fits it (the default), `cover` crops, `fill` stretches. */
  readonly fit?: "contain" | "cover" | "fill" | undefined
}

export interface BadgeStyle extends Style {
  readonly text?: string | undefined
  readonly variant?: "neutral" | "accent" | "subtle" | "warning" | "danger" | "success" | undefined
  /** The label in the monospace face, for codes, versions and counts. */
  readonly mono?: boolean | undefined
  /** An icon before the label, in its colour: SVG markup, or the inner elements of a 24 point square. */
  readonly icon?: string | undefined
}

export interface SpinnerStyle extends Style {
  readonly color?: Color | undefined
  /** Keeps it turning under reduced motion, because it shows that work is going on. */
  readonly essential?: boolean | undefined
}

export interface LoaderStyle extends SpinnerStyle {
  /** `false` holds the arc still. */
  readonly playing?: boolean | undefined
  /** Frames a second it draws at (the display's rate by default). */
  readonly fps?: number | undefined
  /** Seconds a turn takes (0.9 by default). */
  readonly period?: number | undefined
}

/** A loading placeholder that pulses with every other one. `w` and `h` size it, `radius` rounds it. */
export interface SkeletonStyle extends Omit<SpinnerStyle, "essential"> {
  /** A stack of this many text lines, the last one shorter. */
  readonly lines?: number | undefined
}

export interface CalloutStyle extends Style {
  readonly title?: string | undefined
  readonly description?: string | undefined
  readonly variant?: "info" | "warning" | "danger" | "success" | "neutral" | undefined
  /** Its icon instead of the variant's: SVG markup, or `false` for none. */
  readonly icon?: string | false | undefined
}

export interface DescriptionItem {
  readonly label: string
  readonly value: string
  /** The value in the monospace face. */
  readonly mono?: boolean | undefined
}

export interface DescriptionListStyle extends Style {
  readonly items?: ReadonlyArray<DescriptionItem> | undefined
}

export interface KeybindStyle extends Style {
  readonly keys?: ReadonlyArray<string> | undefined
  readonly variant?: "neutral" | "ghost" | undefined
}

export interface ProgressCircleStyle extends Style {
  /** From 0 to 1. */
  readonly progress?: number | undefined
}

export interface RollingTextStyle extends TextStyle {
  /** Digits roll to their new value when it changes. */
  readonly text?: string | undefined
}

export interface CardStyle extends Style {
  readonly title?: string | undefined
  readonly description?: string | undefined
}

export interface ColorPickerStyle extends Style {
  /** `#rrggbb`. */
  readonly value?: string | undefined
  readonly swatches?: ReadonlyArray<string> | undefined
}

export interface SplitPaneStyle extends Style {
  /** The first child's share, from 0 to 1. */
  readonly ratio?: number | undefined
  /** The least each child takes, in points. */
  readonly minSizes?: readonly [first: number, second: number] | undefined
  /** `changes` holds the minimums only on drags and keys, drawing `ratio` as it is. */
  readonly minApplies?: "layout" | "changes" | undefined
  /**
   * Below this span the second child floats over the first, as a drawer at the end; a press
   * beside it or Escape sends `dismiss`.
   */
  readonly overlayBelow?: number | undefined
  /** The backdrop behind the floating child. */
  readonly overlayScrim?: Color | undefined
}

export interface ContentStyleMap {
  readonly markdown: MarkdownStyle
  readonly code: CodeViewStyle
  readonly codeEditor: CodeEditorStyle
  readonly diff: DiffStyle
  readonly mermaid: SourceStyle
  readonly math: SourceStyle
  readonly note: SourceStyle
  readonly barChart: BarChartStyle
  readonly lineChart: LineChartStyle
  readonly table: TableStyle
  readonly tree: TreeStyle
  readonly imageZoom: ImageStyle
  readonly zoomPan: ZoomPanStyle
  readonly richText: RichTextStyle
  readonly video: VideoStyle
  readonly audio: MediaStyle
  readonly badge: BadgeStyle
  readonly keybind: KeybindStyle
  readonly spinner: SpinnerStyle
  readonly loader: LoaderStyle
  readonly progressCircle: ProgressCircleStyle
  readonly rollingText: RollingTextStyle
  readonly card: CardStyle
  readonly colorPicker: ColorPickerStyle
  readonly splitPane: SplitPaneStyle
  readonly imagePreview: ImagePreviewStyle
  readonly previewFrame: PreviewFrameStyle
  readonly thumbnail: ThumbnailStyle
  readonly skeleton: SkeletonStyle
  readonly callout: CalloutStyle
  readonly descriptionList: DescriptionListStyle
  readonly lottie: LottieStyle
  readonly ansiLog: AnsiLogStyle
  readonly numberPad: NumberPadStyle
  readonly wheelPicker: WheelPickerStyle
}

/** A link was pressed. It opens unless the handler prevents its default. */
export interface LinkPayload {
  readonly href: string
}

/** A Markdown task box was ticked: its block, the offset of its `[` in the source, and the new state. */
export interface TaskPayload {
  readonly block: string
  readonly offset: number
  readonly checked: boolean
}

/** A selection in string indices: the fixed end and the moving end. */
export interface SelectionPayload {
  readonly anchor: number
  readonly focus: number
}

export interface CodeInputPayload extends SelectionPayload {
  readonly value: string
}

export type RichMark = "bold" | "italic" | "underline" | "strike" | "code" | "link"

export type RichBlock =
  | "paragraph"
  | "bullet"
  | "numbered"
  | "quote"
  | "codeBlock"
  | "rule"
  | "heading1"
  | "heading2"
  | "heading3"
  | "heading4"
  | "heading5"
  | "heading6"

export interface RichInputPayload {
  /** HTML. */
  readonly value: string
  readonly text: string
}

/** The selection and the formatting at it, for a toolbar. */
export interface RichSelectionPayload extends SelectionPayload {
  readonly marks: ReadonlyArray<RichMark>
  readonly block: RichBlock
  readonly link?: string | undefined
}

export interface LineRef {
  readonly side: "old" | "new"
  /** 1-based. */
  readonly line: number
}

/** Lines picked on a diff's line numbers; empty when the selection is cleared. */
export interface LineRangePayload {
  readonly file?: number | undefined
  readonly start?: LineRef | undefined
  readonly end?: LineRef | undefined
}

/** A file of a diff was opened or folded from its header. */
export interface FileTogglePayload {
  readonly file: number
  readonly open: boolean
}

/** A split pane's floating child was dismissed: a press beside it or Escape. */
export interface OverlayDismissPayload {
  readonly reason: "overlay"
}

/** A callout's close button was pressed. */
export interface CloseDismissPayload {
  readonly reason: "close"
}

export interface SortPayload {
  readonly column: string
  readonly direction: SortDirection
}

export interface KeyedPayload {
  readonly key: string
}

export interface TreeTogglePayload {
  readonly key: string
  readonly open: boolean
}

export interface ErrorPayload {
  readonly message: string
}

export interface MediaLoadPayload {
  readonly status: "loaded"
  readonly width: number
  readonly height: number
  /** Seconds. */
  readonly duration: number
}

export interface TimePayload {
  readonly time: number
  readonly duration: number
}

export interface EndedPayload {}

/** A preview closed itself: its close button, Escape or a press on its backdrop. */
export interface PreviewDismissPayload {
  readonly reason: "close"
}

/** A preview frame's zoom controls (or Command with -, 0 and +). */
export interface ZoomPayload {
  readonly action: "in" | "out" | "fit"
}

/** A video frame decoded. */
export interface ThumbnailLoadPayload {
  readonly status: "loaded"
  readonly width: number
  readonly height: number
  /** Seconds: where the frame shown is. */
  readonly time: number
}

/** A Lottie animation parsed. */
export interface LottieLoadPayload {
  readonly status: "loaded"
  /** The composition's canvas, in its own units. */
  readonly width: number
  readonly height: number
  /** Seconds. */
  readonly duration: number
  readonly frames: number
  readonly frameRate: number
  /** Its markers' names, for `marker`. */
  readonly markers: ReadonlyArray<string>
  readonly name?: string | undefined
}

/** A press on a rich text pill. */
export interface PillPressPayload extends PressPayload {
  readonly pill: string
}

interface MediaEvents {
  readonly load: MediaLoadPayload
  readonly timeupdate: TimePayload
  readonly ended: EndedPayload
  readonly error: ErrorPayload
}

interface MarkdownEvents {
  readonly link: LinkPayload
  readonly toggle: TaskPayload
}

/** The events each content element adds to the common ones. */
export interface ContentEvents {
  readonly markdown: MarkdownEvents
  readonly code: { readonly toggle: FoldTogglePayload }
  readonly codeEditor: {
    readonly toggle: FoldTogglePayload
    readonly input: CodeInputPayload
    readonly select: SelectionPayload
    /** Ctrl or Command with Return. */
    readonly submit: ValuePayload
  }
  readonly diff: {
    readonly select: LineRangePayload
    readonly toggle: FileTogglePayload
    /** The "+" by a line, or Enter on the line cursor: the lines to comment on. */
    readonly submit: LineRangePayload
    readonly rows: DiffRowsPayload
    readonly input: DiffEditPayload
  }
  readonly mermaid: { readonly error: ErrorPayload }
  readonly math: MarkdownEvents
  readonly note: {}
  readonly barChart: {}
  readonly lineChart: {}
  readonly table: {
    readonly sort: SortPayload
    readonly select: KeyedPayload
    /** A row was opened: double-click or Return. */
    readonly submit: ValuePayload
    /** A nested branch row asked to open or close: its chevron, or an arrow key. */
    readonly toggle: TreeTogglePayload
  }
  readonly tree: {
    readonly toggle: TreeTogglePayload
    readonly select: KeyedPayload
    /** A leaf was opened: double-click, Return or Space. */
    readonly submit: ValuePayload
  }
  readonly imageZoom: { readonly load: LoadPayload }
  readonly zoomPan: {}
  readonly richText: { readonly input: RichInputPayload; readonly select: RichSelectionPayload; readonly press: PillPressPayload }
  readonly video: MediaEvents
  readonly audio: MediaEvents
  readonly badge: {}
  readonly keybind: {}
  readonly spinner: {}
  readonly loader: {}
  readonly progressCircle: {}
  readonly rollingText: {}
  readonly card: {}
  readonly colorPicker: { readonly input: ValuePayload }
  readonly splitPane: { readonly setvalue: SetValuePayload; readonly dismiss: OverlayDismissPayload }
  readonly imagePreview: { readonly load: LoadPayload; readonly dismiss: PreviewDismissPayload }
  readonly previewFrame: { readonly dismiss: PreviewDismissPayload; readonly zoom: ZoomPayload }
  readonly thumbnail: { readonly load: ThumbnailLoadPayload; readonly error: ErrorPayload }
  readonly skeleton: {}
  readonly callout: { readonly dismiss: CloseDismissPayload }
  readonly descriptionList: {}
  readonly lottie: { readonly load: LottieLoadPayload; readonly error: ErrorPayload; readonly ended: EndedPayload }
  readonly ansiLog: {}
  readonly numberPad: { readonly input: PadKeyPayload; readonly submit: {} }
  readonly wheelPicker: { readonly input: WheelPickPayload }
}
