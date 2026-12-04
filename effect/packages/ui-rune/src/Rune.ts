import * as Context from "effect/Context"
import * as Component from "effect/ui/Component"
import * as Renderer from "effect/ui/Renderer"
import * as View from "effect/ui/View"
import {
  type ContentEvents,
  type ContentLayoutTag,
  contentLayoutTags,
  type ContentStyleMap,
  type ContentVoidTag,
  contentVoidTags
} from "./internal/content.ts"
import type { RuneNode } from "./internal/node.ts"
import type { CallName } from "./internal/protocol.ts"

export type * from "./internal/content.ts"
export type { RuneNode } from "./internal/node.ts"
export { contentLayoutTags, contentVoidTags }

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
  /** A live value, as `translate`. */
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
  /** A live value, as `translate`. */
  readonly scale?: number | undefined
  /** Degrees. A live value, as `translate`. */
  readonly rotate?: number | undefined
  /**
   * Moves the element `[x, y]` points from where it is laid out, without moving its siblings.
   * Like `opacity`, `scale`, `rotate`, `wFrac` and `hFrac`, it is a live value: once the
   * element is drawn, a change shows on the next frame without rebuilding anything.
   */
  readonly translate?: readonly [number, number] | undefined
  /**
   * Draws the element at this share of its laid-out width (`hFrac`: height), growing from its
   * start (`hFrac`: its bottom) unless `origin` says otherwise: a live progress fill.
   */
  readonly wFrac?: number | undefined
  readonly hFrac?: number | undefined
  /** The point `scale`, `rotate`, `wFrac` and `hFrac` keep in place, as shares of the element's size. */
  readonly origin?: readonly [number, number] | undefined
  /**
   * Makes this element a virtual list of `count` items, which Rune draws as it scrolls from the
   * children that carry an `index`, asking for the ones it needs with a `rows` event. Its scroll
   * viewport is the nearest `scroll` around it.
   */
  readonly virtual?: VirtualSpec | undefined
  /** The item of a `virtual` list (or of a grid's row) this child draws. */
  readonly index?: number | undefined
  /** How Rune runs a drag on this element before the app hears of it: see `Gesture`. */
  readonly gesture?: Gesture | undefined
  readonly expanded?: boolean | undefined
  readonly hasPopup?: "menu" | "listbox" | "tree" | "grid" | "dialog" | undefined
  /** Ids (`id` style prop) of the elements this one controls, is labelled or described by. */
  readonly controls?: string | undefined
  readonly labelledBy?: string | undefined
  readonly describedBy?: string | undefined
  /** The id of the option a focused input or container is on (ARIA `aria-activedescendant`). */
  readonly activeDescendant?: string | undefined
  /** A checkbox's mixed state. */
  readonly mixed?: boolean | undefined
  /** `[value, min, max]` of a slider, meter or progress bar. */
  readonly range?: readonly [number, number, number] | undefined
  readonly step?: number | undefined
  readonly level?: number | undefined
  readonly orientation?: "horizontal" | "vertical" | undefined
  /** Arrow keys, Home, End and type-to-select move focus among the focusable children. */
  readonly focusGroup?: boolean | undefined
  /** The item of a `focusGroup` that Tab lands on, without the fill and selected state of `selected`. */
  readonly tabStop?: boolean | undefined
  /** Focusable and selectable but not editable (ARIA `aria-readonly`): an input refuses typing. */
  readonly readOnly?: boolean | undefined
  /**
   * Traps focus and makes everything behind inert. `dismiss` reports Escape and outside presses,
   * on a non-modal element too.
   */
  readonly modal?: boolean | undefined
  /** Draws above everything, out of its ancestors' clipping. */
  readonly layer?: boolean | undefined
  /**
   * Places this element next to the element with this id, or next to a window rect
   * `[x, y, width, height]` (on a layered element), flipping when it doesn't fit.
   */
  readonly anchor?: string | readonly [number, number, number, number] | undefined
  /** The inline sides are the left and right ones: layered elements sit at the root, which lays out left to right. */
  readonly side?: "top" | "bottom" | "left" | "right" | "inline-start" | "inline-end" | undefined
  readonly anchorAlign?: "start" | "center" | "end" | undefined
  readonly anchorGap?: number | undefined
  readonly anchorFit?: boolean | undefined
  /** Flips and shifts an anchored element inside the element with this id instead of the window. */
  readonly anchorBoundary?: string | undefined
  readonly raise?: boolean | undefined
  /** Out of flow at this offset from the parent's top-left; a layered element's parent is the window. */
  readonly at?: readonly [number, number] | undefined
  /**
   * Lays this element and what it holds out in a direction, as HTML's `dir`: `rtl` mirrors rows,
   * start and end, anchored sides and the keys of sliders and focus groups; `auto` follows the
   * first strong character of its text. Unset, it takes its parent's.
   */
  readonly dir?: "ltr" | "rtl" | "auto" | undefined
  /** Kept with its state but not drawn: it takes no room, no input and no focus, nor does what it holds. */
  readonly hidden?: boolean | undefined
  /** The control a `modal` element focuses when it opens, such as a dialog's Cancel. */
  readonly autofocus?: boolean | undefined
  /** The current item of a set (ARIA `aria-current`), such as the link to the page shown. */
  readonly current?: "page" | "step" | "location" | "date" | "time" | "true" | undefined
  /**
   * Arrow keys move focus to the nearest focusable element inside in their direction, by
   * where it sits; every one stays a Tab stop, and focus stops at the edges.
   */
  readonly directionalFocus?: boolean | undefined
  /** The name a form submits this element's value under. */
  readonly name?: string | undefined
  /** The `id` of the form this element belongs to, when it isn't inside it. */
  readonly form?: string | undefined
  /** What a named element submits: a string, one entry per string of an array, nothing when unset. */
  readonly formValue?: string | number | ReadonlyArray<string> | undefined
  /** Files a drag starting on this element carries out to other apps (`dragout` tells how it ended). */
  readonly dragFiles?: ReadonlyArray<string> | undefined
}

