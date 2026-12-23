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
import { lean, quicken, withChildren, withElements, withProps } from "./internal/builder.ts"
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
  | "contentinfo" | "log" | "marquee" | "note" | "figure" | "scrollbar" | "text" | "icon" | "image"
  | "paragraph" | "label" | "mark" | "code" | "blockquote" | "document" | "table" | "rowgroup" | "cell"
  | "columnheader" | "rowheader" | "treegrid" | "search" | "feed" | "terminal" | "canvas" | "window"
  | "toggle" | "segmented" | "segment" | "swatch" | "section-header" | "list-marker" | "presentation"

export type CursorName =
  | "default" | "pointer" | "text" | "grab" | "grabbing" | "not-allowed" | "move" | "all-scroll"
  | "col-resize" | "row-resize" | "ew-resize" | "ns-resize" | "nwse-resize" | "nesw-resize" | "n-resize"
  | "e-resize" | "s-resize" | "w-resize" | "alias" | "copy" | "crosshair" | "cell" | "zoom-in" | "zoom-out"
  | "help" | "progress" | "wait" | "none"

/** An app's own cursor: a PNG drawn at 2x (a 64 px PNG is a 32 pt cursor) and its hot spot in points. */
export interface CursorImage {
  readonly png: Uint8Array
  readonly hot?: readonly [number, number] | undefined
}

export type Cursor = CursorName | CursorImage

export type Transition = string

/**
 * How a change animates: `"instant"`, seconds of a CSS `ease` tween, `"<easing>:<secs>"`
 * (`linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`) or `"spring:<secs>[:<bounce>]"`.
 * A tween ending in `:proportional` takes its time in proportion to how far it moves; one ending
 * in `:reduced` keeps its easing under reduced motion instead of landing at once. `:rest=<points>`
 * lets a spring settle that near its target, and `:done=<token>` has the element's
 * `animcomplete` report the token when the curve lands or is cut short.
 */
export type Curve = number | "instant" | `${"linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out" | "spring"}:${string}`

/** Gradient stops: colours spread evenly, or `[position, colour]` pairs (1 to 16). */
export type Stops = ReadonlyArray<Color | readonly [number, Color]>

/** A box shadow as CSS draws it: offsets, `blur` and `spread` in points. */
export interface Shadow {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly blur?: number | undefined
  readonly spread?: number | undefined
  readonly color?: Color | undefined
  readonly inset?: boolean | undefined
  /**
   * Casts the shadow from what the element draws (its text, icons and transparent pixels), as CSS
   * `drop-shadow()`, rather than from its box. Takes no `spread` or `inset`; `shadow` only.
   */
  readonly drop?: boolean | undefined
}

/** Points, or a share of the parent's size. */
export type Length = number | `${number}%`

/** On a scroll view, as CSS `overscroll-behavior`: `"contain"` keeps a scroll that reaches its end from moving the views around it. */
export type Overscroll = "auto" | "contain" | "none"

/** A picture a shader samples: bytes, a file path or a URL, or with how it fits the element (stretched by default). */
export type ShaderTexture =
  | string
  | Uint8Array
  | { readonly src: string | Uint8Array; readonly fit?: "fill" | "contain" | "cover" | undefined }

export interface Ring {
  readonly width?: number | undefined
  readonly offset?: number | undefined
  readonly color?: Color | undefined
  readonly radius?: number | undefined
}

/** A bound of a `minmax` grid track: points or what its content needs. */
export type GridTrackBound = number | "auto" | "min-content" | "max-content"

/**
 * A grid column or row: points, `"<n>fr"` (a share of the room left, free to shrink below its
 * content), `"auto"`, `"min-content"`, `"max-content"`, `{ min, share }`, `{ fitContent: points }`
 * (CSS `fit-content()`) or `{ minmax: [min, max] }` (CSS `minmax()`; a `"<n>fr"` max keeps what
 * its content needs).
 */
export type GridTrack =
  | number
  | `${number}fr`
  | "auto"
  | "min-content"
  | "max-content"
  | { readonly min?: number | undefined; readonly share?: number | undefined }
  | { readonly fitContent: number }
  | { readonly minmax: readonly [GridTrackBound, GridTrackBound | `${number}fr`] }

/**
 * One step of a `colorFilter`, as CSS's filter functions: an amount (1 is the full effect for
 * `grayscale`, `sepia` and `invert`, and leaves the colour as it is for `saturate`, `contrast`,
 * `brightness` and `opacity`), `hueRotate` in degrees, `luminanceToAlpha`, or a 4 by 5 `matrix`
 * row by row (20 numbers, as SVG's `feColorMatrix`).
 */
export type ColorFilter =
  | { readonly grayscale: number }
  | { readonly sepia: number }
  | { readonly invert: number }
  | { readonly saturate: number }
  | { readonly contrast: number }
  | { readonly brightness: number }
  | { readonly opacity: number }
  | { readonly hueRotate: number }
  | { readonly luminanceToAlpha: true }
  | { readonly matrix: ReadonlyArray<number> }

/** How an element composites over what is under it (CSS `mix-blend-mode`). */
export type BlendMode =
  | "normal"
  | "plus-lighter"
  | "multiply"
  | "screen"
  | "darken"
  | "lighten"
  | "dst-over"
  | "src-atop"
  | "dst-out"
  | "xor"

/**
 * An alpha mask over the element and what it holds: a linear gradient of up to 16 `stops` (alphas
 * spread evenly, or `[position, alpha]`) at `angle` degrees (CSS's convention, 180 by default: top
 * to bottom), or `fadeX: [start, end]` / `fadeY: [top, bottom]` fading that share of its size at
 * each edge.
 */
export type Mask =
  | { readonly stops: ReadonlyArray<number | readonly [number, number]>; readonly angle?: number | undefined }
  | { readonly fadeX: readonly [number, number] }
  | { readonly fadeY: readonly [number, number] }

/**
 * Smears the element and what it holds along a motion, as a camera's open shutter does. `"auto"`
 * follows the element's own animated frame, offset, rotation and scale. Otherwise `x`, `y` (points),
 * `angle` (degrees, clockwise) and `scale` (a fraction of its size) are how far it moves while the
 * shutter is open (`kind: "shutter"`, the default) or per second (`"velocity"`, over a 180 degree
 * shutter at 60 frames a second unless `shutterAngle` and `frameDt` say otherwise); `"auto"` with
 * them adds to the animated motion. `maxRadius` caps the smear in points, `smooth` softens its
 * ends, `tracks` turns following the animated motion on or off.
 */
export type MotionBlur =
  | "auto"
  | {
    readonly kind?: "shutter" | "velocity" | "auto" | undefined
    readonly x?: number | undefined
    readonly y?: number | undefined
    readonly angle?: number | undefined
    readonly scale?: number | undefined
    readonly frameDt?: number | undefined
    readonly shutterAngle?: number | undefined
    readonly maxRadius?: number | undefined
    readonly smooth?: boolean | undefined
    readonly tracks?: boolean | undefined
  }

/**
 * A styled line under, over or through text (CSS `text-decoration`). `start` and `end` are UTF-16
 * offsets into the element's (or the span's) own text, all of it by default; `thickness` and
 * `offset` (positive moves it down) are in points.
 */
export interface TextDecoration {
  readonly line: "underline" | "overline" | "line-through"
  readonly style?: "solid" | "double" | "dotted" | "dashed" | "wavy" | undefined
  readonly color?: Color | undefined
  readonly thickness?: number | undefined
  readonly offset?: number | undefined
  readonly start?: number | undefined
  readonly end?: number | undefined
}

/** A platform material behind the element (blur, tint and saturation of what is under it). */
export type Material =
  | "glass"
  | "popover"
  | "sidebar"
  | {
    readonly kind: "glass" | "popover" | "sidebar"
    readonly tint?: Color | undefined
    readonly tintOpacity?: number | undefined
    readonly luminosity?: number | undefined
    readonly saturation?: number | undefined
  }

/** A line under, through or over text: `true` in its colour, or a colour. */
export type Line = boolean | Color

/** Per-channel curves: what `motion` takes. */
export interface Motion {
  readonly frame?: Curve | undefined
  readonly opacity?: Curve | undefined
  readonly offset?: Curve | undefined
  readonly scale?: Curve | undefined
  readonly rotate?: Curve | undefined
  readonly blur?: Curve | undefined
  readonly brightness?: Curve | undefined
  readonly matched?: Curve | undefined
  readonly rotateY?: Curve | undefined
}

