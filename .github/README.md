<h1 align="center">rune-effect</h1>

<p align="center">
  <b>Effect and Effect UI apps, rendered natively by Rune.</b>
</p>

<p align="center">
  <a href="https://github.com/didntchooseaname/rune-effect/actions/workflows/effect-ci.yml"><img alt="CI" src="https://github.com/didntchooseaname/rune-effect/actions/workflows/effect-ci.yml/badge.svg?branch=main"></a>
  <a href="../effect/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <a href="https://effect.website"><img alt="Effect 4" src="https://img.shields.io/badge/Effect-4-black.svg"></a>
  <a href="https://github.com/anomalyco/rune"><img alt="Rune" src="https://img.shields.io/badge/Rune-dev-orange.svg"></a>
</p>

<p align="center">
  <img src="assets/counter.png" alt="An Effect UI counter drawn by Rune" width="520">
</p>

Write your app in TypeScript with [Effect](https://effect.website) and [Effect UI](https://ui.effect.website) (Elm architecture, `Schema` models, `Query`, `Router`, Layers). [Rune](https://github.com/anomalyco/rune) draws it as a native GPU app, with its own text, layout, springs and accessibility tree.

The real `effect` package runs unchanged inside an embedded engine. Only the renderer is new: a `Renderer.Host` for Rune, the same extension point Effect UI uses for the DOM, the terminal and React Native.

## Quick start

You need [Rust](https://rustup.rs) and [Bun](https://bun.sh). On Linux, also `libxkbcommon-dev` and `libwayland-dev`.

```sh
git clone --depth 1 https://github.com/didntchooseaname/rune-effect
cd rune-effect/effect
bun install
cargo run -p example-counter
```

The first build compiles Rune, which takes a few minutes.

## Your own app

```sh
bun run new my-app
cargo run -p my-app
```

Then edit `apps/my-app/app/App.ts`:

```ts
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"

const AppMessage = UiSchema.TaggedEnum({ PressedButton: {} })

export const App = Rune.component({ name: "App", model: Schema.Number, message: AppMessage }).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, clicks) =>
    h.col.style({ w: "full", h: "full", center: true, gap: 12, fill: "bg" }).children(
      h.text.style({ size: 24, weight: "semibold" }).children("My App"),
      h.row
        .style({ px: 16, py: 8, radius: 8, fill: "card", hover: "hover", role: "button" })
        .on("press", AppMessage.PressedButton())
        .children(h.text(`Clicked ${clicks} times`))
    )
})
```

`update` stays pure. Commands, Subscriptions, queries and services get all of Effect: fibers, `Schedule`, `Stream`, `Schema`, Layers, STM, RPC, HTTP clients.

## Elements

| Element | Purpose |
| --- | --- |
| `view`, `col`, `row` | Flex containers (`view` and `col` stack vertically) |
| `scroll` | Scrolling column (`scrollX`, `stickBottom`) |
| `text`, `span` | A paragraph and styled runs inside it |
| `input`, `textarea` | Single-line and growing multi-line fields (secure, spellchecked, IME), controlled by `.value(...)` and `.selection(...)` |
| `icon`, `shape` | Icons and SVG, and drawn shapes |
| `image` | A URL, path or bytes, with `fit` |
| `spacer` | Flexible gap |
| `window` | Draws its children in a window of their own while it is shown |
| `markdown`, `math`, `mermaid`, `note` | Markdown (streaming, links as events), LaTeX math, Mermaid's 17 diagram types, callouts |
| `code`, `codeEditor`, `diff` | Highlighted code in 80 languages with search highlights, a controlled code editor, a diff view with highlights and folding |
| `table`, `tree`, `barChart`, `lineChart` | Sortable tables, expandable trees, charts in theme colours |
| `richText` | A controlled rich-text editor whose value is HTML |
| `video`, `audio`, `imageZoom`, `zoomPan` | Playback from files, URLs or bytes with seek and time events, zoomable images and canvases |
| `lottie` | Lottie and dotLottie animations with playback, markers and progress |
| `badge`, `keybind`, `spinner`, `loader`, `progressCircle`, `rollingText`, `card`, `colorPicker`, `splitPane`, `skeleton`, `callout`, `descriptionList`, `ansiLog`, `numberPad`, `wheelPicker` | Rune's own widgets |

Style props, set with `.style({...})` and fully typed:

| Group | Props (examples) |
| --- | --- |
| Layout | `w` `h` (points, `"full"`, `"fit"`, `"40%"`), min and max sizes, `grow` `shrink` `aspect`, padding and margin, `gap` `align` `alignSelf` `justify` `center` `wrap`, grids (`gridCols`, `gridRows`, intrinsic and `minmax` tracks, `gridPlace`, `gridCell`, `gridAutoFlow`, `alignContent`, `justifyItems`, `justifySelf`), baseline alignment, `pin`, sticky edges on both axes (`stickyTop`, `stickyRight`, ...), `anchorMargin`, `scrollSnap` |
| Paint | `fill` `border` `borderWidth` `borderDash` `borderGradient` `radius` `gradient` `shadow` `shadowOutside` `clip` `clipFadeX` `mask` `outline` `opacity`, stroke caps, joins and dashes on shapes |
| Effects | `blur` `backdropBlur` (with colour filters) `material` (system materials), `colorFilter` (matrix, grayscale, sepia, saturate, hue, ...) `blendMode` `motionBlur`, WGSL `shader` with `shaderParams` |
| Transform | `scaleXY` `skew` `transformMatrix` `rotateY` `perspective` `scaleMode`, live `rotateY` |
| Text | `color` `size` `weight` `mono` `italic` `maxLines` `truncate` `selectable` `textAlign` `justify` `highlights` `textCase` `textStroke` `textShadow` `textGradient`, `textColumns` `lineHeightMode` `tabSize` `slant` `doubleUnderline` `doubleStrike` `textDecoration` (solid, double, dotted, dashed or wavy lines), rich `span`s with `underline`, `href`, `baselineOffset`, `conceal` and `replaceWith` |
| Interaction | `cursor` (every system cursor or a PNG), `hoverFill` `hoverBorder` `hoverGroup` `hoverGroupFill` `hoverScale` `hoverRadius` `hoverDelays`, `gesture`, `longPressDelay` `longPressDrag` `clickSlop`, `intersection`, `wheelPassesBelow`, `dropText`, `overlayTarget` and `portal` |
| Fields | `maxLength` `selectAllOnFocus` `returnInsertsNewline` `caretStyle` `lineLayouts` `fieldMenu` `noWrapRanges` `freezeWhileSelected`, `required` and `invalid` |
| Accessibility | `role` `label` `description` `help` `live` `actions` `checked` `disabled` `selected` `a11yText` `a11yModal` and the rest of Rune's properties |
| Focus and keys | `tabIndex` `tabAlways` `focusOnPress` `focusRing` `focusWithinRing` `focusReturn` `focusFollows` `keyCapture`, keymap scopes with `keyContext` and `keyActions` |
| Motion | `layout` `enter` `exit` (`"fade slide-up:12"`) `spring` `loop` `matched` `enterDelay` `exitDelay` `hoverTransition` `childExitMotion` `childExitOpacityMotion`, completion tokens (`:done=`), live `translate` `scale` `rotate` `opacity` |
| Identity | `id`, the key headless tests find an element by |

Colours are palette names that follow light and dark mode (`bg`, `card`, `card-border`, `text`, `text-secondary`, `separator`, `hover`, `press`, `accent`, ...) or `#rrggbb[aa]`.

Events: `press`, `doublepress`, `middlepress`, `hover`, `pointermove`, `focus`, `blur`, `focuswithin`, `keydown`, `keyup`, `wheel`, `longpress`, `pressing`, `touch`, `magnify`, `rotate`, `animcomplete`, `intersection`, `contextmenu`, `layout`, `drag`, `drop`, `drophover`, `dragout` and `action` on every element; `input`, `inputpress`, `submit`, `select` and `paste` on fields; `rows` on virtual lists (with the first row's offset); `scrollsnap` on snapping scrolls; `step` and `setvalue` on value controls; `scroll` on `scroll`; `load` on `image`; `dismiss` and `place` on overlays; `link`, `select`, `toggle`, `sort`, `timeupdate`, `ended` and `error` on content; `window` on `window`.

Host Commands (`RuneCommand`): `focus`, `blur`, `scrollIntoView`, `scrollTo`, `scrollToItem`, `act` (scroll to center or bottom, page, stop scrolling, release a stuck bottom, select text, focus with a ring, forward the wheel, scroll to an anchor, ...), `measure`, `writeClipboard`, `readClipboard` (a `ClipboardError` in its error channel when the clipboard can't be read), `openUrl`, `announce`, `setTitle`, `quit`, `formData`, `reportValidity` and `focusInvalid` (form constraints). Window Subscriptions (`RuneSubscription`): `shortcuts` (with `whileTyping` and `repeat` rows), `onKeyDown`, `onResize`, `onAppearance`, `onReducedMotion`, `onKeyboard`.

Desktop services, each a Command or Subscription with typed errors (`Unsupported` where a platform has no equivalent):

| Module | Provides |
| --- | --- |
| `RuneWindow` | Open, close, focus and change windows (size, position, full screen, always on top, material, zoom, macOS tabs, focus and cursor options, opacity and frame on a spring); window events, including when a frame lands; dragging and cursors; app badge; pointer warping. `RuneHost.mountWindow` mounts a separate root in its own window |
| `RuneMenu` | Native popup and context menus (and when one closes), the menu bar, in-window menus on Linux; items carry messages |
| `RuneTray` | Tray and status items with their menus and submenus, whether the host shows them, files dropped on them (macOS) |
| `RuneNotification` | Native notifications with actions and replies, permission |
| `RuneDialog` | Open, save and folder dialogs with filters, message dialogs, the iOS photo picker |
| `RuneClipboard` | Text, HTML, images and files; change notifications and revisions |
| `RuneSystem` | Accent colour, text scale, contrast, languages, displays, power and memory events, keep awake, login item, haptics, app icon, jump lists and Dock menus, desktop settings, opened files and links, macOS Services, remote notifications, diagnostics, the Dock badge, holding the system or display awake, font coverage, EDR headroom |
| `RuneContent` | Media seek, probing and picture in picture, rich-text formatting, zoom, find, spelling, Mermaid SVG, PCM audio in and out, audio clips, audio recording, two-way voice with echo cancellation (macOS, iOS), image size probing, in-place diff editing, virtual list anchors |
| `RuneShortcut` | System-wide shortcuts, with press, release and hold |
| `RuneKeymap` | Keymaps with chords, alternatives and focus or window scopes; actions and their shortcut labels |
| `RunePrint` | Printing with the native dialog, and PDF export |
| `RuneCredentials` | The Keychain, Credential Manager or Secret Service, and a user presence check |
| `RuneSearch` | Spotlight indexing on macOS |

Anchored elements take `anchor` (an element id or a window rect), `side`, `anchorAlign`, `anchorGap`, `anchorFit` and `anchorBoundary`, and report where they ended up after flipping with the `place` event.

## Components

`@effect/ui-rune-kit` follows the API of `effect/ui/kit` for the components it shares: the same component names with the message and event shapes the host can support, Rune-specific props such as `id` and form constraints, and parts where the host differs. Behavior comes from Rune itself (focus groups with type-to-select, modal focus traps, anchored popups that flip to fit, slider keyboard and assistive actions).

Components share the springs of `Motion`: what moves may pass its place by a little, colour and opacity never do, and what leaves is faster than what comes. An app's own views can use them too (`Motion.slides`, `Motion.feedback`), and an `enter`, `exit` or `spring` of your own on a part wins. Rune's motion gate runs over the gallery in `cargo test`: a jump, a flash or a one-pixel shake fails it.

```ts
Switch(h, {
  props: { checked: model.notify },
  onToggle: ({ checked }) => Msg.Notify({ checked }),
  view: (s) =>
    s.root(h.row.style({ w: 38, h: 22, radius: 11, pad: 2, fill: s.checked ? "accent" : "control-off" }))
      .children(s.thumb(h.view.style({ w: 18, h: 18, radius: 9, fill: "white" })))
})
```

| Group | Components |
| --- | --- |
| Actions and toggles | `Button`, `Toggle`, `ToggleGroup`, `Toolbar`, `Switch`, `Checkbox`, `CheckboxGroup`, `RadioGroup` |
| Forms | `Field`, `Fieldset`, `Form`, `Input`, `NumberField`, `OTPField`, `Slider` |
| Pickers | `Select`, `Combobox`, `Autocomplete` |
| Dates and times | `Calendar`, `RangeCalendar`, `DateField`, `TimeField`, `DatePicker` |
| Disclosure and navigation | `Accordion`, `Collapsible`, `Tabs`, `NavigationMenu`, `NavigationLinks` |
| Menus | `Menu`, `ContextMenu`, `Menubar` |
| Overlays | `Dialog`, `AlertDialog`, `Drawer`, `Popover`, `PreviewCard`, `Tooltip`, `Toast` and `Toaster` |
| Data and media | `ScrollArea`, `VirtualList`, `VirtualGrid`, `SortableList`, `DataTable`, `TreeView`, `MediaPlayer`, `RichTextEditor`, `Avatar`, `FileDrop`, `Progress`, `Meter`, `Separator` |
| Environment | `DirectionProvider`, `VirtualKeyboard` |

The kit draws on these parts of the vocabulary: `image` (a URL, path or bytes, with `fit`, reporting `load`), the `contextmenu`, `scroll`, `layout`, `drop` and `drophover` events, `at` to place an element at a point, `activeDescendant` for inputs that keep focus over a list, light dismissal of non-modal popups, and the `scrollTo` command. Where Rune has no equivalent of a browser feature, a component does the closest thing: `Form` submits the inputs it names and, with `validate`, checks their constraints (required, length, pattern, range and step, dates) before it submits, `FileDrop` gives paths instead of `File` objects, and parts return values instead of CSS variables. Dates, times and numbers are formatted by the engine's `Intl`, compiled from ICU4X and checked against Node's.

<p align="center">
  <img src="assets/kit-gallery.png" alt="The component gallery" width="520">
</p>

Run it with `cargo run -p example-kit-gallery`.

Optional parts of the host are Cargo features of `rune-effect`, so an app pays only for what it draws:

| Feature | Default | Brings |
| --- | --- | --- |
| `intl` | on | `Intl` in the engine |
| `kit` | on | Tables, trees, charts, zoom, Rune's widgets |
| `media` | on | Video and audio |
| `spell` | on | Spellcheck on text fields |
| `code` | off | Highlighted code, the code editor, diffs |
| `markdown`, `math`, `mermaid` | off | Markdown, LaTeX math, Mermaid diagrams |

## Platform

`@effect/platform-rune` gives an app Effect's platform services, backed by Rust on desktop and mobile. `bun run new` wires the natives (`rune_effect_platform::install`) into the app.

| Module | Provides |
| --- | --- |
| `RuneServices` | `FileSystem`, `Path` (POSIX semantics on every host), `ChildProcessSpawner`, `Stdio`, `Terminal`, like `NodeServices` |
| `RuneHttpClient`, `RuneHttpServer` | `HttpClient`, and an HTTP/1.1 `HttpServer` that drains on scope close |
| `RuneSocket` | TCP sockets and WebSockets |
| `RuneKeyValueStore` | `KeyValueStore` |
| `RuneSqliteClient`, `RuneSqliteMigrator` | `SqlClient` on SQLite |
| `RuneWorker`, `RuneWorkerRunner` | Workers, each its own engine on its own thread, RPC included |
| `RuneCrypto`, `RuneDns` | Random bytes, digests, HMAC, HKDF, PBKDF2, AES-GCM, ChaCha20-Poly1305; address lookup |
| `RuneRuntime` | `runMain` |

## On the web

```sh
bun run web counter --serve
```

The Rust side compiles to wasm and the app's TypeScript runs in the browser's own engine. The first run names the `wasm-bindgen-cli` version to install if yours doesn't match the lockfile. The platform natives are not built for the web.

## Testing

```sh
bun run check && bun run test     # TypeScript types and host tests
cargo test                        # engine, Effect in the embedded engine, host, examples headless
cargo run -p example-counter -- --snap counter.png
```

Apps run headless with Rune's test runtime: find elements by `id`, tap, type, step the clock, read text and the accessibility tree. See `effect/examples/counter/src/tests.rs`.

Without Rust, `@effect/ui-rune/testing` has Effect UI's Scenes and Plays for the Rune vocabulary, with locators that read Rune's `id`, `role` and `label`:

```ts
const s = yield* RuneScene.make(Todo, {})
s.type(RuneLocator.label("New item"), "Milk")
  .click(RuneLocator.role("button", { name: "Add" }))
  .expect(RuneLocator.role("status")).toHaveText("1 items")

const play = yield* RunePlay.make(NoteEditor, {}) // under TestHost.layer()
yield* play.type(RuneLocator.label("Body"), "Oat milk")
yield* play.pressKey("s", { mod: true })
yield* play.expect(RuneLocator.id("saves")).toHaveText("1 saves")
```

A Scene drives the view alone; a Play also runs Commands, Subscriptions and the kit's parts, with keys routed, popups dismissed and focus moved into and out of modals as Rune does. `RuneTest.mount` mounts on the real host transport and records what it sends to Rune. See `effect/examples/counter/app/Counter.test.ts`.

## DevTools

Debug builds stream every app's message log to Effect UI's DevTools:

```sh
bun run devtools          # in effect/: serves http://127.0.0.1:4774 and its MCP endpoint /mcp
cargo run -p example-counter
```

The server lists sessions, instances, messages, causal chains and Model state, in the browser and over MCP for tools that speak it. Apps opt in with `RuneDevTools.layerDev()` from `@effect/platform-rune`, which release builds drop.

## How it works

```
TypeScript (embedded engine)                     Rust (Rune)
effect + effect/ui ──> RuneHost ──tree ops──> mirror tree ──> El views, memoized per subtree
                          ^                         │
                          └──── events (node, name, payload) <── Rune handlers
```

- `effect/packages/ui-rune` is the vocabulary and the `Renderer.Host`. It keeps the tree's links on the JS side and sends compact operations through a transport.
- `effect/crates/rune-effect-js` embeds QuickJS-ng with the web globals Effect relies on, driven by Rune's clock, with a time budget and a heap limit.
- `effect/crates/rune-effect` mirrors the tree in Rust and builds Rune elements, rebuilding only the subtrees that changed.

## Performance

JavaScript runs only when the app's state changes. What moves every frame stays in Rust:

- Animations (`enter`, `exit`, `layout`, springs) are played by Rune.
- `VirtualList` and `VirtualGrid` sit on Rune's `virtual_rows`: scrolling runs no JavaScript, and the app is asked for rows only when the range it needs moves. `Rune.lazy` around a row then keeps those already drawn: it halves the cost of the frames that ask.
- `translate`, `opacity`, `scale`, `rotate` and fractional sizes are live values, updated without rebuilding the view.
- A `gesture` prop runs a drag in Rust and reports only its start, steps and end; the kit's Slider, SortableList, Drawer and ScrollArea use it.
- Only the subtrees that changed are rebuilt, and the bundle loads as precompiled bytecode.

`effect/examples/bench` measures table operations (create, replace, update, swap, remove, append, clear), scrolling, dragging, typing in a filtered menu, startup and the JavaScript heap. It runs headless, in CPU time, with `cargo run --profile perf -p example-bench` (`--only NAME`, `--runs N`, `--json`, and `--bundle FILE` to run other JavaScript without building again). What it leaves out is the GPU: upload and presentation.

`effect/tools/bench/compare.py OLD NEW` runs two builds in turns and prints what changed. `effect-bench` does so on every pull request, Rune syncs included, and fails when a step got 25 % slower.

## Status

| Area | State |
| --- | --- |
| Effect runtime in the embedded engine | Works |
| Host, core elements, events, controlled inputs | Works |
| Rune's element surface: 48 elements, 481 props, 51 events | Works |
| Linux desktop | Works |
| macOS and Windows desktop | Tests pass in CI |
| Web (wasm) | Works with `bun run web` |
| iOS and Android | The engine and host compile in CI; no app shell yet |
| Commands and Subscriptions (focus, scroll, measure, clipboard, keys, resize, appearance, on-screen keyboard) | Works |
| Scenes, Plays and locators for tests | Works |
| `@effect/platform-rune` (files, processes, terminal, HTTP client and server, sockets, SQLite, key-value, workers, crypto) | Works |
| Images; scroll, layout, context menu, load and file drop events | Works |
| Several windows, native menus, tray, notifications, file dialogs, rich clipboard, system state | Works (see `effect/examples/desktop`) |
| Markdown, math, Mermaid, code, diffs, tables, trees, charts, rich text, spellcheck | Works |
| Video and audio playback | macOS, Windows, Linux (with GStreamer installed) and the web |
| Audio recording | macOS; other platforms wait on Rune |
| Component kit, first wave (Button, Toggle, Switch, Checkbox, RadioGroup, Slider, Tabs, Collapsible, Dialog, Popover, Tooltip, Progress, Meter, Separator) | Works |
| Component kit, second wave (Accordion, ToggleGroup, Toolbar, CheckboxGroup, Field, Fieldset, Form, Input, NumberField, OTPField, Select, Combobox, Autocomplete, Menu, ContextMenu, Menubar, NavigationMenu, Drawer, PreviewCard, Toast, Toaster, ScrollArea, Avatar, VirtualList, VirtualGrid, FileDrop, SortableList) | Works |
| Component kit, third wave (AlertDialog, NavigationLinks, DirectionProvider, VirtualKeyboard; Calendar, RangeCalendar, DateField, TimeField, DatePicker) | Works |
| Animation completion (`animcomplete`) | Works |

## Staying current

This repository is a fork of [anomalyco/rune](https://github.com/anomalyco/rune). `dev` mirrors Rune, `main` adds `effect/` and never edits Rune's files, so upstream merges are always clean. A daily workflow merges Rune's `dev`, moves the Effect pin, runs the checks and opens a pull request with upstream's breaking changes and any change to Effect UI's host contract. Rune's own workflows test Rune's `dev`, so the fork runs only its `effect-*` workflows and switches off any upstream workflow a merge brings in. `effect-retry` starts a platform job again when GitHub found no runner for it, twice at most.

GPUI is the reference for speed: `effect-gpui-watch` lists what changed there each week in an issue, and [gpui-parity.md](../effect/docs/gpui-parity.md) says where each side stands.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](../effect/LICENSE). Rune is MIT licensed by Anomaly ([LICENSE](../LICENSE)). Effect is MIT licensed by Effectful Technologies.