/** A native window's options: a `window` element's `window` style, or `RuneWindow.update`. */
export interface WindowOptions {
  readonly title?: string | undefined
  /** The content size in points. */
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly minWidth?: number | undefined
  readonly minHeight?: number | undefined
  readonly maxWidth?: number | undefined
  readonly maxHeight?: number | undefined
  /** The window's top-left in desktop points; centered without. */
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly alwaysOnTop?: boolean | undefined
  readonly fullScreen?: boolean | undefined
  readonly maximized?: boolean | undefined
  /** Set at open only. */
  readonly resizable?: boolean | undefined
  /** The system's frame and window controls; set at open only. */
  readonly decorations?: boolean | undefined
  /** A see-through window; set at open only. */
  readonly transparent?: boolean | undefined
  /** The system material behind the content (Windows 11: Mica and Acrylic; macOS: blur). */
  readonly backdrop?: "none" | "mica" | "micaAlt" | "acrylic" | "blur" | undefined
  readonly colorScheme?: "system" | "light" | "dark" | undefined
  /** Keeps the display awake while the window shows. */
  readonly keepAwake?: boolean | undefined
}

export interface WindowStyle extends Style {
  /** Draws this element's children in a native window of their own while it is shown. */
  readonly window?: WindowOptions | undefined
}

export interface VirtualAxis {
  readonly count: number
  /** Each item's size along the axis, or its estimate when items are measured. */
  readonly size: number
  /** Known sizes by index, which win over `size`. */
  readonly sizes?: ReadonlyArray<number> | undefined
  /** Items held beyond what shows, on each side (3 when left out). */
  readonly overscan?: number | undefined
}

export interface VirtualSpec extends VirtualAxis {
  /** Each item's key, by index; the index when left out. */
  readonly keys?: ReadonlyArray<string> | undefined
  readonly horizontal?: boolean | undefined
  /** A grid's columns: each row draws the cells of the columns `rows` reports. */
  readonly columns?: VirtualAxis | undefined
}

/**
 * A drag Rune runs itself, telling the app only what changes. `down` and `up` always reach
 * `drag`; a move does as the gesture says:
 *
 * - `steps`: when the point under the pointer, in `steps` equal parts of the element along
 *   `axis` (from the bottom when vertical, from the right right to left), changes.
 * - `unit`: when the travel along `axis`, in units of the element's own size, changes, from the
 *   first move past `slop`.
 * - `follow`: the element's `translate` follows the travel along `axis`, clamped to
 *   `[min, max]`; only the first move past `slop` reaches `drag`.
 * - `scroll`: the travel scrolls the viewport with this id `ratio` points per point, as a
 *   scrollbar thumb does; no move reaches `drag`.
 */
export interface Gesture {
  readonly axis?: "x" | "y" | undefined
  readonly steps?: number | undefined
  readonly unit?: boolean | undefined
  readonly follow?: readonly [number, number] | undefined
  readonly scroll?: string | undefined
  readonly ratio?: number | undefined
  /** Points of travel before the first move counts (4 when left out). */
  readonly slop?: number | undefined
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
  /** Scrolls horizontally; on `scroll`, both ways. */
  readonly scrollX?: boolean | undefined
  readonly stickBottom?: boolean | undefined
}