export interface Style {
    readonly id?: string | undefined
  readonly w?: Size | undefined
  readonly h?: Size | undefined
  readonly minW?: Length | undefined
  readonly minH?: Length | undefined
  readonly maxW?: Length | undefined
  readonly maxH?: Length | undefined
  readonly grow?: number | undefined
  readonly shrink?: number | undefined
  /** Its size along the parent's main axis before `grow` and `shrink`, as CSS `flex-basis`. */
  readonly basis?: Length | undefined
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
  readonly rowGap?: number | undefined
  readonly colGap?: number | undefined
  /** `baseline` lines children up on their first text baseline. */
  readonly align?: "start" | "center" | "end" | "stretch" | "baseline" | undefined
  readonly alignSelf?: "auto" | "start" | "center" | "end" | "stretch" | "baseline" | undefined
  readonly justify?: "start" | "center" | "end" | "between" | "around" | "evenly" | undefined
  readonly center?: boolean | undefined
  /** Centres children on the cross axis only. */
  readonly centerY?: boolean | undefined
  /**
   * Wraps children onto more lines, or a text onto more lines: `"anywhere"` breaks inside words,
   * `"greedy"` keeps earlier lines still while the text grows.
   */
  readonly wrap?: boolean | "anywhere" | "greedy" | undefined
  readonly cols?: number | undefined
  /** Lays children out in these columns (CSS `grid-template-columns`), rows as tall as they need. */
  readonly gridCols?: ReadonlyArray<GridTrack> | undefined
  /** As many equal columns of at least this width as fit (`repeat(auto-fit, minmax(w, 1fr))`). */
  readonly autoFitCols?: number | undefined
  /** As `autoFitCols`, keeping empty trailing columns (`auto-fill`). */
  readonly autoFillCols?: number | undefined
  /** The rows of a grid (CSS `grid-template-rows`); rows past them are as tall as they need. */
  readonly gridRows?: ReadonlyArray<GridTrack> | undefined
  /** Rows at least this tall, as many as fit (`repeat(auto-fit, minmax(h, 1fr))`). */
  readonly autoFitRows?: number | undefined
  /** As `autoFitRows`, keeping empty trailing rows (`auto-fill`). */
  readonly autoFillRows?: number | undefined
  /** This many rows sharing the height equally. */
  readonly equalRows?: number | undefined
  /** How a grid's (or wrapped row's) lines share the room left on the cross axis (CSS `align-content`). */
  readonly alignContent?:
    | "normal"
    | "start"
    | "end"
    | "flex-start"
    | "flex-end"
    | "center"
    | "stretch"
    | "between"
    | "evenly"
    | "around"
    | undefined
  /** How a grid's children sit inside their cells along the row (CSS `justify-items`). */
  readonly justifyItems?:
    | "normal"
    | "start"
    | "end"
    | "flex-start"
    | "flex-end"
    | "self-start"
    | "self-end"
    | "center"
    | "baseline"
    | "stretch"
    | undefined
  /** This grid child's own `justifyItems`. */
  readonly justifySelf?:
    | "auto"
    | "start"
    | "end"
    | "flex-start"
    | "flex-end"
    | "self-start"
    | "self-end"
    | "center"
    | "baseline"
    | "stretch"
    | undefined
  /** How a grid places children without `gridPlace` (CSS `grid-auto-flow`); `dense` fills earlier holes. */
  readonly gridAutoFlow?: "row" | "column" | "row-dense" | "column-dense" | undefined
  /** `[column, row]` or `[column, columns, row, rows]` in a `gridCols` grid, 0-based. */
  readonly gridPlace?: readonly [number, number] | readonly [number, number, number, number] | undefined
  /** The column of a `cols` row this child sits in; children in one cell overlap. */
  readonly gridCell?: number | undefined
  /** Out of flow, pinned to edges of the parent; pinning opposite edges stretches it. */
  readonly pin?: { readonly left?: number; readonly top?: number; readonly right?: number; readonly bottom?: number } | undefined
  /** Keeps its aspect ratio inside the room it is given, as `object-fit: contain`. */
  readonly aspectFit?: number | undefined
  /** Sticks this far from the top of the scroll view around it once scrolled past. */
  readonly stickyTop?: number | undefined
  readonly stickyBottom?: number | undefined
  readonly stickyLeft?: number | undefined
  /** Sticks this far from the right of a sideways scroll view; with `stickyTop` it sticks on both axes. */
  readonly stickyRight?: number | undefined
  /** A top sticky element that shows this many points of itself while stuck. */
  readonly stickyShowing?: number | undefined
  readonly stuckShadow?: Shadow | ReadonlyArray<Shadow> | undefined
  /** `[lead, span]`: fades in over `span` points of scrolling, `lead` points after sticking. */
  readonly stuckFade?: readonly [number, number] | undefined
  readonly stuckReveal?: number | undefined
  /** Fades the scrolled content out over this many points at the edges, or as `ScrollFade` says. */
  readonly scrollFade?: number | ScrollFade | undefined
  /** Room kept around this element when it is scrolled into view. */
  readonly scrollMargin?: number | undefined
  /** Keeps what is in view still when content above it changes size (`false` turns it off). */
  readonly scrollAnchor?: boolean | undefined
  /** The id of the scroll view the wheel over this element scrolls. */
  readonly wheelScrolls?: string | undefined
  /** An empty element that still takes the pointer (for its cursor, say). */
  readonly hit?: boolean | undefined
  /** Draws later (higher) or earlier than its siblings, without moving in layout. */
  readonly paintOrder?: number | undefined
  /** Keeps its place against its parent's trailing edge while the parent's width animates. */
  readonly rideTrailing?: boolean | undefined
  /** Draws, but the pointer and keyboard pass through it and what it holds, as HTML's `inert`. */
  readonly inert?: boolean | undefined
  readonly fill?: Color | undefined
  readonly hover?: Color | undefined
  readonly press?: Color | undefined
  readonly border?: Color | undefined
  /** One width, or `[top, right, bottom, left]`. */
  readonly borderWidth?: number | readonly [number, number, number, number] | undefined
  /** `[dash, gap]` or `[dash, gap, phase]` in points. */
  readonly borderDash?: number | readonly [number, number] | readonly [number, number, number] | undefined
  /** `[top, bottom]` colours of a border fading between them. */
  readonly borderGradient?: readonly [Color, Color] | undefined
  readonly radius?: number | undefined
  /** `[top-left, top-right, bottom-right, bottom-left]` radii. */
  readonly corners?: number | readonly [number, number, number, number] | undefined
  /** Continuous (squircle) corners. */
  readonly continuousCorners?: boolean | undefined
  /** A live value, as `translate`. */
  readonly opacity?: number | undefined
  /**
   * Clips to the element, to a radius, or to `[top-left, top-right, bottom-right, bottom-left]`
   * radii; `"x"` or `"y"` clips one axis only, so what it holds still spills over the other.
   */
  readonly clip?: boolean | number | "x" | "y" | readonly [number, number, number, number] | undefined
  /** `[left, top, right, bottom]`: what it holds fades out over these widths at its edges. */
  readonly clipFade?: readonly [number, number, number, number] | undefined
  /** Clips the x axis only, fading what it holds over this width (or `[left, right]`) at its sides. */
  readonly clipFadeX?: number | readonly [number, number] | undefined
  /** As `clipFadeX`, on a straight ramp. */
  readonly clipFadeXLinear?: number | readonly [number, number] | undefined
  /** `[x, y, inner, outer]` circles cut out of it, soft between the radii. */
  readonly cutouts?: ReadonlyArray<readonly [number, number, number, number]> | undefined
  /** Painted over the fill: linear at `angle`, radial with `radial`, conic from `conic` degrees. */
  readonly gradient?: Stops | undefined
  /** Degrees, CSS's convention (0 bottom to top, 90 left to right, 180 the default). */
  readonly angle?: number | undefined
  /** Radius in points, or `[rx, ry]`. */
  readonly radial?: number | readonly [number, number] | undefined
  /** Degrees a conic gradient starts from, clockwise from 12 o'clock. */
  readonly conic?: number | undefined
  /** The centre of a radial or conic gradient, 0 to 1 across the element (0.5 by default). */
  readonly cx?: number | undefined
  readonly cy?: number | undefined
  /** One shadow or several, the first on top as in CSS. */
  readonly shadow?: Shadow | ReadonlyArray<Shadow> | undefined
  /** Draws the shadow only outside the element, so a translucent fill doesn't show it through. */
  readonly shadowOutside?: boolean | undefined
  /** Gaussian blur of what it draws, in points. */
  readonly blur?: number | undefined
  /**
   * Blurs what is behind it, in points, or `{ blur, colorFilter }` to filter the blurred backdrop
   * too (a vibrant glass with `{ saturate: 1.8 }`, say).
   */
  readonly backdropBlur?:
    | number
    | { readonly blur: number; readonly colorFilter?: ColorFilter | ReadonlyArray<ColorFilter> | undefined }
    | undefined
  /** Filters the colours of what it draws, one step or several in order (CSS `filter`). */
  readonly colorFilter?: ColorFilter | ReadonlyArray<ColorFilter> | undefined
  readonly blendMode?: BlendMode | undefined
  readonly mask?: Mask | undefined
  readonly motionBlur?: MotionBlur | undefined
  /**
   * `[x, y]` points, or `[x, y, degrees, scale]`, the element smears over one open shutter. A live
   * value, as `translate`; `motionBlur` sets its shutter.
   */
  readonly liveMotionBlur?: readonly [number, number] | readonly [number, number, number, number] | undefined
  readonly material?: Material | undefined
  readonly brightness?: number | undefined
  /** Fades each thing it draws on its own, without a layer (static disabled looks). */
  readonly dim?: number | undefined
  /** Fades it as one layer, as CSS `opacity`, without animating. */
  readonly layerOpacity?: number | undefined
  /** Adds overlaid children's colours while they cross-fade, with no dip midway. */
  readonly dissolve?: boolean | undefined
  /** Keeps what it draws in a layer of its own. */
  readonly cache?: boolean | undefined
  readonly pixelSnap?: boolean | undefined
  /** `false` lets an offset land between device pixels, for children that move against each other. */
  readonly pixelSnapOffset?: boolean | undefined
  /** Draws a one-point line half as tall, as a device-pixel hairline. */
  readonly hairline?: boolean | undefined
  /**
   * A WGSL fragment shader run over what the element draws (`fs_main`, or `{ source, entry }`),
   * with Rune's prelude (`rune_sample`, `rune_param`, `u_rune.time`). It draws unshaded when the
   * shader doesn't compile or shaders can't run.
   */
  readonly shader?: string | { readonly source: string; readonly entry?: string | undefined } | undefined
  /** Up to 64 numbers the shader reads with `rune_param(i)`. */
  readonly shaderParams?: ReadonlyArray<number> | undefined
  /** Runs the shader every frame with `u_rune.time` moving. */
  readonly shaderClock?: boolean | undefined
  /** Up to 4 pictures the shader samples with `rune_tex0(uv)` to `rune_tex3(uv)`. */
  readonly shaderTextures?: ReadonlyArray<ShaderTexture> | undefined
  /** Replaces the fill while hovered. */
  readonly hoverFill?: Color | undefined
  readonly pressFill?: Color | undefined
  readonly hoverBorder?: Color | undefined
  readonly pressBorder?: Color | undefined
  readonly hoverBrightness?: number | undefined
  readonly pressBrightness?: number | undefined
  readonly pressOffset?: readonly [number, number] | undefined
  /** Scales it while hovered. */
  readonly hoverScale?: number | undefined
  /** Scales it while its hover group is hovered. */
  readonly hoverGroupScale?: number | undefined
  /** Its corner radius while hovered. */
  readonly hoverRadius?: number | undefined
  /** Its corner radius while its hover group is hovered. */
  readonly hoverGroupRadius?: number | undefined
  /** Text and icons inside draw in this colour while pressed. */
  readonly pressColor?: Color | undefined
  /** Hovering this element hovers the hover looks inside it; a name shares the hover across elements. */
  readonly hoverGroup?: boolean | string | undefined
  /** The colour text and icons inside take while the hover group is hovered. */
  readonly hoverGroupColor?: Color | undefined
  /** Hidden until its hover group is hovered. */
  readonly revealOnHover?: boolean | undefined
  /** `[rest, hovered]` opacities in its hover group. */
  readonly groupOpacity?: readonly [number, number] | undefined
  readonly hoverAlone?: boolean | undefined
  /** `[enter, leave]` seconds the pointer rests before `hover` reports. */
  readonly hoverDelays?: readonly [number, number] | undefined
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
  /** `[x, y]` factors (negative mirrors), about `origin`. */
  readonly scaleXY?: readonly [number, number] | undefined
  /** Degrees along x, or `[x, y]`, about `origin`. */
  readonly skew?: number | readonly [number, number] | undefined
  /** `[a, b, c, d, tx, ty]`, as CSS `matrix()`, about `origin`. */
  readonly transformMatrix?: readonly [number, number, number, number, number, number] | undefined
  /** Turns it about its vertical axis, in degrees, seen from `perspective`. */
  readonly rotateY?: number | undefined
  /** `rotateY` as a live value, as `translate`. */
  readonly liveRotateY?: number | undefined
  /** How far away a `rotateY` turn is seen from, in points. */
  readonly perspective?: number | undefined
  /**
   * `"screen-units"` keeps strokes and text at their screen size while `scale` (or a live scale)
   * changes, as `nonScalingStrokes` and `screenText` together do.
   */
  readonly scaleMode?: "layer" | "screen-units" | undefined
  readonly nonScalingStrokes?: boolean | undefined
  readonly screenText?: boolean | undefined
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
   * Keeps it and its children at screen size when an ancestor scales, as a pin on a zoomed map;
   * where it sits still follows the scale around `origin`.
   */
  readonly screenBox?: boolean | undefined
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
  /**
   * Kept mounted but not drawn, as CSS `display: none`: it takes no room, no input and no focus,
   * nor does what it holds, while its scroll offsets and fields' text and selection wait for it
   * to show again.
   */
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
  /** A longer description assistive technology reads after the label. */
  readonly description?: string | undefined
  /** How assistive technology names the role, such as "slide" for a group. */
  readonly roleDescription?: string | undefined
  readonly busy?: boolean | undefined
  readonly invalid?: boolean | undefined
  readonly required?: boolean | undefined
  /**
   * Why the element fails its form constraints, as the DOM's `validationMessage`, or `""` while
   * it passes them. `RuneCommand.reportValidity` refuses a form while an element in it has one,
   * and focuses that element. Only the JS host keeps it: Rune never sees it.
   */
  readonly validationMessage?: string | undefined
  readonly multiselectable?: boolean | undefined
  /** How a column header sorts its table. */
  readonly sorted?: "ascending" | "descending" | "none" | undefined
  /** The value read out instead of the number, as `aria-valuetext`. */
  readonly valueText?: string | undefined
  readonly autoComplete?: "none" | "inline" | "list" | "both" | undefined
  /** The id of an element this one owns though it sits elsewhere. */
  readonly owns?: string | undefined
  /** Left out of the accessibility tree; it still draws and takes input. */
  readonly a11yHidden?: boolean | undefined
  /** How changes to it are announced. */
  readonly live?: "off" | "polite" | "assertive" | undefined
  /** Its place in its set, from 1, and the set's size. */
  readonly posInSet?: number | undefined
  readonly setSize?: number | undefined
  /** The number an ordered list starts at. */
  readonly listStart?: number | undefined
  readonly testId?: string | undefined
  readonly rowCount?: number | undefined
  readonly colCount?: number | undefined
  /** 1-based coordinates in a table, grid or tree grid. */
  readonly rowIndex?: number | undefined
  readonly colIndex?: number | undefined
  readonly rowSpan?: number | undefined
  readonly colSpan?: number | undefined
  /** The shortcut that does what this control does, as the platform writes it (`"Ctrl+S"`). */
  readonly keyShortcuts?: string | undefined
  /** Actions assistive technology offers on it, reported by the `action` event. */
  readonly actions?: ReadonlyArray<string | { readonly name: string; readonly label?: string | undefined }> | undefined
  /** Keeps its text out of a web page's selection. */
  readonly unselectable?: boolean | undefined
  /** The URL a link goes to, for its menu and assistive technology. */
  readonly href?: string | undefined
  readonly helpSide?: "top" | "bottom" | "left" | "right" | undefined
  /** Keeps the tooltip shown. */
  readonly helpOpen?: boolean | undefined
  /** Seconds the pointer rests before the tooltip shows. */
  readonly helpDelay?: number | undefined
  /** Keycaps after the tooltip's text: `"mod"` (Command or Ctrl), `"shift"`, `"alt"`, `"ctrl"` or a key. */
  readonly helpKeys?: ReadonlyArray<string> | undefined
  /** The id of the element inside (or elsewhere) the tooltip points at. */
  readonly helpAnchor?: string | undefined
  /** Shows `help` only while the text is cut short. */
  readonly helpWhenTruncated?: boolean | undefined
  /** The order Tab visits it in, before elements without one. */
  readonly tabIndex?: number | undefined
  /** Focusable from the keyboard only; a press leaves focus where it is. */
  readonly keyboardFocusOnly?: boolean | undefined
  /**
   * On a `focusGroup` or one of its items: `true` makes arrow keys, Home, End and type-select
   * press the item they focus, so selection follows focus (a source list). Tabs and radios do it
   * unless set; `false` stops it even for them, so Return or Space activates the focused tab
   * (WAI-ARIA manual activation).
   */
  readonly focusFollows?: boolean | undefined
  /**
   * The control F6 focuses when it cycles into the landmark (`main`, `navigation`, a labelled
   * `region`, ...) around it, unless focus was inside it before; on a `focusGroup`, its Tab stop.
   */
  readonly landmarkEntry?: boolean | undefined
  /** The ring keyboard focus draws, or `false` for none; `always` draws it on pointer focus too. */
  readonly focusRing?: false | (Ring & { readonly always?: boolean | undefined }) | undefined
  /**
   * A ring while focus is anywhere inside; `visible` only for keyboard focus, `flat` drops
   * shadows and hover, `except` names elements whose focus draws none.
   */
  readonly focusWithinRing?:
    | (Ring & {
      readonly visible?: boolean | undefined
      readonly flat?: boolean | undefined
      readonly always?: boolean | undefined
      readonly except?: string | ReadonlyArray<string> | undefined
    })
    | undefined
  readonly focusFill?: Color | undefined
  readonly focusBorder?: Color | undefined
  /** A menu or list row's highlight, shared by keyboard focus and the pointer. */
  readonly focusHighlight?: Color | undefined
  /** Return in a field inside its window presses it. */
  readonly defaultButton?: boolean | undefined
  readonly pressOnReturn?: boolean | undefined
  /** The id of the trigger focus returns to when this element goes away. */
  readonly focusReturn?: string | undefined
  /** A press on it leaves the focused field focused. */
  readonly preserveFocus?: boolean | undefined
  /** Scrolls its selected child into view. */
  readonly revealSelected?: boolean | undefined
  readonly pressFocusesBelow?: boolean | undefined
  readonly hoverPassesBelow?: boolean | undefined
  /** Presses as the pointer goes down rather than up. */
  readonly pressOnDown?: boolean | undefined
  /** Points the pointer moves before a drag starts. */
  readonly dragThreshold?: number | undefined
  /** The axis a touch drag claims, leaving the other to scrolling. */
  readonly dragAxis?: "x" | "y" | undefined
  /** `keydown` hears keys before the focused element inside it. */
  readonly keyCapture?: boolean | undefined
  /** An open popup's keys: `keydown` hears them first while focus stays outside it (on a combobox's field). */
  readonly keyLayer?: boolean | undefined
  /** Drawn mirrored in a right-to-left layout, as a back arrow is. */
  readonly mirrorInRtl?: boolean | undefined
  /** One curve, or `[enter, exit]`. */
  readonly hoverTransition?: Curve | readonly [Curve, Curve] | undefined
  /** One curve, or `[down, up]`. */
  readonly pressTransition?: Curve | readonly [Curve, Curve] | undefined
  /** `true` springs scale changes with a bounce, or the bounce of a half-second spring (0 to 1). */
  readonly bounce?: boolean | number | undefined
  /**
   * A motion loop: `"spin:<secs>"`, `"slide:<secs>:<dx>:<dy>"`, `"blink:<secs>:<low>"` or
   * `"pulse:<secs>:<low>:<high>"`. Reduced motion stops it, unless it ends in `":essential"`
   * because it shows that work is going on. On a `video` or `audio`, `true` loops playback.
   */
  readonly loop?: string | boolean | undefined
  readonly loopTimes?: number | undefined
  /** Flies from the element with the same `matched` id that leaves as this one comes. */
  readonly matched?: string | undefined
  readonly matchedCrop?: boolean | undefined
  /** Seconds before its entrance starts. */
  readonly enterDelay?: number | undefined
  /** Lands changes at once. */
  readonly instant?: boolean | undefined
  /** `"<secs>[:<bounce>]"`: the spring its layout changes move on. */
  readonly spring?: string | undefined
  /** `[x, y]` points it draws moved by, without moving in layout. */
  readonly offset?: readonly [number, number] | undefined
  readonly timeScale?: number | undefined
  /** How children leave when removed, whatever they last asked: a transition such as `"fade"`. */
  readonly childExit?: Transition | undefined
  /** Curves for each channel. */
  readonly motion?: Motion | undefined
  readonly selectionGroup?: boolean | undefined
  /** `false` turns text selection off inside. */
  readonly selectionEnabled?: boolean | undefined
  readonly selectionColor?: Color | undefined
  readonly caretColor?: Color | undefined
  readonly caretBlink?: boolean | undefined
  /**
   * The caret of a field, or of selectable text browsed with the keyboard, inside: its width,
   * the inset at its ends and its corner radius in points, and `pulse`, a full cycle in
   * milliseconds of a caret that fades instead of blinking.
   */
  readonly caretStyle?: CaretStyle | undefined
  /**
   * Files a drag starting on this element carries out to other apps (`dragout` tells how it
   * ended): paths, or files made where they are dropped.
   */
  readonly dragFiles?: ReadonlyArray<string | DragFile> | undefined
  /**
   * A web link a drag starting on this element carries out, in the system's link format (a
   * browser opens it, a mail app makes a link of it), with or without `dragFiles`. A file or
   * script URL is left out.
   */
  readonly dragUrl?: string | DragLink | undefined
  /**
   * Keyframes of its opacity, scale, translate and rotation on the render clock. A finished one
   * replays under a new `id`; it replaces a `loop`.
   */
  readonly sequence?: Sequence<Beat> | undefined
  /** Keyframes of its first `shadow`. */
  readonly shadowSequence?: Sequence<ShadowBeat> | undefined
  /** A `matched` flight stays in its container: a selection pill sliding behind its labels. */
  readonly matchedInPlace?: boolean | undefined
  /** When an animated change resizes it, what it holds lays out once at the width it lands at. */
  readonly holdLandingWidth?: boolean | undefined
  /** Its width springs a little faster than its place when it resizes or travels. */
  readonly widthLeads?: boolean | undefined
  /** `[lead, trail]` springs (`"<secs>[:<bounce>]"`) its leading and trailing edges travel on. */
  readonly lead?: readonly [string, string] | undefined
  /** Rides the bottom of the growing row around it, at least this many points below its top. */
  readonly rideBottom?: number | undefined
  /** A `hoverGroup` the pointer lights, but not keyboard focus inside it. */
  readonly hoverGroupPointer?: boolean | undefined
  /** Its `groupOpacity` and `hoverGroupColor` also show while focus is in the ancestor with this id. */
  readonly groupFocusWithin?: string | undefined
  /** Its own curves for `groupOpacity` and `hoverGroupColor`: one, or `[enter, exit]`. */
  readonly groupTransition?: Curve | readonly [Curve, Curve] | undefined
  /** The hover curves of everything inside without its own `hoverTransition`. */
  readonly hoverTransitionWithin?: Curve | readonly [Curve, Curve] | undefined
  /** `hover` reports the pointer crossing its bounds while a button is held, too. */
  readonly hoverTracksBounds?: boolean | undefined
  /** On a `modal`: `false` keeps a press outside from dismissing it. */
  readonly modalClickOutside?: boolean | undefined
  /** On a `modal`: a wheel outside dismisses it and then scrolls what is under it. */
  readonly modalWheelOutside?: boolean | undefined
  /** On a `modal`: a right-click outside dismisses it and then reaches what is under it. */
  readonly modalSecondaryRepost?: boolean | undefined
  /** On a `modal`: only the element with this id (around it or its anchor) goes inert, not the window. */
  readonly modalScope?: string | undefined
  /** A wheel over this scrim runs its `press` and then scrolls what is under it once it closes. */
  readonly wheelDismissBelow?: boolean | undefined
  /** `[left, top, right, bottom]`: as `clipFade`, on straight ramps. */
  readonly clipFadeLinear?: readonly [number, number, number, number] | undefined
  /** Its border takes room in layout, as a CSS border does. */
  readonly borderLayout?: boolean | undefined
  /** More tooltip rows after `help`'s, each with its own keycaps. */
  readonly helpRows?: ReadonlyArray<string | { readonly text: string; readonly keys?: ReadonlyArray<string> | undefined }> | undefined
  /** Arrow keys move a caret through the selectable text inside, as a browser's caret browsing. */
  readonly caretBrowsing?: boolean | undefined
  /** Keeps where left-to-right layout puts it inside a right-to-left parent. */
  readonly unmirrored?: boolean | undefined
  /**
   * A row of a vertical `virtual` list (a growth stack) that arrives complete, as a sent message:
   * its height glides on the stack's spring alone. `streaming` marks one still arriving.
   */
  readonly arrivesWhole?: boolean | undefined
  /** A growth row that folds open and shut on this spring (`"<secs>[:<bounce>]"`) of its own. */
  readonly foldGlide?: string | undefined
  /** How deep, in points, a `foldGlide` row's moving edge feathers. */
  readonly foldFeather?: number | undefined
  /** The face of a growth row: rows with the same face hold the seam between them through a reorder. */
  readonly rowFace?: string | undefined
  /** Rounds each row's height to a whole point, as a browser's virtualizer measures rows. */
  readonly wholeRows?: boolean | undefined
  /** Where `intersection` measures against, the margin around it and the fractions that report. */
  readonly intersection?: IntersectionSpec | undefined
  /** A wheel over it scrolls what is under it, though it takes the pointer. */
  readonly wheelPassesBelow?: boolean | undefined
  /** Points an anchored element keeps from the window's (or `anchorBoundary`'s) edges (8 by default). */
  readonly anchorMargin?: number | undefined
  /** Degrees its box leans, the top to the right when positive, as CSS `skewX` with the sign turned. */
  readonly slant?: number | undefined
  /** Replaces the fill while its hover group is hovered. */
  readonly hoverGroupFill?: Color | undefined
  readonly hoverGroupBorder?: Color | undefined
  /** The curve children leave on (`childExit`). */
  readonly childExitMotion?: Curve | undefined
  /** In a caret browsing `selectionGroup`, Tab stops on each selectable text inside. */
  readonly caretRowStops?: boolean | undefined
  /** Stays a Tab stop when the system's keyboard navigation leaves out controls (macOS). */
  readonly tabAlways?: boolean | undefined
  /** A press focuses it, inside a window that focuses from the keyboard only. */
  readonly focusOnPress?: boolean | undefined
  /** On macOS, Ctrl and a primary click is a press with `ctrl`, not a context menu. */
  readonly controlClickPresses?: boolean | undefined
  /** Keeps the window's disabled cursor off it while disabled. */
  readonly noDisabledCursor?: boolean | undefined
  /** A double-click on a word inside selects the space after it too, as Windows does (`false`: never). */
  readonly trailingSpaceOnDoubleClick?: boolean | undefined
  /** Assistive technology sees it as a viewport: what lies outside it keeps no bounds. */
  readonly a11yClip?: boolean | undefined
  /** `[offset, min, max]`: the vertical scroll it reports to assistive technology, in points. */
  readonly a11yScrollY?: readonly [number, number, number] | undefined
  /** Reports a tab, option or row as selected, without `selected`'s looks. */
  readonly a11ySelected?: boolean | undefined
  /** Assistive technology's focus is here, wherever keyboard focus is. */
  readonly a11yFocused?: boolean | undefined
  /** Reported as modal, without trapping input as `modal` does. */
  readonly a11yModal?: boolean | undefined
  /** Leaves its bounds out of the accessibility tree; what it holds keeps theirs. */
  readonly a11yOmitBounds?: boolean | undefined
  /** `drop` also hears text dragged onto it, as `{ paths: [], text }`. */
  readonly dropText?: boolean | undefined
  /** Seconds a press is held before `longpress` (0 or left out: the system's, half a second). */
  readonly longPressDelay?: number | undefined
  /** `longpress` goes on as a drag once held: `down`, `move` and `up` phases with `drag`'s fields. */
  readonly longPressDrag?: boolean | undefined
  /** Points the pointer moves before a press turns into a drag or a selection. */
  readonly clickSlop?: number | undefined
  /**
   * What a keymap binding's `when` (`RuneKeymap`) reads while focus is inside: a tag, tags, or
   * `{ key: value }`, where `true` sets a tag and `false` unsets one set around it.
   */
  readonly keyContext?: string | ReadonlyArray<string> | { readonly [key: string]: string | boolean } | undefined
  /** The keymap actions it takes while focus is inside: `action` hears them, with `keymap: true`. */
  readonly keyActions?: ReadonlyArray<string> | undefined
  /** Seconds before its exit starts. */
  readonly exitDelay?: number | undefined
  /** The curves its opacity comes in and leaves on: one, or `[enter, exit]`. */
  readonly transitionOpacityMotion?: Curve | readonly [Curve, Curve] | undefined
  /** The curve the opacity of children leaving fades on. */
  readonly childExitOpacityMotion?: Curve | undefined
  /** On a scroll view, as CSS `scroll-snap-type`: `"none"`, or an axis and `mandatory` or `proximity` (the default). */
  readonly scrollSnap?: ScrollSnap | undefined
  /** What a scroll past its end does: one behavior, or `[x, y]`. */
  readonly overscroll?: Overscroll | readonly [Overscroll, Overscroll] | undefined
  /** Where a child of a snapping view comes to rest in it: one alignment, or `[x, y]`. */
  readonly scrollSnapAlign?: SnapAlign | readonly [SnapAlign, SnapAlign] | undefined
  /** `"always"`: a fling or a page scroll stops at this child rather than pass over it. */
  readonly scrollSnapStop?: "normal" | "always" | undefined
  /** Room a snapping view keeps at its edges: points, or `[top, right, bottom, left]`. */
  readonly scrollPadding?: number | readonly [number, number, number, number] | undefined
  /** Grows a snap child's area (shrinks it when negative): points, or `[top, right, bottom, left]`. */
  readonly scrollSnapMargin?: number | readonly [number, number, number, number] | undefined
  /**
   * On a `stickBottom` view: stops following its end before the element with this id scrolls
   * past the top, leaving it `offset` points below it.
   */
  readonly stickBottomStopAt?: string | { readonly id: string; readonly offset?: number | undefined } | undefined
  /** Selected text inside keeps what it showed until the selection ends, however its value changes. */
  readonly freezeWhileSelected?: boolean | undefined
  /** Children whose `portal` names it draw here, out of the clipping around where they are. */
  readonly overlayTarget?: string | undefined
  /** Draws in the `overlayTarget` it names, still its parent's for focus, Escape and lifetime. */
  readonly portal?: string | undefined
  /** Its place in the order Escape dismisses in: a band, or a rank (higher goes first). */
  readonly escapeBand?: "default" | "modal" | "popover" | "tooltip" | number | undefined
}

