import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import * as Component from "effect/ui/Component"
import * as Renderer from "effect/ui/Renderer"
import * as Rune from "./Rune.ts"

export interface Found {
  readonly found: boolean
}

type HostShape = Context.Service.Shape<typeof Rune.Host>

const withNode = <A>(
  ref: Renderer.Ref<any>,
  f: (host: HostShape, node: Rune.RuneNode) => A
): Effect.Effect<Option.Option<A>, never, Renderer.Refs | Rune.Host> =>
  Renderer.Refs.use((refs) =>
    Effect.flatMap(refs.lookup(ref), (node) =>
      Option.isNone(node)
        ? Effect.succeed(Option.none())
        : Rune.Host.useSync((host) => Option.some(f(host, node.value as Rune.RuneNode))))
  )

const found = (
  ref: Renderer.Ref<any>,
  f: (host: HostShape, node: Rune.RuneNode) => void
): Effect.Effect<Found, never, Renderer.Refs | Rune.Host> =>
  Effect.map(withNode(ref, f), (done): Found => ({ found: Option.isSome(done) }))

const fire = (f: (host: HostShape) => void) =>
  Rune.Host.useSync((host) => {
    f(host)
    return Component.noop
  })

export const Focus: Command.Factory<{ readonly ref: Renderer.Ref<any> }, Found> = Command.make(
  "RuneCommand.focus",
  { args: { ref: Renderer.Ref } },
  ({ ref }) => found(ref, (host, node) => host.focus(node))
)

export const Blur: Command.Factory<{}, Component.Noop> = Command.make(
  "RuneCommand.blur",
  { args: {} },
  () => fire((host) => host.blur())
)

export const ScrollIntoView: Command.Factory<{ readonly ref: Renderer.Ref<any> }, Found> = Command.make(
  "RuneCommand.scrollIntoView",
  { args: { ref: Renderer.Ref } },
  ({ ref }) => found(ref, (host, node) => host.scrollIntoView(node))
)

export const Measure: Command.Factory<{ readonly ref: Renderer.Ref<any> }, Option.Option<Rune.Rect>> = Command.make(
  "RuneCommand.measure",
  { args: { ref: Renderer.Ref } },
  ({ ref }) =>
    Effect.flatMap(
      withNode(ref, (host, node) => host.measure(node)),
      (pending) =>
        Option.isNone(pending)
          ? Effect.succeed(Option.none<Rune.Rect>())
          : Effect.map(Effect.promise(() => pending.value), Option.fromUndefinedOr)
    )
)

export const WriteClipboard: Command.Factory<{ readonly text: string }, Component.Noop> = Command.make(
  "RuneCommand.writeClipboard",
  { args: { text: Schema.String } },
  ({ text }) => fire((host) => host.writeClipboard(text))
)

/** The clipboard couldn't be read: there is none, or the system or the browser refused. */
export class ClipboardError extends Schema.TaggedError<ClipboardError>()("ClipboardError", {
  message: Schema.String
}) {}

/**
 * Reads the clipboard's text: `Option.none()` when it holds none, a `ClipboardError` when it can't
 * be read. Rune hosts provide it, so issuing it adds no requirement; map both outcomes with
 * `Command.match`, as `readClipboard` does.
 */
export class ReadClipboard extends Command.Service<ReadClipboard>()("RuneCommand.readClipboard", {
  success: Schema.Option(Schema.String),
  error: ClipboardError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneReadClipboard: ReadClipboard
  }
}

/** `ReadClipboard`'s body over the `Rune.Host` a host provides. */
export const readClipboardBody = (): Effect.Effect<Option.Option<string>, ClipboardError, Rune.Host> =>
  Rune.Host.use((host) =>
    Effect.map(
      Effect.tryPromise({
        try: () => host.readClipboard(),
        catch: (cause) => new ClipboardError({ message: cause instanceof Error ? cause.message : String(cause) })
      }),
      (text) => text === "" ? Option.none() : Option.some(text)
    )
  )

export const OpenUrl: Command.Factory<{ readonly url: string }, Component.Noop> = Command.make(
  "RuneCommand.openUrl",
  { args: { url: Schema.String } },
  ({ url }) => fire((host) => host.openUrl(url))
)

export const Announce: Command.Factory<{ readonly text: string; readonly assertive: boolean }, Component.Noop> = Command
  .make(
    "RuneCommand.announce",
    { args: { text: Schema.String, assertive: Schema.Boolean } },
    ({ assertive, text }) => fire((host) => host.announce(text, assertive))
  )

export const SetTitle: Command.Factory<{ readonly title: string }, Component.Noop> = Command.make(
  "RuneCommand.setTitle",
  { args: { title: Schema.String } },
  ({ title }) => fire((host) => host.setTitle(title))
)

export const Quit: Command.Factory<{}, Component.Noop> = Command.make(
  "RuneCommand.quit",
  { args: {} },
  () => fire((host) => host.quit())
)

/** The `[name, value]` entries the form `ref` names submits; none when it isn't drawn. */
export const FormData: Command.Factory<{ readonly ref: Renderer.Ref<any> }, ReadonlyArray<readonly [string, string]>> = Command
  .make(
    "RuneCommand.formData",
    { args: { ref: Renderer.Ref } },
    ({ ref }) => Effect.map(withNode(ref, (host, node) => host.formData(node)), Option.getOrElse(() => []))
  )

export const formData = <Msg>(ref: Renderer.Ref<any>, f: (entries: ReadonlyArray<readonly [string, string]>) => Msg) =>
  Command.map(FormData.make({ ref }), f)