export interface InputStyle extends TextStyle {
  readonly placeholder?: string | undefined
  readonly secure?: boolean | undefined
  /** Underlines misspelled words; the field's menu offers suggestions. */
  readonly spellcheck?: boolean | undefined
}

export interface ImageStyle extends Style {
  /** A URL, a file path or the encoded bytes (PNG, JPEG, GIF, WebP, BMP, ICO or SVG). */
  readonly src?: string | Uint8Array | undefined
  /** `contain` letterboxes, `cover` crops, `fill` (the default) stretches. */
  readonly fit?: "contain" | "cover" | "fill" | undefined
}

export interface TagStyleMap extends ContentStyleMap {
  readonly view: Style
  readonly row: Style
  readonly col: Style
  readonly scroll: ScrollStyle
  readonly spacer: Style
  readonly text: TextStyle
  readonly span: TextStyle
  readonly input: InputStyle
  readonly image: ImageStyle
  readonly window: WindowStyle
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
  /** The platform shortcut modifier: Command on macOS, Ctrl elsewhere. */
  readonly mod: boolean
  /** The key is held and this is the system's auto-repeat. */
  readonly repeat: boolean
  /** A text field has focus. */
  readonly editable: boolean
}

export interface ValuePayload {
  readonly value: string
}

export interface StepPayload {
  /** Steps: ±1 for an arrow, ±10 for Page Up and Down, ±Infinity for a slider's Home and End. */
  readonly delta: number
}

export interface SetValuePayload {
  readonly value: number
}

export interface DismissPayload {
  readonly reason: "escape" | "outside"
}

export interface DragPayload {
  readonly phase: "down" | "move" | "up"
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly dx: number
  readonly dy: number
  /** The dragged element lays out right to left, so its start is at its right. */
  readonly rtl: boolean
}

/** A secondary press (right-click, Menu key, Shift+F10) at a window point. */
export interface ContextMenuPayload {
  readonly x: number
  readonly y: number
}

/** Where a scroll viewport is scrolled to, and its own and its content's size. */
export interface ScrollPayload {
  readonly x: number
  readonly y: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly contentWidth: number
  readonly contentHeight: number
}

/** The element's laid-out rect in window points, after scrolling. */
export interface LayoutPayload extends Rect {}

/** An image settled. */
export interface LoadPayload {
  readonly status: "loaded" | "error"
  readonly width: number
  readonly height: number
}

/** Files dropped on the element from another app. */
export interface DropPayload {
  readonly paths: ReadonlyArray<string>
}

export interface DropHoverPayload {
  readonly inside: boolean
}

/** One axis of a virtual list, as `rows` reports it. */
export interface RowsAxis {
  /** The items to hold, from `start` up to `end` (exclusive). */
  readonly start: number
  readonly end: number
  /** The first and last items that show. */
  readonly first: number
  readonly last: number
  readonly atStart: boolean
  readonly atEnd: boolean
  readonly offset: number
  readonly viewport: number
  readonly length: number
  readonly scrolling: boolean
  /** What shows (`first`, `last`, an edge or `scrolling`) changed since the last report. */
  readonly changed: boolean
}

/** A virtual list's items to hold moved, or what shows changed. */
export interface RowsPayload extends RowsAxis {
  /** A grid's columns, when they changed. */
  readonly columns?: RowsAxis | undefined
}

/** Where an anchored element ended up, after flipping: on its first placement and when it changes. */
export interface PlacePayload {
  readonly side: "top" | "bottom" | "left" | "right"
  readonly align: "start" | "center" | "end"
}

/** What happened to a window: its `window` element hears it, and the main window's listeners. */
export type WindowEventPayload =
  & { readonly window: string }
  & (
    | { readonly type: "resize"; readonly width: number; readonly height: number }
    | { readonly type: "scale"; readonly scale: number }
    | { readonly type: "focus"; readonly focused: boolean }
    | ({ readonly type: "placement" } & WindowPlacement)
    /** The person asked to close it; `preventDefault` keeps it open. */
    | { readonly type: "closerequest" }
    | { readonly type: "close" }
  )

/** Where a window is: its top-left and content size in points, on a display of `scale`. */
export interface WindowPlacement {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly scale: number
  readonly maximized: boolean
  readonly minimized: boolean
  readonly fullScreen: boolean
}

/** How a drag out of the app ended. */
export interface DragOutPayload {
  readonly outcome: "copied" | "moved" | "linked" | "cancelled"
}