/** `scroll-snap-type`: `"none"`, or an axis with `mandatory` or `proximity`. */
export type ScrollSnap = "none" | "x" | "y" | "both" | `${"x" | "y" | "both"} ${"mandatory" | "proximity"}`

export type SnapAlign = "none" | "start" | "center" | "end"

/** A file a drag carries out, written where it is dropped: its name, contents and MIME type. */
export interface DragFile {
  readonly name: string
  readonly bytes: Uint8Array
  readonly mime?: string | undefined
}

/** A link a drag carries out, with the name apps show for it (macOS keeps it). */
export interface DragLink {
  readonly url: string
  readonly title?: string | undefined
}

/**
 * What `intersection` reports against, as an `IntersectionObserver` takes it: the ancestor with
 * id `root` (the window when left out), grown by `margin` points (one, or `[top, right, bottom,
 * left]`), and the visible fractions (0 to 1, 32 at most) whose crossing reports.
 */
export interface IntersectionSpec {
  readonly root?: string | undefined
  readonly margin?: number | readonly [number, number, number, number] | undefined
  readonly thresholds?: number | ReadonlyArray<number> | undefined
}

/** A CSS easing name, or a cubic Bézier `[x1, y1, x2, y2]`. */
export type Easing = "linear" | "ease" | "ease-in" | "ease-out" | "ease-in-out" | readonly [number, number, number, number]

