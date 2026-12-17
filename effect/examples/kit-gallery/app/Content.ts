import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune, RuneContent } from "@effect/ui-rune"
import { DataTable } from "@effect/ui-rune-kit/DataTable"
import { MediaPlayer } from "@effect/ui-rune-kit/MediaPlayer"
import { RichTextEditor } from "@effect/ui-rune-kit/RichTextEditor"
import { TreeView } from "@effect/ui-rune-kit/TreeView"
import { button, card } from "./ui.ts"

const article = [
  "## Release notes",
  "",
  "Rune draws **Markdown** natively: *emphasis*, `code`, [links](https://effect.website) and tasks.",
  "",
  "- [x] Streaming text",
  "- [ ] Math: $$e^{i\\pi} + 1 = 0$$",
  "",
  "| Crate | Lines |",
  "| --- | ---: |",
  "| rune-kit | 40000 |",
  "| rune-mermaid | 12000 |",
  "",
  "```rust",
  "fn main() {",
  "    println!(\"hello\");",
  "}",
  "```"
].join("\n")

const before = "fn total(xs: &[u32]) -> u32 {\n    let mut sum = 0;\n    for x in xs {\n        sum += x;\n    }\n    sum\n}\n"
const after = "fn total(xs: &[u32]) -> u32 {\n    xs.iter().sum()\n}\n"

const flowchart = "flowchart LR\n  Msg[Message] --> Update --> Model\n  Model --> View --> Msg"

const columns = [
  { id: "crate", title: "Crate", sortable: true },
  { id: "files", title: "Files", sortable: true, numeric: true, align: "end" as const, width: 80 }
]
const crates = [
  { key: "kit", cells: ["rune-kit", "412"] },
  { key: "edit", cells: ["rune-edit", "48"] },
  { key: "media", cells: ["rune-media-av", "95"] },
  { key: "mermaid", cells: ["rune-mermaid", "130"] }
]

const files = [
  { key: "app", label: "app", children: [{ key: "app/Content.ts", label: "Content.ts", icon: "file" as const }, { key: "app/main.ts", label: "main.ts", icon: "file" as const }] },
  { key: "src", label: "src", children: [{ key: "src/main.rs", label: "main.rs", icon: "file" as const }] },
  { key: "Cargo.toml", label: "Cargo.toml", icon: "file" as const, badge: "M" }
]

const ContentMessage = UiSchema.TaggedEnum({
  OpenedLink: { href: Schema.String },
  EditedCode: { value: Schema.String, focus: Schema.Number },
  ToggledSplit: {},
  ChangedNotes: { value: Schema.String },
  PickedColor: { value: Schema.String },
  MovedSplit: { value: Schema.Number },
  TypedQuery: { value: Schema.String },
  Found: { query: Schema.String, count: Schema.Number },
  PressedSuggest: {},
  Suggested: { words: Schema.Array(Schema.String) },
  OpenedRow: { key: Schema.String }
})

const ContentModel = Schema.Struct({
  link: Schema.String,
  code: Schema.String,
  caret: Schema.Number,
  split: Schema.Boolean,
  notes: Schema.String,
  color: Schema.String,
  ratio: Schema.Number,
  query: Schema.String,
  found: Schema.Number,
  suggestions: Schema.String,
  opened: Schema.String
})

const field = { px: 8, py: 6, radius: 6, border: "card-border", fill: "bg" } as const

