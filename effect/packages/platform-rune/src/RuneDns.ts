import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as AddressResolver from "effect/net/AddressResolver"
import * as Dns from "effect/net/Dns"
import * as NetAddress from "effect/net/NetAddress"
import * as Result from "effect/Result"
import { messageOf, natives } from "./internal/native.ts"

const reasons = new Set<Dns.DnsErrorReason>(["NotFound", "Temporary", "Timeout"])

const lookupError = (hostname: string, cause: unknown) => {
  const tag = /^([A-Za-z]+): /.exec(messageOf(cause))?.[1] as Dns.DnsErrorReason | undefined
  return new Dns.DnsError({
    reason: tag !== undefined && reasons.has(tag) ? tag : "Unknown",
    method: "lookup",
    hostname,
    cause
  })
}

/**
 * Name lookups through the system resolver (`getaddrinfo`), as `NodeDns.layer` does for
 * `lookup`. Record queries and reverse lookups fail as `Unsupported`: they need a DNS client.
 */
export const make: Dns.Dns["Service"] = Dns.make({
  lookup: (host) =>
    Effect.map(
      Effect.tryPromise({
        try: () => natives().net.lookup(host.replace(/\.$/, "")),
        catch: (cause) => lookupError(host, cause)
      }),
      (addresses) =>
        addresses.flatMap((address) => {
          const ip = NetAddress.ipFromString(address)
          return Result.isSuccess(ip) ? [ip.success] : []
        })
    )
})

export const layer: Layer.Layer<Dns.Dns> = Layer.succeed(Dns.Dns, make)

/** Host names to socket addresses through `layer`. */
export const layerAddressResolver: Layer.Layer<AddressResolver.AddressResolver> = AddressResolver.layer().pipe(
  Layer.provide(layer)
)