/** A pose `at` seconds into a `sequence`, reached on `easing` (`ease-in-out` by default). */
export interface Beat {
  readonly at: number
  readonly opacity?: number | undefined
  readonly scale?: number | undefined
  /** `[x, y]` points from where layout put it. */
  readonly translate?: readonly [number, number] | undefined
  /** Degrees, clockwise. */
  readonly rotate?: number | undefined
  readonly easing?: Easing | undefined
}

/** A shadow `at` seconds into a `shadowSequence`; `alpha` multiplies the shadow's own. */
export interface ShadowBeat {
  readonly at: number
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly blur?: number | undefined
  readonly spread?: number | undefined
  readonly alpha?: number | undefined
  readonly easing?: Easing | undefined
}

/**
 * Keyframes: 2 to 64 beats, the first at 0. `hold` keeps the last pose (the default),
 * `release` goes back to the element's own, `repeat` loops.
 */
export interface Sequence<B> {
  readonly beats: ReadonlyArray<B>
  /** Seconds before it starts. */
  readonly delay?: number | undefined
  readonly mode?: "hold" | "release" | "repeat" | undefined
  /** Samples per second; every frame when left out. */
  readonly fps?: number | undefined
}

/** How a scroll view's edges fade with what is hidden under them. */
export interface ScrollFade {
  readonly width: number
  /** As wide as what is hidden, up to `width`, on a straight ramp. */
  readonly feather?: boolean | undefined
  /** Points hidden at which the fade is full (15 by default). */
  readonly fullAt?: number | undefined
  readonly linear?: boolean | undefined
  /** Only the end the content runs on past follows the scroll. */
  readonly endOnly?: boolean | undefined
  /** The top fade starts under the header stuck there. */
  readonly belowSticky?: boolean | undefined
  /** Also blurs what scrolls under the fade, up to this many points at the edge. */
  readonly blur?: number | undefined
  /** The bottom (or right) edge's own fade. */
  readonly end?:
    | {
      readonly width: number
      readonly fullAt?: number | undefined
      readonly linear?: boolean | undefined
      readonly blur?: number | undefined
    }
    | undefined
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
  /** A see-through window. */
  readonly transparent?: boolean | undefined
  /** The system material behind the content (Windows 11: Mica and Acrylic; macOS: blur). */
  readonly backdrop?: "none" | "mica" | "micaAlt" | "acrylic" | "blur" | undefined
  readonly colorScheme?: "system" | "light" | "dark" | undefined
  /** Keeps the display awake while the window shows. */
  readonly keepAwake?: boolean | undefined
  /** Width to height kept while the person resizes it. */
  readonly aspectRatio?: readonly [number, number] | null | undefined
  /** Leaves the window out of screenshots and screen sharing (macOS, Windows). */
  readonly excludeFromCapture?: boolean | undefined
  /** Lets clicks through to what is behind the window. */
  readonly clickThrough?: boolean | undefined
  /** The file the window shows, as its title bar's proxy icon (macOS). */
  readonly representedFile?: string | null | undefined
  /** Unsaved changes: the dot in the close button (macOS). */
  readonly documentEdited?: boolean | undefined
  /** Leaves the window off the taskbar (Windows); set at open only. */
  readonly skipTaskbar?: boolean | undefined
  /** Windows that share it can be tabs of one window (macOS); set at open only. */
  readonly tabbingIdentifier?: string | undefined
  /**
   * Whether it opens as a tab (macOS): `preferred` always, `disallowed` never, `automatic` as the
   * person's settings say; set at open only.
   */
  readonly tabbingMode?: "automatic" | "preferred" | "disallowed" | undefined
  /** Moves and sizes the whole frame, title bar and borders included, in desktop points (Wayland keeps its own place). */
  readonly outerFrame?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined
  /** Holds every animated image in the window on its current frame; resuming continues from there. */
  readonly pauseAnimatedImages?: boolean | undefined
  /** Presses don't focus controls other than text fields; Tab, `focus` and assistive technology still do. */
  readonly keyboardFocusOnly?: boolean | undefined
  /** When the focused control goes away or is disabled, focus ends instead of moving to a neighbour. */
  readonly noFocusRescue?: boolean | undefined
  /** The cursor over disabled controls. */
  readonly disabledCursor?: CursorName | null | undefined
  /**
   * The whole window's opacity, 0 to 1, moving on `spring` (macOS, Windows). At 0 clicks pass
   * through it. Linux, phones and the web ignore it.
   */
  readonly opacity?: number | undefined
  /**
   * Moves and sizes the content, in desktop points, on `spring`; the move ends with a
   * `framelanded` window event. macOS animates it; Windows and Linux land it at once, and on
   * Wayland the compositor keeps the position.
   */
  readonly frame?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined
  /**
   * What `opacity` and `frame` changes move on: `"<seconds>"` or `"<seconds>:<bounce>"` (bounce
   * from -1 to 1), or `"instant"`. Rune's default spring without it; Reduce Motion lands them at
   * once.
   */
  readonly spring?: string | undefined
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
  /** Guesses at item sizes by index, which stand until Rune measures the item. */
  readonly estimates?: ReadonlyArray<number> | undefined
  /**
   * Wraps the items into rows of tiles. `horizontal`, `columns`, `sizes` and `estimates` then do
   * nothing, nor does `count` when the grid has `sections`.
   */
  readonly grid?: VirtualGrid | undefined
}

