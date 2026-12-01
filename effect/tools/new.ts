#!/usr/bin/env bun
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const workspace = fileURLToPath(new URL("..", import.meta.url))

const name = process.argv[2]
if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) {
  console.error("usage: bun run new <name>   (lowercase letters, digits and dashes)")
  process.exit(2)
}
const root = join(workspace, "apps", name)
if (existsSync(root)) {
  console.error(`apps/${name} already exists`)
  process.exit(1)
}
const title = name.split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ")
const crate = name.replaceAll("-", "_")

const files: Record<string, string> = {
  "Cargo.toml": `[package]
name = "${name}"
version = "0.1.0"
edition.workspace = true
publish = false

[dependencies]
rune-effect.workspace = true

# The web build (\`bun run web ${name}\`) links the library as a cdylib.
[target.'cfg(target_arch = "wasm32")'.dependencies]
wasm-bindgen = "0.2"

[target.'cfg(not(target_arch = "wasm32"))'.dependencies]
rune-effect-platform.workspace = true

[build-dependencies]
rune-effect-build = { path = "../../crates/rune-effect-build" }
`,
  "build.rs": `fn main() {
    rune_effect_build::bundle("app/main.ts", "app.js");
}
`,
  "src/lib.rs": `/// The app's window, shared by the desktop binary and the web build.
pub fn app(bundle: &'static str) -> rune_effect::App {
    rune_effect::App::new("${title}", (480.0, 360.0), bundle)
}

/// Starts Rune in the page's \`<canvas id=…>\`, or a full-window canvas without one. The page
/// runs the app's TypeScript itself (\`@effect/ui-rune/web\`).
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn start(canvas: Option<String>) {
    rune_effect::run(rune_effect::App { canvas, ..app("") });
}
`,
  "src/main.rs": `// The web build starts from \`lib.rs\`.
#[cfg(target_arch = "wasm32")]
fn main() {}

#[cfg(not(target_arch = "wasm32"))]
fn main() {
    rune_effect::run(
        ${crate}::app(include_str!(concat!(env!("OUT_DIR"), "/app.js")))
            .bytecode(include_bytes!(concat!(env!("OUT_DIR"), "/app.js.bc")))
            .natives(std::rc::Rc::new(rune_effect_platform::install)),
    );
}
`,
  "app/package.json": `${JSON.stringify({ name: `@apps/${name}`, private: true, type: "module", dependencies: { "@effect/platform-rune": "workspace:*", "@effect/ui-rune": "workspace:*" } }, null, 2)}
`,
  "app/main.ts": `import { Effect } from "effect"
import { RuneDevTools, RuneRuntime } from "@effect/platform-rune"
import { RuneHost } from "@effect/ui-rune"
import { App } from "./App.ts"

RuneHost.run(App, {}).pipe(Effect.provide(RuneDevTools.layerDev()), RuneRuntime.runMain)
`,
  "app/App.ts": `import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Rune } from "@effect/ui-rune"

const AppMessage = UiSchema.TaggedEnum({ PressedButton: {} })

export const App = Rune.component({ name: "App", model: Schema.Number, message: AppMessage }).make({
  init: () => 0,
  update: ($) => $.model + 1,
  view: (h, clicks) =>
    h.col.style({ w: "full", h: "full", center: true, gap: 12, fill: "bg" }).children(
      h.text.style({ size: 24, weight: "semibold" }).children("${title}"),
      h.row
        .style({ px: 16, py: 8, radius: 8, fill: "card", hover: "hover", press: "press", role: "button", label: "Click", focusable: true })
        .on("press", AppMessage.PressedButton())
        .children(h.text(\`Clicked \${clicks} times\`))
    )
})
`
}

for (const [path, content] of Object.entries(files)) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
const manifest = join(workspace, "Cargo.toml")
const cargo = readFileSync(manifest, "utf8")
const member = `"apps/${name}"`
if (!cargo.includes(member)) {
  writeFileSync(manifest, cargo.replace(/members = \[([^\]]*)\]/, (_, list: string) => `members = [${list.trimEnd()}, ${member}]`))
}
spawnSync("bun", ["install"], { cwd: workspace, stdio: "ignore" })
console.log(`apps/${name} created. Run it with: cargo run -p ${name}, or in a browser: bun run web ${name} --serve`)