export interface Events {
  readonly press: PressPayload
  readonly hover: HoverPayload
  readonly focus: FocusPayload
  readonly blur: BlurPayload
  readonly keydown: KeyPayload
  readonly step: StepPayload
  readonly setvalue: SetValuePayload
  readonly dismiss: DismissPayload
  readonly drag: DragPayload
  readonly contextmenu: ContextMenuPayload
  readonly scroll: ScrollPayload
  readonly layout: LayoutPayload
  readonly drop: DropPayload
  readonly drophover: DropHoverPayload
  readonly place: PlacePayload
  readonly dragout: DragOutPayload
  readonly rows: RowsPayload
}

export type EventsOf<K extends string> = K extends "input" ? Events & {
    readonly input: ValuePayload
    readonly submit: ValuePayload
  }
  : K extends "image" ? Events & { readonly load: LoadPayload }
  : K extends "span" ? {}
  : K extends "window" ? Events & { readonly window: WindowEventPayload }
  : K extends keyof ContentEvents ? Events & ContentEvents[K]
  : Events

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type ScrollAlign = "start" | "center" | "end" | "nearest"

export class Host extends Context.Service<Host, {
  readonly quit: () => void
  readonly setTitle: (title: string) => void
  readonly focus: (node: RuneNode) => void
  readonly blur: () => void
  readonly scrollIntoView: (node: RuneNode) => void
  readonly measure: (node: RuneNode) => Promise<Rect | undefined>
  readonly writeClipboard: (text: string) => void
  /** The clipboard's text, `""` when it holds none. Rejects when the clipboard can't be read. */
  readonly readClipboard: () => Promise<string>
  readonly openUrl: (url: string) => void
  readonly announce: (text: string, assertive: boolean) => void
  /** Scrolls the viewport `node` (or the nearest one around it) to show its content from `x`, `y`. */
  readonly scrollTo: (node: RuneNode, x: number, y: number, smooth: boolean) => void
  /** Scrolls the virtual list `node` to item `index` (its end for -1), drawn or not. */
  readonly scrollToItem: (node: RuneNode, index: number, align: ScrollAlign, smooth: boolean) => void
  /** The `[name, value]` entries the form `node` submits, as the browser's `FormData` gathers them. */
  readonly formData: (node: RuneNode) => ReadonlyArray<readonly [string, string]>
  /** Asks a host service; answers `{ ok }` or `{ error, message }`. */
  readonly call: (op: CallName, args: unknown) => Promise<unknown>
  /** The key of the window this root draws in: `main`, or a window of its own. */
  readonly window: string
  /** A `RuneContent` call (`seek`, `format`, `find`...), about `node` or none; rejects with why it failed. */
  readonly content: (op: string, node: RuneNode | undefined, args: unknown) => Promise<unknown>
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

  value(this: VoidElement<Msg, R, E, Node, "input" | "codeEditor" | "richText" | "colorPicker", Options>, value: string): this {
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

export const layoutTags = ["view", "row", "col", "scroll", "window"] as const
export const textParents = ["text", "span"] as const
export const voidTags = ["input", "spacer", "image"] as const

export type LayoutTag = typeof layoutTags[number]
export type TextParentTag = typeof textParents[number]
export type VoidTag = typeof voidTags[number]
export type TagName = LayoutTag | TextParentTag | VoidTag | ContentVoidTag | ContentLayoutTag

export type Tags<Msg> =
  & {
    readonly [K in LayoutTag | ContentLayoutTag]: View.Shorthand<LayoutElement<Msg, never, EventsOf<K>, RuneNode, K, TagStyleMap[K]>>
  }
  & {
    readonly [K in TextParentTag]: View.Shorthand<TextElement<Msg, never, EventsOf<K>, RuneNode, K, TagStyleMap[K]>>
  }
  & {
    readonly [K in VoidTag | ContentVoidTag]: VoidElement<Msg, never, EventsOf<K>, RuneNode, K, TagStyleMap[K]>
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
  for (const tag of contentLayoutTags) out[tag] = View.shorthand(new LayoutElement(tag))
  for (const tag of contentVoidTags) out[tag] = new VoidElement(tag)
  return out
}

export const tags: Readonly<Record<string, VoidElement<any, any, any, any, any, any>>> = makeTags()

export const vocabulary: View.Vocabulary<Elements> = { name, tags, textParents }

export const component: Component.Define<Elements> = Component.withElements(vocabulary)

export const ref = (name: string): Renderer.Ref<RuneNode> => Renderer.ref<RuneNode>(name)
