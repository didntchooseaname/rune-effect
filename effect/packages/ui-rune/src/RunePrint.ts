import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import { register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** A raster page: straight-alpha sRGB pixels, top row first. */
export interface Page {
  readonly width: number
  readonly height: number
  readonly rgba: Uint8Array
}

/** What to print: a PDF, an HTML document, or raster pages. */
export type Document =
  | { readonly pdf: Uint8Array }
  | { readonly html: string }
  | { readonly pages: ReadonlyArray<Page> }

export interface Margins {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

/** Lengths are in points (1/72 inch). */
export interface Options {
  /** The document's name in the print queue. */
  readonly jobName?: string | undefined
  readonly orientation?: "portrait" | "landscape" | undefined
  /** Letter by default. */
  readonly paper?: "letter" | "a4" | "legal" | { readonly width: number; readonly height: number } | undefined
  /** Half an inch on every side by default. */
  readonly margin?: number | Margins | undefined
  readonly copies?: number | undefined
  /** Whether the system's print dialog shows; it does by default. */
  readonly dialog?: boolean | undefined
}

export const Outcome = Schema.Literals(["submitted", "cancelled"])
export type Outcome = typeof Outcome.Type

/** The flat form the host reads. */
export const wire = (document: Document, options: Options = {}): Record<string, unknown> => {
  const { paper, margin, ...rest } = options
  return {
    ...document,
    ...rest,
    ...(typeof paper === "object" ? { paperWidth: paper.width, paperHeight: paper.height } : paper === undefined ? {} : { paper }),
    ...(typeof margin === "object" ? { margins: margin } : margin === undefined ? {} : { margin })
  }
}

export class Print extends Command.Service<Print>()("RunePrint.print", {
  args: { job: Schema.Unknown },
  success: Outcome,
  error: ServiceError
}) {}
export class ToPdf extends Command.Service<ToPdf>()("RunePrint.toPdf", {
  args: { job: Schema.Unknown },
  success: Schema.Uint8Array,
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RunePrintPrint: Print
    readonly RunePrintToPdf: ToPdf
  }
}

register(Print, "print", (ok) => ok, (args) => args.job)
register(ToPdf, "printPdf", (ok) => ok, (args) => args.job)

/**
 * Prints through the system's dialog: macOS and Windows natively, Linux through the print portal
 * or `lp`, browsers through the page's own. Answers `submitted` or `cancelled`. The dialog blocks
 * the app while it shows, as a message dialog does.
 */
export const print = <B, C>(document: Document, options: Options, handlers: Handlers<Outcome, B, C>) =>
  Print.make({ job: wire(document, options) }).pipe(Command.match(handle(handlers)))

/** A PDF of raster `pages`, laid out on the paper and margins `options` name. */
export const toPdf = <B, C>(pages: ReadonlyArray<Page>, options: Options, handlers: Handlers<Uint8Array, B, C>) =>
  ToPdf.make({ job: wire({ pages }, options) }).pipe(Command.match(handle(handlers)))