/**
 * Tiles of `cell` size, as many to a row as fit (or `cols`). `fullRows` items span the row. With
 * `sections`, the items are each section's header (spanning the row) then its tiles, in order.
 */
export interface VirtualGrid {
  /** `[width, height]` of a tile; the height is an estimate until Rune measures the row. */
  readonly cell: readonly [number, number]
  readonly cols?: number | undefined
  readonly fullRows?: ReadonlyArray<number> | undefined
  readonly sections?: ReadonlyArray<VirtualGridSection> | undefined
}

export interface VirtualGridSection {
  /** Tiles after its header. */
  readonly count: number
  /** The header's height until Rune measures it (the tile height when left out). */
  readonly headerHeight?: number | undefined
  /** Pins the header at the top while its tiles scroll under it. */
  readonly sticky?: boolean | undefined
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
  /**
   * Cuts it short with "…" at its end, middle or start; `{ tail, ellipsis }` cuts the middle,
   * keeping `tail` characters at the end, with an ellipsis of its own.
   */
  readonly truncate?:
    | boolean
    | "end"
    | "middle"
    | "start"
    | { readonly tail: number; readonly ellipsis?: string | undefined }
    | undefined
  /** One line, faded out at its end when it overflows; a number is the fade's width in em. */
  readonly truncateFade?: boolean | number | undefined
  readonly maxLines?: number | undefined
  readonly selectable?: boolean | undefined
  /** `justify` spreads lines but the last; `justify-fit` picks every break of a paragraph together. */
  readonly textAlign?: "start" | "center" | "end" | "justify" | "justify-fit" | undefined
  /** Where the lines sit in a taller box. */
  readonly alignY?: "start" | "center" | "end" | undefined
  /** Draws it in capitals or lower case, keeping the authored text. */
  readonly textCase?: "upper" | "lower" | undefined
  /** The first line's indent, in points. */
  readonly indent?: number | undefined
  /** Every line but the first is indented this much. */
  readonly hangingIndent?: number | undefined
  readonly textStroke?: { readonly width: number; readonly color: Color } | undefined
  readonly textShadow?: TextShadow | ReadonlyArray<TextShadow> | undefined
  /** The glyphs painted with a gradient at `angle`. */
  readonly textGradient?: Stops | undefined
  /** Lays out each line on its own, so long texts reshape only what changed. */
  readonly byLine?: boolean | undefined
  /** Lays each paragraph out in its own direction. */
  readonly dirByParagraph?: boolean | undefined
  /** Ranges painted behind the text, in UTF-16 code units. */
  readonly highlights?: ReadonlyArray<Highlight> | undefined
  /** Marks every match of a string, ignoring ASCII case. */
  readonly highlightText?: string | { readonly text: string; readonly color?: Color | undefined; readonly fg?: Color | undefined } | undefined
  /** CSS OpenType features, such as `"'ss01' 1"`. */
  readonly features?: string | undefined
  /** Tabular figures. */
  readonly tabular?: boolean | undefined
  /** CSS OpenType variations, such as `"'wght' 550"`. */
  readonly variations?: string | undefined
  /** `"sans"`, `"mono"`, `"system-mono"`, a family name or a CSS family list. */
  readonly family?: string | undefined
  readonly opticalSize?: number | undefined
  readonly underline?: Line | undefined
  readonly strike?: Line | undefined
  readonly overline?: Line | undefined
  /** Rounds its height to whole device pixels. */
  readonly roundedLines?: boolean | undefined
  /** Every line but the first is indented by this many characters of its font. */
  readonly hangingIndentChars?: number | undefined
  /**
   * By source line (split at `\n`): where its first line and its wrapped lines start, in points
   * from the start edge, and `nowrap` for a line that runs on instead of wrapping. `null` leaves
   * a line as it is.
   */
  readonly lineLayouts?: ReadonlyArray<LineLayout | null> | undefined
  /** The pointer over its links while it is `selectable` (the hand unless this says). */
  readonly linkCursor?: CursorName | undefined
  /** `false` turns off the Open Link and Copy Link menu of its links. */
  readonly linkMenu?: boolean | undefined
  /** How its selection paints: Chromium's, or a highlight and ink, active and inactive. */
  readonly selectionStyle?: SelectionStyle | undefined
  /** Lays it out strictly left to right in logical order, ignoring bidirectional reordering. */
  readonly textByteOrder?: boolean | undefined
  /** Flows it into columns: a count (1 to 16), or `{ count, gap }` with the gap in points (16). */
  readonly textColumns?: number | { readonly count: number; readonly gap?: number | undefined } | undefined
  /**
   * How spans of other sizes share its lines: `relative` (the default) scales their line height
   * with their size, `absolute` keeps one height on a shared baseline, `font-metrics` takes each
   * font's own metrics, `top-aligned` sets them against the line's top.
   */
  readonly lineHeightMode?: "relative" | "absolute" | "font-metrics" | "top-aligned" | undefined
  /** Columns a tab advances in monospaced text. */
  readonly tabSize?: number | undefined
  readonly doubleUnderline?: Line | undefined
  readonly doubleStrike?: Line | undefined
  /** Dotted, dashed, wavy or double lines, with their own colour, thickness and offset. */
  readonly textDecoration?: TextDecoration | ReadonlyArray<TextDecoration> | undefined
}

