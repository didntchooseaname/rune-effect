#!/usr/bin/env bun
import * as esbuild from "esbuild"

export interface BundleOptions {
  readonly entry: string
  readonly outfile: string
  readonly dev?: boolean
  readonly minify?: boolean
}

export const bundle = async (options: BundleOptions): Promise<esbuild.Metafile> => {
  const dev = options.dev ?? false
  const result = await esbuild.build({
    entryPoints: [options.entry],
    outfile: options.outfile,
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2023",
    mainFields: ["module", "main"],
    conditions: dev ? ["development"] : ["production"],
    define: { "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production") },
    minify: options.minify ?? false,
    sourcemap: dev ? "inline" : false,
    legalComments: "none",
    metafile: true,
    logLevel: "warning"
  })
  return result.metafile
}

if ((import.meta as { main?: boolean }).main) {
  const args = process.argv.slice(2)
  const flags = new Set(args.filter((a) => a.startsWith("--")))
  const [entry, outfile] = args.filter((a) => !a.startsWith("--"))
  if (!entry || !outfile) {
    console.error("usage: build.ts <entry.ts> <out.js> [--dev] [--minify]")
    process.exit(2)
  }
  const meta = await bundle({ entry, outfile, dev: flags.has("--dev"), minify: flags.has("--minify") })
  const bytes = Object.values(meta.outputs).reduce((n, o) => n + o.bytes, 0)
  console.log(`${outfile}: ${(bytes / 1024).toFixed(1)} KiB`)
}
