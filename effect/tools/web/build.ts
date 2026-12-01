#!/usr/bin/env bun
// Builds an app for the web: the Rust crate as wasm (wasm-bindgen), the app's TypeScript bundled
// for the browser around it, and a static page. Serve the output folder over HTTP(S).
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { basename, dirname, extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import * as esbuild from "esbuild"

const usage = "usage: bun run web <app> [--dev] [--out DIR] [--serve] [--port N]"
const workspace = fileURLToPath(new URL("../..", import.meta.url))

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] ?? fail(`${name} needs a value\n${usage}`) : undefined
}
const name = args.find((a, i) => !a.startsWith("--") && !["--out", "--port"].includes(args[i - 1] ?? ""))
if (name === undefined) fail(usage)
const dev = flag("--dev")

const appDir = ["examples", "apps"].map((d) => join(workspace, d, name!)).find((d) => existsSync(join(d, "Cargo.toml")))
  ?? fail(`no app named ${name} in examples/ or apps/`)
const entry = join(appDir, "app", "main.ts")
if (!existsSync(entry)) fail(`${entry} is missing`)
const out = resolve(option("--out") ?? join(appDir, "dist", "web"))

const run = (cmd: string, argv: ReadonlyArray<string>, env?: NodeJS.ProcessEnv) => {
  const r = spawnSync(cmd, argv, { cwd: workspace, stdio: "inherit", env: { ...process.env, ...env } })
  if (r.error) fail(`can't run ${cmd}: ${r.error.message}`)
  if (r.status !== 0) process.exit(r.status ?? 1)
}

const capture = (cmd: string, argv: ReadonlyArray<string>) => {
  const r = spawnSync(cmd, argv, { cwd: workspace, encoding: "utf8" })
  return r.status === 0 ? r.stdout : undefined
}

const cargo = process.env.CARGO ?? "cargo"

interface Metadata {
  readonly target_directory: string
  readonly packages: ReadonlyArray<{
    readonly name: string
    readonly manifest_path: string
    readonly targets: ReadonlyArray<{ readonly name: string; readonly kind: ReadonlyArray<string> }>
  }>
}
const meta = JSON.parse(capture(cargo, ["metadata", "--format-version", "1", "--no-deps"]) ?? fail("cargo metadata failed")) as Metadata
const pkg = meta.packages.find((p) => dirname(p.manifest_path) === appDir)
  ?? fail(`${appDir} is not a member of the Cargo workspace`)
const lib = pkg.targets.find((t) => t.kind.includes("lib"))
  ?? fail(`${pkg.name} has no library: add src/lib.rs with a wasm-bindgen \`start(canvas: Option<String>)\` export`)

// The wasm-bindgen CLI must be the version the lockfile pins.
const lock = readFileSync(join(workspace, "Cargo.lock"), "utf8")
const pinned = /name = "wasm-bindgen"\nversion = "([^"]+)"/.exec(lock)?.[1] ?? fail("wasm-bindgen is not in Cargo.lock")
const cli = capture("wasm-bindgen", ["--version"])?.trim()
if (cli !== `wasm-bindgen ${pinned}`) {
  fail(`${cli ?? "wasm-bindgen is not installed"}; install the matching CLI: cargo install wasm-bindgen-cli --version ${pinned} --locked`)
}

const started = Date.now()
const profile = dev ? "debug" : "release"
const home = process.env.HOME ?? ""
// Release builds are made small, as Rune's scripts/web-build.sh does; any of these can be overridden.
const releaseEnv: NodeJS.ProcessEnv = {
  CARGO_PROFILE_RELEASE_OPT_LEVEL: process.env.CARGO_PROFILE_RELEASE_OPT_LEVEL ?? "s",
  CARGO_PROFILE_RELEASE_LTO: process.env.CARGO_PROFILE_RELEASE_LTO ?? "thin",
  CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "1",
  CARGO_PROFILE_RELEASE_DEBUG: "0",
  CARGO_PROFILE_RELEASE_STRIP: "debuginfo",
  // Panic messages carry source paths: keep the builder's home folder out of a public wasm.
  RUSTFLAGS: `${process.env.RUSTFLAGS ?? ""} --remap-path-prefix=${home}=/home --remap-path-prefix=${process.env.CARGO_HOME ?? join(home, ".cargo")}=/cargo`.trim()
}
run(cargo, [
  "rustc",
  "-p",
  pkg.name,
  "--lib",
  "--crate-type",
  "cdylib",
  "--target",
  "wasm32-unknown-unknown",
  ...(dev ? [] : ["--release"])
], dev ? {} : releaseEnv)

