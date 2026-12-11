import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import { register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** One row of a keymap. */
export interface Binding {
  /**
   * Alternatives separated by commas, each a sequence of chords: `"mod+k mod+s, f2"` (`mod` is
   * Command on macOS, Ctrl elsewhere).
   */
  readonly keys: string
  /** The action the keys send; left out, they are unbound and lower bindings of them stop matching. */
  readonly action?: string | undefined
  /** What the `keyContext` around focus must say: `"editor && !readonly"`, `"mode == insert"`. */
  readonly when?: string | undefined
  /** Between bindings of the same keys, the higher wins. */
  readonly priority?: number | undefined
  /**
   * `"focus"` (the default): only the elements around focus take the action. `"window"`: once
   * they and the focused field leave the keys alone, the window's elements around them too.
   */
  readonly scope?: "focus" | "window" | undefined
}

/** Each bound action's shortcut as the platform writes it, for menus and tooltips. */
export type Labels = { readonly [action: string]: string }

const BindingSchema = Schema.Struct({
  keys: Schema.String,
  action: Schema.optional(Schema.String),
  when: Schema.optional(Schema.String),
  priority: Schema.optional(Schema.Number),
  scope: Schema.optional(Schema.Literals(["focus", "window"]))
})

export class Install extends Command.Service<Install>()("RuneKeymap.install", {
  args: {
    bindings: Schema.Array(BindingSchema),
    chordTimeout: Schema.optional(Schema.Number),
    clear: Schema.optional(Schema.Boolean),
    window: Schema.String
  },
  success: Schema.Record(Schema.String, Schema.String),
  error: ServiceError
}) {}

export class Dispatch extends Command.Service<Dispatch>()("RuneKeymap.dispatch", {
  args: { action: Schema.optional(Schema.String), cancel: Schema.optional(Schema.Boolean), window: Schema.String },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneKeymapInstall: Install
    readonly RuneKeymapDispatch: Dispatch
  }
}

register(Install, "keymap", (ok) => ok?.labels ?? {})
register(Dispatch, "keymapDispatch")

const handlersOf = <A, B, C>(options: Partial<Handlers<A, B, C>> | undefined) =>
  handle(options?.onSuccess && options.onFailure ? (options as Handlers<A, B, C>) : undefined)

export interface Options {
  /** Milliseconds a sequence waits for its next chord (one second by default). */
  readonly chordTimeout?: number | undefined
  /** The window it is for: the main one by default. */
  readonly window?: string | undefined
}

/**
 * Makes `bindings` the keymap of a window, replacing the one before. Keys that match send their
 * action from the focused element outwards, to the first element whose `keyActions` names it
 * and whose `action` handler gives a message. Answers each bound action's shortcut label.
 */
export const set = <B = Component.Noop, C = Component.Noop>(
  bindings: ReadonlyArray<Binding>,
  options?: Options & Partial<Handlers<Labels, B, C>>
) =>
  Install.make({ bindings, chordTimeout: options?.chordTimeout, window: options?.window ?? "main" }).pipe(
    Command.match(handlersOf(options))
  )

/** Removes a window's keymap: keys reach the elements as they come. */
export const clear = <B = Component.Noop, C = Component.Noop>(
  options?: { readonly window?: string | undefined } & Partial<Handlers<Labels, B, C>>
) => Install.make({ bindings: [], clear: true, window: options?.window ?? "main" }).pipe(Command.match(handlersOf(options)))

/** Sends `action` from the focused element as its keys would: from a menu or a command palette. */
export const dispatch = <B = Component.Noop, C = Component.Noop>(
  action: string,
  options?: { readonly window?: string | undefined } & Partial<Handlers<void, B, C>>
) => Dispatch.make({ action, window: options?.window ?? "main" }).pipe(Command.match(handlersOf(options)))

/** Drops a sequence of chords typed halfway. */
export const cancelPending = <B = Component.Noop, C = Component.Noop>(
  options?: { readonly window?: string | undefined } & Partial<Handlers<void, B, C>>
) => Dispatch.make({ cancel: true, window: options?.window ?? "main" }).pipe(Command.match(handlersOf(options)))