export type SelectionStyle =
  | "chromium"
  | {
    readonly highlight: Color
    readonly ink?: Color | undefined
    /** The highlight while the window is inactive. */
    readonly inactive?: Color | undefined
    readonly inactiveInk?: Color | undefined
  }

export interface TextShadow {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly blur?: number | undefined
  readonly color?: Color | undefined
}

export interface Highlight {
  readonly start: number
  readonly end: number
  readonly color?: Color | undefined
  readonly fg?: Color | undefined
  readonly radius?: number | undefined
}

/** A span styles its range of the text it is in; with `href` or a `press` handler it is a link. */
export interface SpanStyle extends TextStyle {
  /** Padding of its `fill` behind the text. */
  readonly pad?: number | undefined
  /** On a span: a ring of this colour around its range (`outlineWidth` wide), and `noWrap` keeps it on one line. */
  readonly outline?: Color | undefined
  /** Draws its range as one chip, as a field draws a pill: `fill` behind, `color` for the label. */
  readonly pillStyle?: { readonly fill?: Color | undefined; readonly color?: Color | undefined } | undefined
  /** Points its range rises (negative) or sinks from the baseline, without changing line height. */
  readonly baselineOffset?: number | undefined
  /** What assistive technology reads for its range instead of the text. */
  readonly a11yText?: string | undefined
  /** Draws its range as bullets, keeping the text for copying and assistive technology. */
  readonly conceal?: boolean | undefined
  /** Draws this instead of its range, keeping the text for copying. */
  readonly replaceWith?: string | undefined
}

export interface ScrollStyle extends Style {
  /** Scrolls horizontally; on `scroll`, both ways. */
  readonly scrollX?: boolean | undefined
  readonly stickBottom?: boolean | undefined
  /**
   * How far from the bottom counts as far for `farfrombottom`: more than the view's height and
   * at least `min` points, or the height of the ancestor with id `frame`; `{ gap }` is a fixed
   * distance from the end, whatever the view's height.
   */
  readonly farFromBottom?:
    | number
    | { readonly min: number; readonly frame?: string | undefined }
    | { readonly gap: number }
    | undefined
  /** A plain mouse wheel scrolls a horizontal view along its items. */
  readonly scrollXWheel?: boolean | undefined
  /** Keeps the share scrolled through when the view's width changes. */
  readonly scrollResizeProportion?: boolean | undefined
}

export interface InputStyle extends TextStyle {
  readonly placeholder?: string | undefined
  readonly placeholderColor?: Color | undefined
  readonly secure?: boolean | undefined
  /** Shows a secure field's characters, keeping its other protections. */
  readonly revealed?: boolean | undefined
  /**
   * The most characters it takes; `unit: "utf16"` counts UTF-16 code units as the web does, and
   * `userOnly` limits typing and pasting while values the app sets stay whole.
   */
  readonly maxLength?:
    | number
    | { readonly max: number; readonly unit?: "chars" | "utf16" | undefined; readonly userOnly?: boolean | undefined }
    | undefined
  /** `false` turns off the field's Cut, Copy and Paste menu. */
  readonly fieldMenu?: boolean | undefined
  /** Underlines misspelled words; the field's menu offers suggestions. */
  readonly spellcheck?: boolean | undefined
  /** `[start, end]` ranges (UTF-16 code units) spellcheck leaves alone, such as code or names. */
  readonly spellcheckSkip?: ReadonlyArray<readonly [number, number]> | undefined
  /** The software keyboard it asks for. */
  readonly inputMode?: "text" | "email" | "url" | "search" | "numeric" | "decimal" | "tel" | "none" | undefined
  /** What the platform may fill it with. */
  readonly autofill?:
    | "off" | "username" | "email" | "current-password" | "new-password" | "one-time-code" | "name"
    | "given-name" | "family-name" | "organization" | "tel" | "url" | "street-address" | "postal-code"
    | undefined
  /** Selects `[start, end]` (UTF-16 code units, as `selectionStart`) when it changes. */
  readonly selection?: readonly [number, number] | undefined
  /** On macOS, Home and End go to the line's ends rather than the text's. */
  readonly lineHomeEnd?: boolean | undefined
  /** Scrolls the views around it to show the caret when it takes focus. */
  readonly revealCaretOnFocus?: boolean | undefined
  /** `[start, end]` ranges (UTF-16 code units) its lines never break inside. */
  readonly noWrapRanges?: ReadonlyArray<readonly [number, number]> | undefined
  /** Lets layout that depends on it move when its text changes. */
  readonly animateEditLayout?: boolean | undefined
  /** Selects all its text when it takes focus from the keyboard or the app; a click places the caret. */
  readonly selectAllOnFocus?: boolean | undefined
}

export interface TextareaStyle extends InputStyle {
  /** Lines tall at least. */
  readonly minRows?: number | undefined
  /** Grows with its text up to this many lines, then scrolls. */
  readonly maxRows?: number | undefined
  /**
   * What Return does, with `submit` heard: `true` breaks the line and the primary modifier with
   * Return (Cmd on Apple platforms, Ctrl elsewhere) submits; `false` submits and Shift or Option
   * with Return breaks the line. Left out, Return breaks the line and nothing submits.
   */
  readonly returnInsertsNewline?: boolean | undefined
}

/** How a caret looks: in points, and `pulse`, a full fade in milliseconds instead of a blink. */
export interface CaretStyle {
  readonly width?: number | undefined
  readonly inset?: number | undefined
  readonly radius?: number | undefined
  readonly pulse?: number | undefined
}

/** Where a source line of a text starts: its first line and its wrapped lines, in points. */
export interface LineLayout {
  readonly firstLineX?: number | undefined
  readonly wrapX?: number | undefined
  /** Runs on past the edge instead of wrapping. */
  readonly nowrap?: boolean | undefined
}

export interface ImageStyle extends Style {
  /** A URL, a file path or the encoded bytes (PNG, JPEG, GIF, WebP, BMP, ICO or SVG). */
  readonly src?: string | Uint8Array | undefined
  /** `contain` letterboxes, `cover` crops, `fill` (the default) stretches. */
  readonly fit?: "contain" | "cover" | "fill" | undefined
  /** Multiplies the picture by this colour. */
  readonly tint?: Color | undefined
  /** `nearest` keeps pixels crisp when scaled. */
  readonly imageFilter?: "linear" | "nearest" | undefined
  /** Repeats the picture from the top-left, each copy `[width, height]` points. */
  readonly tile?: readonly [number, number] | undefined
  /** One copy at `rect` (points from the top-left); `mode` fills the rest (`repeat` by default). */
  readonly imageWrap?: {
    readonly rect: readonly [number, number, number, number]
    readonly mode?: "repeat" | "mirror" | "extend" | undefined
  } | undefined
  /** An animated picture plays (the default) or holds its frame. */
  readonly playing?: boolean | undefined
  /** Its playback speed. */
  readonly rate?: number | undefined
}

export interface IconStyle extends Style {
  /**
   * SVG markup: a root `<svg viewBox>` element, or the inner elements of a square box `viewBox`
   * points wide (24 by default). One-colour icons draw in `color`; icons naming their own colours
   * keep them.
   */
  readonly src?: string | Uint8Array | undefined
  /** Points square (16 by default). */
  readonly size?: number | undefined
  readonly viewBox?: number | undefined
  readonly color?: Color | undefined
  /** Scales the strokes of a stroked icon. */
  readonly iconStroke?: number | undefined
  /** Draws every part in `color`, even those naming their own. */
  readonly iconOneColor?: boolean | undefined
  /** Degrees the picture turns inside its box. */
  readonly iconRotation?: number | undefined
}

/** One piece of a `shape`: path data, points or a rect, filled and/or stroked. */
export interface ShapePiece {
  readonly d?: string | undefined
  readonly points?: ReadonlyArray<readonly [number, number]> | undefined
  readonly rect?: readonly [number, number, number, number] | undefined
  readonly radius?: number | undefined
  readonly fill?: Color | undefined
  readonly stroke?: Color | undefined
  readonly width?: number | undefined
  readonly cap?: "round" | "butt" | "square" | undefined
  /** How the stroke turns its corners (round by default). */
  readonly join?: "round" | "miter" | "bevel" | undefined
  /** How far a miter corner may reach, in stroke widths, before it is beveled (4 by default). */
  readonly miterLimit?: number | undefined
  /** `[on, off, ...]` lengths of a dashed stroke, up to 32, as SVG's `stroke-dasharray`. */
  readonly dash?: ReadonlyArray<number> | undefined
  /** How far into the dash pattern the stroke starts. */
  readonly dashOffset?: number | undefined
  readonly rule?: "nonzero" | "evenodd" | undefined
  /** Fills with hard pixel edges, as SVG's `shape-rendering="crispEdges"`. */
  readonly crisp?: boolean | undefined
}