export const Content = Rune.component({ name: "Content", model: ContentModel, message: ContentMessage }).make({
  init: () => ({
    link: "",
    code: "const total = (xs: number[]) =>\n  xs.reduce((a, b) => a + b, 0)",
    caret: 0,
    split: false,
    notes: "<p>Select a word, then press <b>B</b>.</p>",
    color: "#3b82f6",
    ratio: 0.4,
    query: "",
    found: 0,
    suggestions: "",
    opened: ""
  }),
  update: {
    OpenedLink: ($, { href }) => $.evolve({ link: () => href }),
    EditedCode: ($, m) => $.evolve({ code: () => m.value, caret: () => m.focus }),
    ToggledSplit: ($) => $.evolve({ split: (s) => !s }),
    ChangedNotes: ($, { value }) => $.evolve({ notes: () => value }),
    PickedColor: ($, { value }) => $.evolve({ color: () => value }),
    MovedSplit: ($, { value }) => $.evolve({ ratio: () => value }),
    TypedQuery: ($, { value }) =>
      $.evolve({ query: () => value }).run(RuneContent.findText(article, value, (ranges) => ContentMessage.Found({ query: value, count: ranges.length }))),
    Found: ($, m) => m.query === $.model.query ? $.evolve({ found: () => m.count }) : $.model,
    PressedSuggest: ($) => $.run(RuneContent.spellSuggestions("recieve", (words) => ContentMessage.Suggested({ words: [...words] }))),
    Suggested: ($, { words }) => $.evolve({ suggestions: () => words.length === 0 ? "No suggestions" : words.join(", ") }),
    OpenedRow: ($, { key }) => $.evolve({ opened: () => key })
  },
  view: (h, model) =>
    h.col.style({ gap: 14 }).children(
      card(h, "MARKDOWN").children(
        // A link opens in the browser unless the handler prevents it.
        h.markdown.style({ id: "article", source: article }).on("link", ({ href }) => ContentMessage.OpenedLink({ href }), { preventDefault: true }),
        h.text.style({ id: "article-link", size: 11, color: "text-secondary" }).children(model.link === "" ? "Links open here" : `Opened ${model.link}`)
      ),
      card(h, "SEARCH").children(
        h.input.style({ id: "search", ...field, placeholder: "Find in the notes (try cafe or rune)" })
          .value(model.query)
          .on("input", ({ value }) => ContentMessage.TypedQuery({ value })),
        h.text.style({ id: "search-count", size: 11, color: "text-secondary" }).children(`${model.found} matches`)
      ),
      card(h, "CODE").children(
        h.code.style({ id: "snippet", source: before, language: "rust", lineNumbers: true }),
        h.codeEditor.style({ id: "editor", language: "ts", h: 90, label: "Editor" })
          .value(model.code)
          .on("input", (m) => ContentMessage.EditedCode({ value: m.value, focus: m.focus })),
        h.text.style({ id: "editor-status", size: 11, color: "text-secondary" }).children(`${model.code.length} characters, caret at ${model.caret}`),
        h.row.style({ gap: 8, align: "center" }).children(
          button(h, "diff-split").on("press", ContentMessage.ToggledSplit()).children(h.text(model.split ? "Unified" : "Side by side"))
        ),
        h.diff.style({ id: "diff", h: 180, path: "total.rs", before, after, split: model.split })
      ),
      card(h, "DIAGRAM").children(h.mermaid.style({ id: "flow", source: flowchart })),
      card(h, "CHARTS").children(
        h.barChart.style({ id: "bars", label: "Files by crate", bars: crates.map((c) => ({ label: c.cells[0]!, value: Number(c.cells[1]) })) }),
        h.lineChart.style({
          id: "lines",
          label: "Frame time",
          unit: " ms",
          labels: ["Mon", "Tue", "Wed", "Thu", "Fri"],
          series: [{ name: "Median", values: [4.1, 3.8, 3.9, 3.2, 3.0] }, { name: "p99", values: [9, 8.5, 11, 7.2, 6.8] }]
        })
      ),
      card(h, "TABLE AND TREE").children(
        DataTable(h, {
          props: { columns, rows: crates, id: "crates" },
          onEmit: { Opened: ({ key }) => ContentMessage.OpenedRow({ key }), Sorted: () => undefined, Selected: () => undefined },
          view: (table) => table.table(h.table.style({ h: 150, label: "Crates", striped: true }))
        }),
        h.text.style({ id: "crates-opened", size: 11, color: "text-secondary" }).children(model.opened === "" ? "Double-click a row" : `Opened ${model.opened}`),
        TreeView(h, {
          props: { items: files, defaultExpandedKeys: ["app"], id: "files" },
          view: (tree) => tree.tree(h.tree.style({ h: 130, label: "Files" }))
        })
      ),
      card(h, "RICH TEXT").children(
        RichTextEditor(h, {
          props: { value: model.notes, id: "notes", placeholder: "Notes" },
          onEmit: { Changed: ({ value }) => ContentMessage.ChangedNotes({ value }) },
          view: (editor) =>
            h.col.style({ gap: 6 }).children(
              editor.toolbar(h.row.style({ gap: 4 })).children(
                ...(["bold", "italic", "underline", "heading2", "bullet"] as const).map((action) =>
                  editor.button({
                    element: h.row.style({ px: 8, py: 4, radius: 6, hover: "hover", ...(editor.isOn(action) ? { fill: "press" } : {}) }),
                    value: { action }
                  }).children(h.text.style({ size: 12 }).children(action))
                )
              ),
              editor.editor(h.richText.style({ ...field, minH: 70 }))
            )
        }),
        h.text.style({ id: "notes-html", size: 11, color: "text-secondary", mono: true }).children(model.notes)
      ),
      card(h, "MEDIA").children(
        MediaPlayer(h, {
          props: { src: "media/clip.mp4", id: "clip" },
          view: (player) =>
            h.col.style({ gap: 6 }).children(
              player.media(h.video.style({ w: 240, h: 135, radius: 8, clip: 8, fill: "black" })),
              h.row.style({ gap: 8, align: "center" }).children(
                player.playButton(h.row.style({ px: 10, py: 4, radius: 6, fill: "card", border: "card-border" })).children(h.text(player.playing ? "Pause" : "Play")),
                h.text.style({ id: "clip-status", size: 11, color: "text-secondary" }).children(
                  player.status === "error" ? `Can't play: ${player.error}` : `${player.status} ${player.timeText}`
                )
              )
            )
        })
      ),
      card(h, "SPELLING").children(
        h.input.style({ id: "spelled", ...field, spellcheck: true, placeholder: "Misspelled words get a red underline" }),
        h.row.style({ gap: 8, align: "center" }).children(
          button(h, "suggest").on("press", ContentMessage.PressedSuggest()).children(h.text("Suggest for \"recieve\"")),
          h.text.style({ id: "suggestions", size: 11, color: "text-secondary" }).children(model.suggestions)
        )
      ),
      card(h, "WIDGETS").children(
        h.row.style({ gap: 10, align: "center", wrap: true }).children(
          h.badge.style({ id: "badge-new", text: "New", variant: "accent" }),
          h.badge.style({ text: "Beta" }),
          h.keybind.style({ id: "save-keys", keys: ["Ctrl", "S"] }),
          h.spinner.style({ id: "spinner" }),
          h.loader,
          h.progressCircle.style({ id: "ring", progress: model.ratio, label: "Split" }),
          h.rollingText.style({ id: "chars", text: String(model.code.length), weight: "semibold" })
        ),
        h.splitPane.style({ id: "split", h: 70, ratio: model.ratio, label: "Panes" })
          .on("setvalue", ({ value }) => ContentMessage.MovedSplit({ value }))
          .children(
            h.col.style({ center: true, fill: "hover", h: "full" }).children(h.text(`${Math.round(model.ratio * 100)}%`)),
            h.col.style({ center: true, h: "full" }).children(h.text("Drag the divider"))
          ),
        h.card.style({ id: "summary", title: "Card", description: "A card holds any children." }).children(
          h.text.style({ id: "summary-body" }).children("Children sit under the title.")
        ),
        h.colorPicker.style({ id: "color", label: "Accent", swatches: ["#3b82f6", "#22c55e", "#ef4444"] })
          .value(model.color)
          .on("input", ({ value }) => ContentMessage.PickedColor({ value })),
        h.text.style({ id: "color-value", size: 11, color: "text-secondary" }).children(model.color),
        h.zoomPan.style({ id: "board", h: 120, contentSize: [480, 240], radius: 8, clip: 8, border: "card-border" }).children(
          h.col.style({ w: 480, h: 240, center: true, fill: "hover" }).children(h.text("Pinch or Ctrl and scroll to zoom"))
        )
      )
    )
})
