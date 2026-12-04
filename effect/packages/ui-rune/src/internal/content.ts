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
  "thumbnail"
] as const

/** Content elements that lay out their children: zoomed, in a card, split in two, or previewed. */
export const contentLayoutTags = ["zoomPan", "card", "splitPane", "previewFrame"] as const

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
}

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
}

export interface TableRow {
  /** Unique among the rows: selection follows it through a sort. */
  readonly key: string
  /** One per column, in the columns' order. */
  readonly cells: ReadonlyArray<string>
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
  /** A file path or URL. */
  readonly src?: string | undefined
  readonly playing?: boolean | undefined
  readonly loop?: boolean | undefined
  readonly muted?: boolean | undefined
  /** From 0 to 1. */
  readonly volume?: number | undefined
  readonly rate?: number | undefined
}

export interface VideoStyle extends MediaStyle {
  /** `contain` letterboxes (the default), `cover` crops. */
  readonly fit?: "contain" | "cover" | undefined
}

export interface BadgeStyle extends Style {
  readonly text?: string | undefined
  readonly variant?: "neutral" | "accent" | "subtle" | undefined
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
}

export interface ContentStyleMap {
  readonly markdown: MarkdownStyle
  readonly code: CodeStyle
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
  readonly spinner: Style
  readonly loader: Style
  readonly progressCircle: ProgressCircleStyle
  readonly rollingText: RollingTextStyle
  readonly card: CardStyle
  readonly colorPicker: ColorPickerStyle
  readonly splitPane: SplitPaneStyle
  readonly imagePreview: ImagePreviewStyle
  readonly previewFrame: PreviewFrameStyle
  readonly thumbnail: ThumbnailStyle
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
  readonly code: {}
  readonly codeEditor: {
    readonly input: CodeInputPayload
    readonly select: SelectionPayload
    /** Ctrl or Command with Return. */
    readonly submit: ValuePayload
  }
  readonly diff: { readonly select: LineRangePayload }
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
  readonly splitPane: { readonly setvalue: SetValuePayload }
  readonly imagePreview: { readonly load: LoadPayload; readonly dismiss: PreviewDismissPayload }
  readonly previewFrame: { readonly dismiss: PreviewDismissPayload; readonly zoom: ZoomPayload }
  readonly thumbnail: { readonly load: ThumbnailLoadPayload; readonly error: ErrorPayload }
}
