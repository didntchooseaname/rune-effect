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
| `input` | Single-line text field, controlled by `.value(...)` |
| `spacer` | Flexible gap |

Style props, set with `.style({...})` and fully typed:

| Group | Props |
| --- | --- |
| Layout | `w` `h` (points, `"full"`, `"fit"`, `"40%"`), `minW` `maxW` `minH` `maxH`, `grow` `shrink` `aspect`, `pad` `px` `py` `pt` `pr` `pb` `pl`, `m` `mx` `my` `mt` `mr` `mb` `ml`, `gap` `align` `justify` `center` `wrap` `cols` |
| Paint | `fill` `hover` `press` `border` `borderWidth` `radius` `opacity` `clip` `outline` `outlineWidth` |
| Text | `color` `size` `weight` `lineHeight` `tracking` `mono` `italic` `noWrap` `truncate` `maxLines` `selectable` `textAlign` |
| Accessibility | `role` `label` `help` `checked` `disabled` `selected` `focusable` |
| Motion | `layout` `enter` `exit` (`"fade slide-up:12"`) `scale` `rotate` `pressScale` |
| Identity | `id`, the key headless tests find an element by |

Colours are palette names that follow light and dark mode (`bg`, `card`, `card-border`, `text`, `text-secondary`, `separator`, `hover`, `press`, `accent`, ...) or `#rrggbb[aa]`.

Events: `press`, `hover`, `focus`, `blur`, `keydown` on every element, plus `input` and `submit` on `input`.

Host Commands (`RuneCommand`): `focus`, `blur`, `scrollIntoView`, `measure`, `writeClipboard`, `readClipboard` (a `ClipboardError` in its error channel when the clipboard can't be read), `openUrl`, `announce`, `setTitle`, `quit`. Window Subscriptions (`RuneSubscription`): `shortcuts` (with `whileTyping` and `repeat` rows), `onKeyDown`, `onResize`, `onAppearance`, `onReducedMotion`.

Anchored elements take `anchor` (an element id or a window rect), `side`, `anchorAlign`, `anchorGap`, `anchorFit` and `anchorBoundary`, and report where they ended up after flipping with the `place` event.

## Components

`@effect/ui-rune-kit` follows the API of `effect/ui/kit`: the same component names, props, events and parts, applied to Rune builders. Behavior comes from Rune itself (focus groups with type-to-select, modal focus traps, anchored popups that flip to fit, slider keyboard and assistive actions).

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
| Disclosure and navigation | `Accordion`, `Collapsible`, `Tabs`, `NavigationMenu` |
| Menus | `Menu`, `ContextMenu`, `Menubar` |
| Overlays | `Dialog`, `Drawer`, `Popover`, `PreviewCard`, `Tooltip`, `Toast` and `Toaster` |
| Data and media | `ScrollArea`, `VirtualList`, `VirtualGrid`, `SortableList`, `Avatar`, `FileDrop`, `Progress`, `Meter`, `Separator` |

The kit draws on these parts of the vocabulary: `image` (a URL, path or bytes, with `fit`, reporting `load`), the `contextmenu`, `scroll`, `layout`, `drop` and `drophover` events, `at` to place an element at a point, `activeDescendant` for inputs that keep focus over a list, light dismissal of non-modal popups, and the `scrollTo` command. Where Rune has no equivalent of a browser feature, a component does the closest thing: `Form` submits the inputs it names, `FileDrop` gives paths instead of `File` objects, `NumberField` formats fraction digits without `Intl`, and parts return values instead of CSS variables.

<p align="center">
  <img src="assets/kit-gallery.png" alt="The component gallery" width="520">
</p>

Run it with `cargo run -p example-kit-gallery`.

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

A Scene drives the view alone; a Play also runs Commands, Subscriptions and the kit's parts, with keys routed and popups dismissed as Rune does. `RuneTest.mount` mounts on the real host transport and records what it sends to Rune. See `effect/examples/counter/app/Counter.test.ts`.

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

## Status

| Area | State |
| --- | --- |
| Effect runtime in the embedded engine | Works |
| Host, core elements, events, controlled inputs | Works |
| Linux desktop | Works |
| Commands and Subscriptions (focus, scroll, measure, clipboard, keys, resize, appearance) | Works |
| `@effect/platform-rune` (files, HTTP, sockets, SQLite, workers) | Planned |
| Images; scroll, layout, context menu, load and file drop events | Works |
| Component kit, first wave (Button, Toggle, Switch, Checkbox, RadioGroup, Slider, Tabs, Collapsible, Dialog, Popover, Tooltip, Progress, Meter, Separator) | Works |
| Component kit, second wave (Accordion, ToggleGroup, Toolbar, CheckboxGroup, Field, Fieldset, Form, Input, NumberField, OTPField, Select, Combobox, Autocomplete, Menu, ContextMenu, Menubar, NavigationMenu, Drawer, PreviewCard, Toast, Toaster, ScrollArea, Avatar, VirtualList, VirtualGrid, FileDrop, SortableList) | Works |
| Date and time components (Calendar, RangeCalendar, DateField, DatePicker, TimeField) | Planned: the embedded engine has no `Intl` |
| macOS, Windows, web, iOS, Android | Planned |

## Staying current

This repository is a fork of [anomalyco/rune](https://github.com/anomalyco/rune). `dev` mirrors Rune, `main` adds `effect/` and never edits Rune's files, so upstream merges are always clean. A daily workflow merges Rune's `dev`, moves the Effect pin, runs the checks and opens a pull request with upstream's breaking changes and any change to Effect UI's host contract.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security issues: [SECURITY.md](SECURITY.md). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](../effect/LICENSE). Rune is MIT licensed by Anomaly ([LICENSE](../LICENSE)). Effect is MIT licensed by Effectful Technologies.
