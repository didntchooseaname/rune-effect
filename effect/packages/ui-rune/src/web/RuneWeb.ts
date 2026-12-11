import * as Effect from "effect/Effect"
import type * as Component from "effect/ui/Component"
import type * as View from "effect/ui/View"
import { install, type Rect, type Transport } from "../internal/transport.ts"
import type * as Rune from "../Rune.ts"
import * as RuneHost from "../RuneHost.ts"

/**
 * The transport a rune-effect app's wasm module exports (`crates/rune-effect/src/web.rs`), as
 * wasm-bindgen names it.
 */
export interface Exports {
  readonly effect_create: (id: number, tag: number) => void
  readonly effect_create_text: (id: number, text: string) => void
  readonly effect_set_text: (id: number, text: string) => void
  readonly effect_prop: (id: number, prop: number, value: unknown) => void
  readonly effect_live: (id: number, prop: number, value: unknown) => void
  readonly effect_prop_named: (id: number, name: string, value: unknown) => void
  readonly effect_events: (id: number, mask: number, high: number) => void
  readonly effect_insert: (parent: number, id: number, before: number) => void
  readonly effect_remove: (id: number) => void
  readonly effect_commit: () => void
  readonly effect_register: (dispatch: (id: number, event: string, payload: unknown) => number) => void
  readonly effect_listen: (listener: (event: string, payload: unknown) => number) => void
  readonly effect_quit: () => void
  readonly effect_title: (title: string) => void
  readonly effect_focus: (id: number) => void
  readonly effect_blur: () => void
  readonly effect_scroll_into_view: (id: number) => void
  readonly effect_scroll_to: (id: number, x: number, y: number, smooth: boolean) => void
  readonly effect_scroll_to_item: (id: number, index: number, align: string, smooth: boolean, offset?: number) => void
  readonly effect_measure: (id: number) => Promise<unknown>
  readonly effect_copy: (text: string) => void
  readonly effect_paste: () => Promise<unknown>
  readonly effect_open_url: (url: string) => void
  readonly effect_announce: (text: string, assertive: boolean) => void
  readonly effect_act: (id: number, action: string, arg: unknown) => void
  readonly effect_call: (op: number, args: unknown) => Promise<unknown>
  readonly effect_content: (op: string, id: number, args: unknown) => Promise<unknown>
}

/** An app's initialized wasm-bindgen module: the transport and the app's own `start`. */
export interface Module extends Exports {
  /** Starts Rune in the page's `<canvas id={canvas}>`, or in a full-window canvas without one. */
  readonly start: (canvas?: string | null) => void
}

export interface StartOptions {
  /** The id of the page's `<canvas>` to draw in, inline at its parent's width. */
  readonly canvas?: string | undefined
}

export const transport = (wasm: Exports): Transport => ({
  create: (id, tag) => wasm.effect_create(id, tag),
  createText: (id, text) => wasm.effect_create_text(id, text),
  setText: (id, text) => wasm.effect_set_text(id, text),
  prop: (id, prop, value) => wasm.effect_prop(id, prop, value),
  live: (id, prop, value) => wasm.effect_live(id, prop, value),
  propNamed: (id, name, value) => wasm.effect_prop_named(id, name, value),
  events: (id, mask, high) => wasm.effect_events(id, mask, high ?? 0),
  insert: (parent, id, before) => wasm.effect_insert(parent, id, before),
  remove: (id) => wasm.effect_remove(id),
  commit: () => wasm.effect_commit(),
  register: (dispatch) => wasm.effect_register(dispatch),
  quit: () => wasm.effect_quit(),
  title: (title) => wasm.effect_title(title),
  focus: (id) => wasm.effect_focus(id),
  blur: () => wasm.effect_blur(),
  scrollIntoView: (id) => wasm.effect_scroll_into_view(id),
  scrollTo: (id, x, y, smooth) => wasm.effect_scroll_to(id, x, y, smooth),
  scrollToItem: (id, index, align, smooth, offset) => wasm.effect_scroll_to_item(id, index, align, smooth, offset),
  measure: (id) => wasm.effect_measure(id) as Promise<Rect | undefined>,
  copy: (text) => wasm.effect_copy(text),
  paste: () => wasm.effect_paste() as Promise<string>,
  openUrl: (url) => wasm.effect_open_url(url),
  announce: (text, assertive) => wasm.effect_announce(text, assertive),
  act: (id, action, arg) => wasm.effect_act(id, action, arg),
  listen: (listener) => wasm.effect_listen(listener),
  call: (op, args) => wasm.effect_call(op, args),
  content: (op, id, args) => wasm.effect_content(op, id, args)
})

/**
 * Starts Rune and installs its transport as the one `RuneHost.run` finds without one, so an
 * app's native entry (`RuneHost.run(App, {})`) runs unchanged once this has run.
 */
export const start = (wasm: Module, options?: StartOptions | undefined): Transport => {
  wasm.start(options?.canvas)
  const t = transport(wasm)
  install(t)
  return t
}

export interface RunOptions<V extends View.Elements, RF, Events>
  extends Omit<RuneHost.MountOptions<V, RF, Events>, "transport">, StartOptions
{
  readonly module: Module
}

/** `RuneHost.run` on the web: starts Rune from the app's wasm module and mounts `component`. */
export const run = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RF = never,
  RP = never
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, RP>,
  options: RunOptions<V, RF, Events>
): Effect.Effect<never, never, Exclude<R | RF | RP, Rune.Host>> =>
  Effect.suspend(() => {
    const { canvas, module, ...mount } = options
    return RuneHost.run(component, props, { ...mount, transport: start(module, { canvas }) })
  })
