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
  success: Schema.Boolean,
  error: ServiceError
}) {}

/** How the prompt ended: the person proved they are there, or not. */
export const Presence = Schema.Literals(["verified", "cancelled", "notEnrolled", "lockedOut"])
export type Presence = typeof Presence.Type

export class VerifyPresence extends Command.Service<VerifyPresence>()("RuneCredentials.verifyPresence", {
  args: {
    reason: Schema.String,
    cancel: Schema.optional(Schema.String),
    allowDeviceCredential: Schema.optional(Schema.Boolean)
  },
  success: Presence,
  error: ServiceError
}) {}

declare module "effect/ui/Command" {
  interface FrameworkServices {
    readonly RuneCredentialsRead: Read
    readonly RuneCredentialsWrite: Write
    readonly RuneCredentialsRemove: Remove
    readonly RuneCredentialsVerifyPresence: VerifyPresence
  }
}

register(Read, "credentialRead", (ok): Option.Option<Credential> =>
  ok === undefined || ok === null
    ? Option.none()
    : Option.some({ account: ok.account, secret: ok.secret, text: optional(ok.text) }))
register(Write, "credentialWrite")
register(Remove, "credentialDelete")
register(VerifyPresence, "userPresence")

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

/** Removes what `service` holds and answers whether there was anything; nothing stored is not an error. */
export const remove = <B = Component.Noop, C = Component.Noop>(service: string, handlers?: Handlers<boolean, B, C>) =>
  Remove.make({ service }).pipe(Command.match(handle(handlers)))

/**
 * Asks the person to prove they are there with a fingerprint, their face or the device's lock
 * (`reason` says why), before showing a secret. Android; `Unsupported` where there is no prompt.
 */
export const verifyPresence = <B, C>(
  options: {
    readonly reason: string
    /** The cancel button, when the device lock isn't offered. */
    readonly cancel?: string | undefined
    /** Offers the device's PIN, pattern or password too; true by default. */
    readonly allowDeviceCredential?: boolean | undefined
  },
  handlers: Handlers<Presence, B, C>
) => VerifyPresence.make(options).pipe(Command.match(handle(handlers)))
