import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Command from "effect/ui/Command"
import type * as Component from "effect/ui/Component"
import { optional, register, ServiceError } from "./internal/services.ts"
import { handle, type Handlers } from "./RuneSystem.ts"

/** A stored credential: its account name and secret, with the secret as text when it is UTF-8. */
export const Credential = Schema.Struct({
  account: Schema.String,
  secret: Schema.Uint8Array,
  text: Schema.optional(Schema.String)
})
export type Credential = typeof Credential.Type

export class Read extends Command.Service<Read>()("RuneCredentials.read", {
  args: { service: Schema.String },
  success: Schema.Option(Credential),
  error: ServiceError
}) {}
export class Write extends Command.Service<Write>()("RuneCredentials.write", {
  args: { service: Schema.String, account: Schema.String, secret: Schema.Union([Schema.String, Schema.Uint8Array]) },
  error: ServiceError
}) {}
export class Remove extends Command.Service<Remove>()("RuneCredentials.remove", {
  args: { service: Schema.String },
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneCredentialsRead: Read
    readonly RuneCredentialsWrite: Write
    readonly RuneCredentialsRemove: Remove
  }
}

register(Read, "credentialRead", (ok): Option.Option<Credential> =>
  ok === undefined || ok === null
    ? Option.none()
    : Option.some({ account: ok.account, secret: ok.secret, text: optional(ok.text) }))
register(Write, "credentialWrite")
register(Remove, "credentialDelete")

/**
 * The credential stored for `service` (a URL or reverse-DNS name): the Keychain on macOS,
 * Credential Manager on Windows, the Secret Service on Linux. Browsers have none: `Unsupported`.
 * The store may ask the person first; it never blocks the app.
 */
export const read = <B, C>(service: string, handlers: Handlers<Option.Option<Credential>, B, C>) =>
  Read.make({ service }).pipe(Command.match(handle(handlers)))

/** Stores `secret` for `service` under `account`, replacing what `service` held. */
export const write = <B = Component.Noop, C = Component.Noop>(
  credential: { readonly service: string; readonly account: string; readonly secret: string | Uint8Array },
  handlers?: Handlers<void, B, C>
) => Write.make(credential).pipe(Command.match(handle(handlers)))

/** Removes what `service` holds; nothing stored is not an error. */
export const remove = <B = Component.Noop, C = Component.Noop>(service: string, handlers?: Handlers<void, B, C>) =>
  Remove.make({ service }).pipe(Command.match(handle(handlers)))