export interface ShapeStyle extends Style {
  /** At most 256 pieces, in the element's points or in `viewBox` units. */
  readonly paths?: ReadonlyArray<ShapePiece> | undefined
  /** `[width, height]` the coordinates span, stretched to the element's size. */
  readonly viewBox?: number | readonly [number, number] | undefined
  /** How far the strokes are drawn (0 to 1), or `[start, end]`. */
  readonly trim?: number | readonly [number, number] | undefined
}

export interface TagStyleMap extends ContentStyleMap {
  readonly view: Style
  readonly row: Style
  readonly col: Style
  readonly scroll: ScrollStyle
  readonly spacer: Style
  readonly text: TextStyle
  readonly span: SpanStyle
  readonly input: InputStyle
  readonly textarea: TextareaStyle
  readonly image: ImageStyle
  readonly icon: IconStyle
  readonly shape: ShapeStyle
  readonly window: WindowStyle
}

export interface PressPayload {
  /** Whether the press brought the window forward, when Rune can tell (`press` only). */
  readonly activation?: "ordinary" | "activating" | "unknown" | undefined
}

export interface HoverPayload {
  readonly inside: boolean
}

export interface FocusPayload {}

/** A link span taking keyboard focus: the rect of its first line, in window points. */
export interface LinkFocusPayload {
  readonly x?: number | undefined
  readonly y?: number | undefined
  readonly width?: number | undefined
  readonly height?: number | undefined
}

export interface BlurPayload {}

export interface MagicTapPayload {}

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
  /** The physical key, as `KeyboardEvent.code` names it, when the platform says. */
  readonly code?: string | undefined
  /** What Rune does with the key unless a handler prevents it: close or minimise the window, a menu item, the window menu. */
  readonly fallback?: "close" | "minimize" | "menu" | "windowMenu" | "other" | undefined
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
  /** The pointer's speed in points per second (a plain `drag`, not a `gesture`). */
  readonly vx?: number | undefined
  readonly vy?: number | undefined
  /** The modifiers held when the drag went down. */
  readonly shift?: boolean | undefined
  readonly ctrl?: boolean | undefined
  readonly alt?: boolean | undefined
  readonly meta?: boolean | undefined
  readonly mod?: boolean | undefined
  /** Seconds on the window's steady clock. */
  readonly time?: number | undefined
  /** On `up`: it ended without a drop (Escape, focus lost, the pointer taken away). */
  readonly cancelled?: boolean | undefined
  /** On `up`: Escape cancelled it. */
  readonly escaped?: boolean | undefined
  readonly pointerType?: PointerType | undefined
  readonly pointerId?: number | undefined
}

/** The device behind a pointer event. */
export type PointerType = "mouse" | "touch" | "pen"

/**
 * A pen's or a finger's readings, when the hardware reports them (never for a mouse): pressure
 * 0 to 1, tilt and twist in degrees, the contact's size in points and the pen's buttons.
 */
export interface PointerTelemetry {
  readonly pointerType: PointerType
  readonly pointerId: number
  readonly pressure?: number | undefined
  readonly tiltX?: number | undefined
  readonly tiltY?: number | undefined
  readonly twist?: number | undefined
  readonly contactWidth?: number | undefined
  readonly contactHeight?: number | undefined
  readonly tangentialPressure?: number | undefined
  readonly eraser?: boolean | undefined
  readonly barrel?: boolean | undefined
}

/**
 * A press held still (`press`), then with `longPressDrag` the drag that follows it (`down`,
 * `move` and `up`, with `drag`'s fields).
 */
export type LongPressPayload =
  | (PointerMovePayload & PointerTelemetry & { readonly phase: "press" })
  | (DragPayload & PointerTelemetry)

/** It is pressed, or no longer is. */
export interface PressingPayload {
  readonly pressing: boolean
}

/**
 * One finger on it: points from its top-left (`x`, `y`, where it started) and in the window,
 * `time` in seconds. Preventing the default of a `started` touch claims the finger until it ends.
 */
export interface TouchPayload extends PointerTelemetry {
  readonly phase: "started" | "moved" | "ended" | "cancelled"
  readonly touchId: number
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly startX: number
  readonly startY: number
  readonly windowX: number
  readonly windowY: number
  readonly time: number
}

/** A curve with `:done=<token>` landed (`finished`) or was cut short. */
export interface AnimCompletePayload {
  readonly token: number
  readonly finished: boolean
}

/** A snapping scroll view came to rest on the child with this id, or off every snap point. */
export interface ScrollSnapPayload {
  readonly id: string | null
}

/**
 * A pinch over it: scale by `1 + delta`, around `x`, `y` from its top-left; `wheel` when it came
 * from Ctrl and the wheel. `smart` is a two-finger double tap (macOS smart magnify), with only
 * where it landed. Preventing its default takes it, a phased pinch until it ends.
 */
export type MagnifyPayload =
  | {
    readonly smart?: false | undefined
    readonly delta: number
    readonly x: number
    readonly y: number
    readonly phase: "began" | "moved" | "ended"
    /** The system took the pinch away (with `ended`). */
    readonly cancelled: boolean
    readonly wheel: boolean
  }
  | { readonly smart: true; readonly x: number; readonly y: number }

/** A two-finger rotation over it: degrees since the last, counterclockwise. Preventing its default takes it. */
export interface RotatePayload {
  readonly degrees: number
  readonly x: number
  readonly y: number
  readonly phase: "began" | "moved" | "ended"
  readonly cancelled: boolean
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
  /** An `image`'s frames: 1 for a still picture. */
  readonly frames?: number | undefined
  /** Seconds one loop of an animated `image` lasts. */
  readonly duration?: number | undefined
}