export const focus = <Msg>(ref: Renderer.Ref<any>, f: (result: Found) => Msg) => Command.map(Focus.make({ ref }), f)

export const blur = () => Blur.make({})

export const scrollIntoView = <Msg>(ref: Renderer.Ref<any>, f: (result: Found) => Msg) =>
  Command.map(ScrollIntoView.make({ ref }), f)

export const measure = <Msg>(ref: Renderer.Ref<any>, f: (rect: Option.Option<Rune.Rect>) => Msg) =>
  Command.map(Measure.make({ ref }), f)

export const writeClipboard = (text: string) => WriteClipboard.make({ text })

export const readClipboard = <A, B>(options: {
  readonly onSuccess: (text: Option.Option<string>) => A
  readonly onFailure: (error: ClipboardError) => B
}) => ReadClipboard.make().pipe(Command.match(options))

export const openUrl = (url: string) => OpenUrl.make({ url })

export const announce = (text: string, options?: { readonly assertive?: boolean | undefined }) =>
  Announce.make({ text, assertive: options?.assertive ?? false })

export const setTitle = (title: string) => SetTitle.make({ title })

export const quit = () => Quit.make({})

export const ScrollTo: Command.Factory<
  { readonly ref: Renderer.Ref<any>; readonly x: number; readonly y: number; readonly smooth: boolean },
  Found
> = Command.make(
  "RuneCommand.scrollTo",
  { args: { ref: Renderer.Ref, x: Schema.Number, y: Schema.Number, smooth: Schema.Boolean } },
  ({ ref, smooth, x, y }) => found(ref, (host, node) => host.scrollTo(node, x, y, smooth))
)

const ActSchema = Schema.Union([
  Schema.TaggedStruct("scrollCenter", {}),
  Schema.TaggedStruct("scrollToBottom", { smooth: Schema.optional(Schema.Boolean) }),
  Schema.TaggedStruct("scrollPage", { pages: Schema.Number }),
  Schema.TaggedStruct("stopScroll", {}),
  Schema.TaggedStruct("keepOnScreen", {}),
  Schema.TaggedStruct("focus", { ring: Schema.optional(Schema.Boolean) }),
  Schema.TaggedStruct("focusWhenShown", {}),
  Schema.TaggedStruct("selectAll", {}),
  Schema.TaggedStruct("selectText", { start: Schema.Number, end: Schema.Number }),
  Schema.TaggedStruct("clearSelection", {}),
  Schema.TaggedStruct("releaseStickBottom", {}),
  Schema.TaggedStruct("scrollCenterUnlessVisible", {
    within: Schema.optional(Schema.String),
    smooth: Schema.optional(Schema.Boolean)
  })
])

export const Act: Command.Factory<{ readonly ref: Renderer.Ref<any>; readonly act: Rune.Act }, Found> = Command.make(
  "RuneCommand.act",
  { args: { ref: Renderer.Ref, act: ActSchema } },
  ({ act, ref }) => found(ref, (host, node) => host.act(node, act))
)

/**
 * Asks the element `ref` names to scroll (`scrollCenter`, `scrollCenterUnlessVisible`,
 * `scrollToBottom`, `scrollPage`, `stopScroll`, `keepOnScreen`, `releaseStickBottom`), take focus
 * (`focus` with its ring, `focusWhenShown`) or select its text (`selectAll`, `selectText`,
 * `clearSelection`).
 */
export const act = <Msg>(ref: Renderer.Ref<any>, act: Rune.Act, f: (result: Found) => Msg) =>
  Command.map(Act.make({ ref, act }), f)

/**
 * Scrolls the viewport `ref` names to `x`, `y`, clamped to its content; instant unless `smooth`.
 * An axis given as `NaN` stays where it is, and the other moves instantly.
 */
export const scrollTo = <Msg>(
  ref: Renderer.Ref<any>,
  to: { readonly x: number; readonly y: number; readonly smooth?: boolean | undefined },
  f: (result: Found) => Msg
) => Command.map(ScrollTo.make({ ref, x: to.x, y: to.y, smooth: to.smooth ?? false }), f)

export const ScrollToItem: Command.Factory<
  {
    readonly ref: Renderer.Ref<any>
    readonly index: number
    readonly align: Rune.ScrollAlign
    readonly smooth: boolean
    readonly offset: number
  },
  Found
> = Command.make(
  "RuneCommand.scrollToItem",
  {
    args: {
      ref: Renderer.Ref,
      index: Schema.Number,
      align: Schema.Literals(["start", "center", "end", "nearest"]),
      smooth: Schema.Boolean,
      offset: Schema.Number
    }
  },
  ({ align, index, offset, ref, smooth }) => found(ref, (host, node) => host.scrollToItem(node, index, align, smooth, offset))
)

/**
 * Scrolls the virtual list `ref` names (its `virtual` element) to item `index`, or to its end for
 * -1, whether or not that item is drawn: `nearest` (the default) only as far as it takes to show
 * it whole. `offset`, in points, shifts the item's span that `align` places: with `start` the
 * viewport starts that far into the item, so the `firstOffset` a `rows` event reported for its
 * `first` item returns to the same place. Rune places an offset on vertical lists only.
 */
export const scrollToItem = <Msg>(
  ref: Renderer.Ref<any>,
  to: {
    readonly index: number
    readonly align?: Rune.ScrollAlign | undefined
    readonly smooth?: boolean | undefined
    readonly offset?: number | undefined
  },
  f: (result: Found) => Msg
) =>
  Command.map(
    ScrollToItem.make({ ref, index: to.index, align: to.align ?? "nearest", smooth: to.smooth ?? false, offset: to.offset ?? 0 }),
    f
  )
