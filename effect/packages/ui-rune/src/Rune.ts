import * as Context from "effect/Context"
import * as Component from "effect/ui/Component"
import * as Renderer from "effect/ui/Renderer"
import * as View from "effect/ui/View"
import type { RuneNode } from "./internal/node.ts"

export type { RuneNode } from "./internal/node.ts"

export type Size = number | "full" | "fit" | `${number}%`

export type Color =
  | "bg"
  | "card"
  | "card-border"
  | "text"
  | "text-secondary"
  | "separator"
  | "hover"
  | "press"
  | "control-off"
  | "control-track"
  | "indicator"
  | "accent"
  | "transparent"
  | "white"
  | "black"
  | `#${string}`
  | (string & {})

export type Role =
  | "none" | "group" | "region" | "button" | "link" | "switch" | "checkbox" | "radio" | "radiogroup"
  | "tab" | "tablist" | "tabpanel" | "list" | "listitem" | "listbox" | "option" | "menu" | "menubar"
  | "menuitem" | "menuitemcheckbox" | "menuitemradio" | "heading" | "img" | "status" | "timer" | "alert"
  | "alertdialog" | "slider" | "spinbutton" | "textbox" | "searchbox" | "progressbar" | "meter"
  | "dialog" | "combobox" | "tooltip" | "toolbar" | "tree" | "treeitem" | "grid" | "row" | "gridcell"
  | "separator" | "navigation" | "main" | "form" | "article" | "banner" | "complementary"
  | "contentinfo" | "log" | "marquee" | "note" | "figure" | "scrollbar"

export type Cursor = "default" | "pointer" | "text" | "grab" | "grabbing" | "move" | "crosshair" | "wait" | "copy" | "cell"

export type Transition = string

export interface Style {
    readonly id?: string | undefined
  readonly w?: Size | undefined
  readonly h?: Size | undefined
  readonly minW?: number | undefined
  readonly minH?: number | undefined
  readonly maxW?: number | undefined
  readonly maxH?: number | undefined
  readonly grow?: number | undefined
  readonly shrink?: number | undefined
  readonly aspect?: number | undefined
  readonly pad?: number | undefined
  readonly px?: number | undefined
  readonly py?: number | undefined
  readonly pt?: number | undefined
  readonly pr?: number | undefined
  readonly pb?: number | undefined
  readonly pl?: number | undefined
  readonly m?: number | undefined
  readonly mx?: number | undefined
  readonly my?: number | undefined
  readonly mt?: number | undefined
  readonly mr?: number | undefined
  readonly mb?: number | undefined
  readonly ml?: number | undefined
  readonly gap?: number | undefined
  readonly align?: "start" | "center" | "end" | "stretch" | undefined
  readonly justify?: "start" | "center" | "end" | "between" | undefined
  readonly center?: boolean | undefined
  readonly wrap?: boolean | undefined
    readonly cols?: number | undefined
  readonly fill?: Color | undefined
  readonly hover?: Color | undefined
  readonly press?: Color | undefined
  readonly border?: Color | undefined
  readonly borderWidth?: number | undefined
  readonly radius?: number | undefined
  readonly opacity?: number | undefined
    readonly clip?: boolean | number | undefined
  readonly outline?: Color | undefined
  readonly outlineWidth?: number | undefined
  readonly role?: Role | undefined
  readonly label?: string | undefined
    readonly help?: string | undefined
  readonly checked?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly selected?: boolean | undefined
  readonly focusable?: boolean | undefined
  readonly cursor?: Cursor | undefined
  readonly pressScale?: number | undefined
    readonly layout?: boolean | undefined
  readonly enter?: Transition | undefined
  readonly exit?: Transition | undefined
  readonly scale?: number | undefined
    readonly rotate?: number | undefined
}

export interface TextStyle extends Style {
  readonly color?: Color | undefined
  readonly size?: number | undefined
  readonly weight?: "regular" | "medium" | "semibold" | "bold" | number | undefined
  readonly lineHeight?: number | undefined
  readonly tracking?: number | undefined
  readonly mono?: boolean | undefined
  readonly italic?: boolean | undefined
  readonly noWrap?: boolean | undefined
  readonly truncate?: boolean | undefined
  readonly maxLines?: number | undefined
  readonly selectable?: boolean | undefined
  readonly textAlign?: "start" | "center" | "end" | undefined
}

export interface ScrollStyle extends Style {
  readonly scrollX?: boolean | undefined
    readonly stickBottom?: boolean | undefined
}

export interface InputStyle extends TextStyle {
  readonly placeholder?: string | undefined
  readonly secure?: boolean | undefined
}

export interface TagStyleMap {
  readonly view: Style
  readonly row: Style
  readonly col: Style
  readonly scroll: ScrollStyle
  readonly spacer: Style
  readonly text: TextStyle
  readonly span: TextStyle
  readonly input: InputStyle
}

export interface PressPayload {}

export interface HoverPayload {
  readonly inside: boolean
}

export interface FocusPayload {}

export interface BlurPayload {}

export interface KeyPayload {
  readonly key: string
  readonly shift: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly meta: boolean
    readonly mod: boolean
}

export interface ValuePayload {
  readonly value: string
}

export interface Events {
  readonly press: PressPayload
  readonly hover: HoverPayload
  readonly focus: FocusPayload
  readonly blur: BlurPayload
  readonly keydown: KeyPayload
}