const built = join(meta.target_directory, "wasm32-unknown-unknown", profile)
const wasm = join(built, `${lib.name.replaceAll("-", "_")}.wasm`)
if (!existsSync(wasm)) fail(`cargo finished but ${wasm} is missing`)

const stage = join(meta.target_directory, "web", pkg.name)
rmSync(stage, { recursive: true, force: true })
run("wasm-bindgen", ["--target", "web", "--out-dir", stage, "--out-name", "app", ...(dev ? [] : ["--remove-name-section"]), wasm])

mkdirSync(out, { recursive: true })
rmSync(join(out, "main.js.map"), { force: true })
copyFileSync(join(stage, "app_bg.wasm"), join(out, "app_bg.wasm"))

// Rune fetches its full Inter faces from beside the page's script once the first frame is up.
const depInfo = existsSync(wasm.replace(/\.wasm$/, ".d")) ? readFileSync(wasm.replace(/\.wasm$/, ".d"), "utf8") : ""
const cut = depInfo.replaceAll("\\ ", "\u0000").split(/\s+/).map((p) => p.replace(/:$/, "").replaceAll("\u0000", " "))
  .find((p) => p.endsWith("assets/web/first/Inter-Regular.ttf"))
if (cut !== undefined) {
  const faces = dirname(dirname(cut))
  for (const face of ["Inter-Regular.ttf", "Inter-Medium.ttf", "Inter-SemiBold.ttf"]) {
    copyFileSync(join(faces, face), join(out, face))
  }
}

// The page loads the wasm, starts Rune, installs its transport and then runs the app's own entry,
// so `RuneHost.run(App, {})` in app/main.ts finds Rune as it does natively.
const boot = `
import init, * as wasm from ${JSON.stringify(join(stage, "app.js"))}
import { RuneWeb } from "@effect/ui-rune/web"

const status = document.getElementById("status")
try {
  await init({ module_or_path: new URL("app_bg.wasm", import.meta.url) })
  RuneWeb.start(wasm)
  await import(${JSON.stringify(entry)})
  status?.remove()
} catch (error) {
  if (status) status.textContent = String(error)
  console.error(error)
}
`
await esbuild.build({
  stdin: { contents: boot, resolveDir: dirname(entry), sourcefile: "web.ts", loader: "ts" },
  outfile: join(out, "main.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  conditions: dev ? ["development"] : ["production"],
  define: { "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production") },
  minify: !dev,
  sourcemap: dev ? "linked" : false,
  legalComments: "none",
  logLevel: "warning",
  // wasm-bindgen's glue names a snippet module once per import; the keys hold the same module.
  logOverride: { "duplicate-object-key": "silent" }
})

const title = basename(appDir).split("-").map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ")
writeFileSync(
  join(out, "index.html"),
  `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:,">
<title>${title}</title>
<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;overscroll-behavior:none;touch-action:none}#status{font:16px system-ui;padding:24px}</style>
<div id="status">Loading</div>
<script type="module" src="main.js"></script>
</html>
`
)

const size = (file: string) => {
  const bytes = readFileSync(join(out, file))
  return `${file}: ${(bytes.length / 1024).toFixed(0)} KiB, ${(gzipSync(bytes).length / 1024).toFixed(0)} KiB gzip`
}
console.log(size("app_bg.wasm"))
console.log(size("main.js"))
console.log(`Built ${profile} in ${((Date.now() - started) / 1000).toFixed(0)} s: ${out}`)

if (flag("--serve")) {
  const port = Number(option("--port") ?? 8000)
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript",
    ".map": "application/json",
    ".wasm": "application/wasm",
    ".ttf": "font/ttf"
  }
  createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname)
    const file = join(out, path.endsWith("/") ? `${path}index.html` : path)
    if (!file.startsWith(out + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file))
  }).listen(port, "127.0.0.1", () => console.log(`Serving http://localhost:${port}`))
}