/** Files dropped on the element from another app, or text on an element with `dropText`. */
export interface DropPayload {
  readonly paths: ReadonlyArray<string>
  readonly text?: string | undefined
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
  /**
   * How far the viewport's start is into `first`, in points (negative while the list starts
   * below it): `scrollToItem` with this `offset` and `start` comes back to the same place.
   */
  readonly firstOffset: number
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

/** The pointer over the element: `x`, `y` from its top-left, `windowX`, `windowY` in the window. */
export interface PointerMovePayload {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly windowX: number
  readonly windowY: number
  /** A button is held. */
  readonly pressing: boolean
  readonly pointerType?: PointerType | undefined
  readonly pointerId?: number | undefined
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
    /** The main window went off screen (minimised, hidden, covered whole) or came back. */
    | { readonly type: "visibility"; readonly visible: boolean }
    /**
     * A `frame` the app asked for landed, where the system put it; `superseded` when a newer
     * one took its place first.
     */
    | {
      readonly type: "framelanded"
      readonly x: number
      readonly y: number
      readonly width: number
      readonly height: number
      readonly superseded: boolean
    }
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
  readonly outcome: "copied" | "moved" | "linked" | "notaccepted" | "escaped" | "cancelled"
}

/** Focus came into the element or what it holds (`inside`), or left them. */
export interface FocusWithinPayload {
  readonly inside: boolean
}

/** A field's selection in UTF-16 code units, and its text unless the field is secure. */
export interface FieldSelectPayload {
  readonly start: number
  readonly end: number
  readonly text?: string | undefined
}

/** What is selected of a selectable text (empty once the selection leaves it). */
export interface TextSelectPayload {
  readonly text: string
}

/** Text pasted into the element; preventing its default keeps it out of a field. */
export interface PastePayload {
  readonly text: string
}

/** A custom accessibility action (`actions`) was asked for, or a keymap's (`keyActions`, with `keymap`). */
export interface ActionPayload {
  readonly name: string
  readonly keymap?: boolean | undefined
}

/** Half of it came on screen, or it left (as an `IntersectionObserver` at 0.5). */
export interface VisiblePayload {
  readonly visible: boolean
}

/** A scroll view shows its bottom, or no longer does: once after its first layout, then on changes. */
export interface AtBottomPayload {
  readonly atBottom: boolean
}

/** A scroll view stands far from its bottom (`farFromBottom`), or came back near it. */
export interface FarFromBottomPayload {
  readonly far: boolean
}

/** It crossed one of `intersection`'s thresholds: rects in window points. */
export interface IntersectionPayload {
  readonly intersecting: boolean
  /** The share of it that shows, 0 to 1. */
  readonly ratio: number
  /** The part of it that shows. */
  readonly rect: Rect
  readonly target: Rect
  readonly root: Rect
}

/** A wheel or trackpad scroll over it, before any scroll view takes it: preventing its default keeps it from them. */
export interface WheelPayload {
  /** Points, positive when the content moves right or down. */
  readonly dx: number
  readonly dy: number
  readonly x: number
  readonly y: number
  readonly phase: "began" | "moved" | "ended"
  /** The system's momentum after the fingers lifted. */
  readonly momentum: boolean
  /** A trackpad or other pixel-precise device. */
  readonly precise: boolean
  /** A mouse wheel's detent. */
  readonly notch: boolean
  readonly touch: boolean
  /** Wheel detents, when the platform counts them. */
  readonly ticks?: number | undefined
  /** The vertical delta before Shift turned it horizontal. */
  readonly unroutedDy?: number | undefined
  /** The platform asks to scroll by pages. */
  readonly page: boolean
  readonly shift: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly meta: boolean
  readonly mod: boolean
  /** The system took the gesture away (with `ended`). */
  readonly cancelled?: boolean | undefined
  /** Seconds on the window's steady clock. */
  readonly time?: number | null | undefined
}

export interface Events {
  readonly press: PressPayload
  readonly doublepress: PressPayload
  readonly middlepress: PressPayload
  readonly hover: HoverPayload
  readonly pointermove: PointerMovePayload
  readonly focus: FocusPayload
  readonly blur: BlurPayload
  readonly focuswithin: FocusWithinPayload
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
  readonly paste: PastePayload
  readonly action: ActionPayload
  /** The text selection changed inside the element. */
  readonly select: TextSelectPayload
  /** A press on a pane or scrim: it stays what its role says, takes no focus and isn't a Tab stop. */
  readonly backgroundpress: PressPayload
  readonly visible: VisiblePayload
  readonly atbottom: AtBottomPayload
  readonly farfrombottom: FarFromBottomPayload
  /** A row of a vertical `virtual` list finished gliding to its height. */
  readonly growthsettled: PressPayload
  /** It crossed a threshold of `intersection`. */
  readonly intersection: IntersectionPayload
  readonly wheel: WheelPayload
  /** A key was let go while it has focus; preventing its default keeps it from what is around. */
  readonly keyup: KeyPayload
  /** A press held still for `longPressDelay`; it presses nothing when let go. */
  readonly longpress: LongPressPayload
  readonly pressing: PressingPayload
  readonly touch: TouchPayload
  readonly animcomplete: AnimCompletePayload
  readonly scrollsnap: ScrollSnapPayload
  readonly magnify: MagnifyPayload
  readonly rotate: RotatePayload
  /**
   * VoiceOver's Magic Tap (a two-finger double tap, iOS) while focus is on it or inside it, for
   * the screen's main action (play or pause, start or stop recording). The innermost element
   * with a handler takes it; with none, it goes to `RuneSystem.onMagicTap`.
   */
  readonly magictap: MagicTapPayload
}

/**
 * A press on a field before it moves its focus, caret or selection: where it landed, around the
 * field (`x`, `y`) and in the window, the caret offset there and the character under it (UTF-16
 * code units, left out on a secure field or past the text), the click count and the modifiers.
 * Preventing its default claims the press, so the field leaves all of them as they were.
 */
export interface InputPressPayload {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly windowX: number
  readonly windowY: number
  readonly offset?: number | undefined
  readonly glyphOffset?: number | undefined
  readonly clicks: number
  readonly touch: boolean
  readonly shift: boolean
  readonly ctrl: boolean
  readonly alt: boolean
  readonly meta: boolean
  readonly mod: boolean
}

export type FieldEvents = Omit<Events, "select"> & {
  readonly input: ValuePayload
  readonly select: FieldSelectPayload
  readonly inputpress: InputPressPayload
}

export type EventsOf<K extends string> = K extends "input" ? FieldEvents & { readonly submit: ValuePayload }
  : K extends "textarea" ? FieldEvents & { readonly submit: ValuePayload }
  : K extends "image" ? Events & { readonly load: LoadPayload }
  : K extends "span" ? {
    readonly press: PressPayload
    readonly hover: HoverPayload
    readonly contextmenu: ContextMenuPayload
    readonly focus: LinkFocusPayload
    readonly blur: BlurPayload
  }
  : K extends "window" ? Events & { readonly window: WindowEventPayload }
  : K extends keyof ContentEvents ? Omit<Events, keyof ContentEvents[K]> & ContentEvents[K]
  : Events

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export type ScrollAlign = "start" | "center" | "end" | "nearest"

/** An element of a form that fails its checks: see `Host.formInvalid`. */
export interface FormInvalid {
  readonly node: RuneNode
  /** The element's `id` and `name` style props, when it has them. */
  readonly id: string | undefined
  readonly name: string | undefined
  /** Where focus goes for it: the element, or the Tab stop inside it; none when nothing there takes focus. */
  readonly target: RuneNode | undefined
  /** Why it fails its constraints; `""` for an element only marked `invalid`. */
  readonly message: string
}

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
  /**
   * Scrolls the virtual list `node` to item `index` (its end for -1), drawn or not; `offset`
   * shifts the item's span that `align` places.
   */
  readonly scrollToItem: (node: RuneNode, index: number, align: ScrollAlign, smooth: boolean, offset?: number) => void
  /** The `[name, value]` entries the form `node` submits, as the browser's `FormData` gathers them. */
  readonly formData: (node: RuneNode) => ReadonlyArray<readonly [string, string]>
  /**
   * The elements of the form `node` that fail its checks, in tree order: with `marked`, the ones
   * marked `invalid`; otherwise the ones a submit refuses, enabled and failing their constraints
   * (a `validationMessage`, or `required` with no value).
   */
  readonly formInvalid: (node: RuneNode, marked: boolean) => ReadonlyArray<FormInvalid>
  /** Asks `node` to scroll, take focus or select (see `RuneCommand.act`). */
  readonly act: (node: RuneNode, act: Act) => void
  /** Asks a host service; answers `{ ok }` or `{ error, message }`. */
  readonly call: (op: CallName, args: unknown) => Promise<unknown>
  /** The key of the window this root draws in: `main`, or a window of its own. */
  readonly window: string
  /** A `RuneContent` call (`seek`, `format`, `find`...), about `node` or none; rejects with why it failed. */
  readonly content: (op: string, node: RuneNode | undefined, args: unknown) => Promise<unknown>
}>()("@effect/ui-rune/Rune/Host") {}

/** What `RuneCommand.act` asks of an element. */
export type Act =
  /** Scrolls the element to the middle of the scroll view around it. */
  | { readonly _tag: "scrollCenter" }
  /** Scrolls a scroll view to its end. */
  | { readonly _tag: "scrollToBottom"; readonly smooth?: boolean | undefined }
  /** Scrolls a scroll view by whole pages, back when negative. */
  | { readonly _tag: "scrollPage"; readonly pages: number }
  /** Stops a scroll view's momentum or scrolling animation. */
  | { readonly _tag: "stopScroll" }
  /** Scrolls the views around the element as little as keeps it on screen. */
  | { readonly _tag: "keepOnScreen" }
  /** Focuses the element, with its ring as from the keyboard when `ring`. */
  | { readonly _tag: "focus"; readonly ring?: boolean | undefined }
  /** Focuses the element once it is drawn, as when it comes in with the same change. */
  | { readonly _tag: "focusWhenShown" }
  /** Selects all of a selectable text. */
  | { readonly _tag: "selectAll" }
  /** Selects `[start, end]` (UTF-16 code units) of a selectable text. */
  | { readonly _tag: "selectText"; readonly start: number; readonly end: number }
  /** Clears the window's text selection. */
  | { readonly _tag: "clearSelection" }
  /** A `stickBottom` view stops following its end, where it stands, until scrolled back to it. */
  | { readonly _tag: "releaseStickBottom" }
  /**
   * Centres the element in the views at or inside the element with id `within` (any in the
   * window when left out), unless it already shows whole.
   */
  | { readonly _tag: "scrollCenterUnlessVisible"; readonly within?: string | undefined; readonly smooth?: boolean | undefined }
  /** From a `wheel` handler: this scroll view takes the wheel gesture, momentum included. */
  | { readonly _tag: "forwardWheel" }
  /** From a `wheel` handler: lets go of the gesture, which goes to what is under the pointer. */
  | { readonly _tag: "releaseWheel" }
  /** Puts the row keyed `key` inside this list `offset` points below its top, as `RuneContent.readAnchor` reads it. */
  | { readonly _tag: "scrollToAnchor"; readonly key: string; readonly offset: number }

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
    return withProps(this, options as Readonly<Record<string, unknown>>)
  }

  focused(focused: boolean): this {
    return this.prop("focused", focused) as any
  }

  value(
    this: VoidElement<Msg, R, E, Node, "input" | "textarea" | "codeEditor" | "richText" | "colorPicker", Options>,
    value: string
  ): this {
    return this.prop("value", value) as any
  }

  placeholder(this: VoidElement<Msg, R, E, Node, "input" | "textarea", Options>, placeholder: string | undefined): this {
    return this.prop("placeholder", placeholder) as any
  }

  /** Selects `[start, end]` of a field (UTF-16 code units) when it changes. */
  selection(this: VoidElement<Msg, R, E, Node, "input" | "textarea", Options>, selection: readonly [number, number] | undefined): this {
    return this.prop("selection", selection) as any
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
    return withElements(this, inputs, vocabulary)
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
    return withChildren(this, inputs)
  }
}

export const layoutTags = ["view", "row", "col", "scroll", "window"] as const
export const textParents = ["text", "span"] as const
export const voidTags = ["input", "textarea", "spacer", "image", "icon", "shape"] as const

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

/**
 * `h.lazy` for a row, a tab or a line: the element `draw` made the last time, while its arguments are
 * the same ones. `h.lazy` itself may give a text, which Rune's containers don't take.
 *
 * The rest of the view goes on with what it already holds, so all that `draw` shows and all that its
 * handlers read must be arguments, and `draw` a function of the module.
 */
export const lazy = <Msg, A extends ReadonlyArray<unknown>, R = never>(
  h: H<Msg>,
  draw: (h: H<Msg>, ...args: A) => View.Element<Msg, R> | View.ElementBuilder<Msg, R, any, any>,
  ...args: A
): View.Element<Msg, R> => (h.lazy as (draw: unknown, ...args: ReadonlyArray<unknown>) => any).call(h, draw, ...args)

export interface Elements extends View.Elements {
  readonly Tags: Tags<this["Msg"]>
  readonly Host: Host
}

export type H<Msg> = View.WithTags<Msg, unknown, Elements>

export const Elements: Elements | undefined = undefined

export const name = "rune"

const makeTags = (): Readonly<Record<string, VoidElement<any, any, any, any, any, any>>> => {
  const out: Record<string, VoidElement<any, any, any, any, any, any>> = {}
  // `LayoutElement` and `TextElement` inherit what it adds.
  quicken(VoidElement)
  for (const tag of [...layoutTags, ...contentLayoutTags]) out[tag] = View.shorthand(lean(new LayoutElement(tag)))
  for (const tag of textParents) out[tag] = View.shorthand(lean(new TextElement(tag)))
  for (const tag of [...voidTags, ...contentVoidTags]) out[tag] = lean(new VoidElement(tag))
  return out
}

export const tags: Readonly<Record<string, VoidElement<any, any, any, any, any, any>>> = makeTags()

export const vocabulary: View.Vocabulary<Elements> = { name, tags, textParents }

export const component: Component.Define<Elements> = Component.withElements(vocabulary)

export const ref = (name: string): Renderer.Ref<RuneNode> => Renderer.ref<RuneNode>(name)