export type EventsOf<K extends string> = K extends "input" ? Events & {
    readonly input: ValuePayload
    readonly submit: ValuePayload
  }
  : K extends "span" ? {}
  : Events

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export class Host extends Context.Service<Host, {
  readonly quit: () => void
  readonly setTitle: (title: string) => void
  readonly focus: (node: RuneNode) => void
  readonly blur: () => void
  readonly scrollIntoView: (node: RuneNode) => void
  readonly measure: (node: RuneNode) => Promise<Rect | undefined>
  readonly writeClipboard: (text: string) => void
  readonly readClipboard: () => Promise<string | undefined>
  readonly openUrl: (url: string) => void
  readonly announce: (text: string, assertive: boolean) => void
}>()("@effect/ui-rune/Rune/Host") {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneHost: Host
  }
}

export type NoTextContent<Msg, R = never> =
  | View.Element<Msg, R>
  | View.Child<Msg, R>
  | View.Outlet
  | View.ElementBuilder<Msg, R, any, any>

export type NoTextInput<Msg, R = never> =
  | NoTextContent<Msg, R>
  | false
  | null
  | undefined
  | ReadonlyArray<NoTextContent<Msg, R> | false | null | undefined>

const mergeProps = <B extends View.ElementBuilder<any, any, any, any>>(
  builder: B,
  options: Readonly<Record<string, unknown>>
): B => {
  let next: Record<string, unknown> | undefined
  for (const key in options) {
    if (!Object.hasOwn(options, key)) continue
    const value = options[key]
    next ??= { ...builder.elementProps }
    if (value === undefined) delete next[key]
    else next[key] = value
  }
  return next === undefined ? builder : View.withFields(builder, { elementProps: next })
}

export class VoidElement<
  out Msg,
  out R = never,
  in out E = Record<string, unknown>,
  in out Node = unknown,
  out Tag extends string = string,
  in Options extends object = Record<string, unknown>
> extends View.ElementBuilder<Msg, R, E, Node, Tag> {
  declare readonly "~With"?: VoidElement<Msg, R | this["~Add"], E, Node, Tag, Options>

    style(options: Options): this {
    return mergeProps(this, options as Readonly<Record<string, unknown>>)
  }

    focused(focused: boolean): this {
    return this.prop("focused", focused) as any
  }

    value(this: VoidElement<Msg, R, E, Node, "input", Options>, value: string): this {
    return this.prop("value", value) as any
  }

    placeholder(this: VoidElement<Msg, R, E, Node, "input", Options>, placeholder: string | undefined): this {
    return this.prop("placeholder", placeholder) as any
  }
}

export class LayoutElement<
  out Msg,
  out R = never,
  in out E = Record<string, unknown>,
  in out Node = unknown,
  out Tag extends string = string,
  in Options extends object = Record<string, unknown>
> extends VoidElement<Msg, R, E, Node, Tag, Options> {
  declare readonly "~With"?: LayoutElement<Msg, R | this["~Add"], E, Node, Tag, Options>

    children<This, const C extends ReadonlyArray<NoTextInput<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, vocabulary)
  }
}

export class TextElement<
  out Msg,
  out R = never,
  in out E = Record<string, unknown>,
  in out Node = unknown,
  out Tag extends string = string,
  in Options extends object = Record<string, unknown>
> extends VoidElement<Msg, R, E, Node, Tag, Options> {
  declare readonly "~With"?: TextElement<Msg, R | this["~Add"], E, Node, Tag, Options>

  children<This, const C extends ReadonlyArray<View.Input<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withContent(this, inputs)
  }
}

export const layoutTags = ["view", "row", "col", "scroll"] as const
export const textParents = ["text", "span"] as const
export const voidTags = ["input", "spacer"] as const

export type LayoutTag = typeof layoutTags[number]
export type TextParentTag = typeof textParents[number]
export type VoidTag = typeof voidTags[number]
export type TagName = LayoutTag | TextParentTag | VoidTag

export type Tags<Msg> =
  & {
    readonly [K in LayoutTag]: View.Shorthand<LayoutElement<Msg, never, EventsOf<K>, RuneNode, K, TagStyleMap[K]>>
  }
  & {
    readonly [K in TextParentTag]: View.Shorthand<TextElement<Msg, never, EventsOf<K>, RuneNode, K, TagStyleMap[K]>>
  }
  & {
    readonly [K in VoidTag]: VoidElement<Msg, never, EventsOf<K>, RuneNode, K, TagStyleMap[K]>
  }

export interface Elements extends View.Elements {
  readonly Tags: Tags<this["Msg"]>
  readonly Host: Host
}

export type H<Msg> = View.WithTags<Msg, unknown, Elements>

export const Elements: Elements | undefined = undefined

export const name = "rune"

const makeTags = (): Readonly<Record<string, VoidElement<any, any, any, any, any, any>>> => {
  const out: Record<string, VoidElement<any, any, any, any, any, any>> = {}
  for (const tag of layoutTags) out[tag] = View.shorthand(new LayoutElement(tag))
  for (const tag of textParents) out[tag] = View.shorthand(new TextElement(tag))
  for (const tag of voidTags) out[tag] = new VoidElement(tag)
  return out
}

export const tags: Readonly<Record<string, VoidElement<any, any, any, any, any, any>>> = makeTags()

export const vocabulary: View.Vocabulary<Elements> = { name, tags, textParents }

export const component: Component.Define<Elements> = Component.withElements(vocabulary)

export const ref = (name: string): Renderer.Ref<RuneNode> => Renderer.ref<RuneNode>(name)
