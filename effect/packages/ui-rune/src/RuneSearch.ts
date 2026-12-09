import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import type * as Subscription from "effect/ui/Subscription"
import type * as View from "effect/ui/View"
import { listen, register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** Something the system's search (Spotlight) finds and opens in the app. */
export interface Item {
  /** Comes back through `onOpen` when the person opens it. */
  readonly id: string
  readonly title: string
  /** Groups items, to remove them together. */
  readonly domain?: string | undefined
  readonly description?: string | undefined
  readonly keywords?: ReadonlyArray<string> | undefined
  /** A Uniform Type Identifier; `public.content` by default. */
  readonly contentType?: string | undefined
  /** PNG bytes. */
  readonly thumbnail?: Uint8Array | undefined
  readonly thumbnailUrl?: string | undefined
  /** When the system forgets it, in milliseconds since 1970. */
  readonly expires?: number | undefined
}

export class Index extends Command.Service<Index>()("RuneSearch.index", {
  args: { items: Schema.Unknown },
  error: ServiceError
}) {}
export class Remove extends Command.Service<Remove>()("RuneSearch.remove", {
  args: { ids: Schema.optional(Schema.Array(Schema.String)), domain: Schema.optional(Schema.String) },
  error: ServiceError
}) {}

export class ReplaceDomain extends Command.Service<ReplaceDomain>()("RuneSearch.replaceDomain", {
  args: { domain: Schema.String, items: Schema.Unknown },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneSearchIndex: Index
    readonly RuneSearchRemove: Remove
    readonly RuneSearchReplaceDomain: ReplaceDomain
  }
}

register(Index, "searchIndex")
register(Remove, "searchRemove")
register(ReplaceDomain, "searchReplace")

/** Adds `items` to the system's search index, or updates them. macOS only: `Unsupported` elsewhere. */
export const index = <B = Component.Noop, C = Component.Noop>(items: ReadonlyArray<Item>, handlers?: Handlers<void, B, C>) =>
  Index.make({ items }).pipe(Command.match(handle(handlers)))

export const remove = <B = Component.Noop, C = Component.Noop>(ids: ReadonlyArray<string>, handlers?: Handlers<void, B, C>) =>
  Remove.make({ ids }).pipe(Command.match(handle(handlers)))

export const removeDomain = <B = Component.Noop, C = Component.Noop>(domain: string, handlers?: Handlers<void, B, C>) =>
  Remove.make({ domain }).pipe(Command.match(handle(handlers)))

export const removeAll = <B = Component.Noop, C = Component.Noop>(handlers?: Handlers<void, B, C>) =>
  Remove.make({}).pipe(Command.match(handle(handlers)))

/**
 * Makes `items` the whole of `domain` in the index: what it held goes first, and the answer comes
 * once the index has the new ones. Items without a domain of their own join `domain`.
 */
export const replaceDomain = <B = Component.Noop, C = Component.Noop>(
  domain: string,
  items: ReadonlyArray<Item>,
  handlers?: Handlers<void, B, C>
) => ReplaceDomain.make({ domain, items }).pipe(Command.match(handle(handlers)))

/** The person opened an item from the system's search: its `id`. */
export const onOpen = <Msg>(handler: View.Handler<Msg, { readonly id: string }>): Subscription.Subscription<Msg> =>
  listen("@effect/ui-rune/search-open", [], "spotlight", { handler })
