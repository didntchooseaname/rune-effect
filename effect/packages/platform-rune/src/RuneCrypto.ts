import * as Aead from "effect/crypto/Aead"
import * as CryptoError from "effect/crypto/CryptoError"
import * as Digest from "effect/crypto/Digest"
import * as Kdf from "effect/crypto/Kdf"
import * as Mac from "effect/crypto/Mac"
import * as SecureRandom from "effect/crypto/SecureRandom"
import * as Effect from "effect/Effect"
import * as Hex from "effect/encoding/Hex"
import * as Layer from "effect/Layer"
import { messageOf, natives } from "./internal/native.ts"

// The engine has no `crypto.subtle`: digests, MACs, key derivation and AEAD run natively,
// and the rest (Cipher, Signature, KeyAgreement, KeyWrap) are not provided.

/** Random bytes from the operating system, through the engine's `crypto.getRandomValues`. */
export const layerSecureRandom: Layer.Layer<SecureRandom.SecureRandom> = SecureRandom.layerWebCrypto

const digestOf = (algorithm: Digest.Algorithm, data: Uint8Array): Uint8Array =>
  algorithm.implementation !== undefined
    ? algorithm.implementation().update(data).digest()
    : natives().crypto.digest(algorithm.name, data)

export const layerDigest: Layer.Layer<Digest.Digest> = Layer.succeed(Digest.Digest, {
  digest: (algorithm, data) => Effect.sync(() => digestOf(algorithm, data)),
  digestHex: (algorithm, data) => Effect.sync(() => Hex.encode(digestOf(algorithm, data)))
})

export const layerMac: Layer.Layer<Mac.Mac> = Mac.layerWebCryptoWith({
  hmac: (hash, key, data) => natives().crypto.hmac(hash, key, data)
}).pipe(Layer.provide(layerSecureRandom))

const kdfFailure = (reason: CryptoError.CryptoErrorReason) =>
  Effect.fail(new CryptoError.CryptoError({ module: "Kdf", method: "derive", reason }))

const invalid = (description: string) => kdfFailure(new CryptoError.InvalidArgument({ description }))

const isIntegerIn = (n: number, min: number, max: number): boolean => Number.isSafeInteger(n) && n >= min && n <= max

type DeriveOptions = Parameters<Kdf.Kdf["Service"]["derive"]>[2]

const isArgon2id = (algorithm: Kdf.Algorithm): algorithm is Kdf.Argon2id | Kdf.PepperedArgon2id =>
  algorithm._tag === "Argon2id" || algorithm._tag === "PepperedArgon2id"

// The checks `Kdf.layerWebCrypto` makes, so failures read the same on every platform.
const problem = (algorithm: Kdf.Algorithm, options: DeriveOptions): string | undefined => {
  if (algorithm._tag !== "Hkdf" && options.info !== undefined) return "info only applies to HKDF"
  if (isArgon2id(algorithm)) return undefined
  if (algorithm.hash.name === "MD5") return `${algorithm._tag} needs a SHA hash, not MD5`
  if (algorithm._tag === "Hkdf") {
    const max = 255 * algorithm.hash.outputLength
    return isIntegerIn(options.length, 1, max) ? undefined : `length must be between 1 and ${max} bytes for ${algorithm.name}`
  }
  if (!isIntegerIn(algorithm.iterations, 1, 0x7fff_ffff)) return "iterations must be between 1 and 2^31 - 1"
  return isIntegerIn(options.length, 1, 0x1fff_ffff) ? undefined : "length must be between 1 and 2^29 - 1 bytes"
}

/** HKDF and PBKDF2 (on the I/O pool, off the UI thread). Argon2id fails as `Unsupported`. */
export const layerKdf: Layer.Layer<Kdf.Kdf> = Layer.succeed(Kdf.Kdf, Kdf.Kdf.of({
  derive: (algorithm, secret, options) =>
    Effect.suspend(() => {
      const why = problem(algorithm, options)
      if (why !== undefined) return invalid(why)
      const crypto = natives().crypto
      switch (algorithm._tag) {
        case "Argon2id":
          return kdfFailure(new CryptoError.Unsupported({ description: "RuneCrypto.layerKdf does not provide argon2id" }))
        case "PepperedArgon2id":
          return kdfFailure(new CryptoError.Unsupported({ description: "RuneCrypto.layerKdf does not support a pepper" }))
        case "Hkdf":
          return Effect.sync(() =>
            crypto.hkdf(algorithm.hash.name, secret, options.salt, options.info ?? new Uint8Array(0), options.length)
          )
        case "Pbkdf2":
          return Effect.tryPromise({
            try: () => crypto.pbkdf2(algorithm.hash.name, secret, options.salt, algorithm.iterations, options.length),
            catch: (cause) =>
              new CryptoError.CryptoError({
                module: "Kdf",
                method: "derive",
                reason: new CryptoError.InvalidArgument({ description: messageOf(cause), cause })
              })
          })
      }
    })
}))

const implementation = (name: string): Aead.Implementation => ({
  encrypt: (key, nonce, plaintext, aad) => natives().crypto.seal(name, key, nonce, plaintext, aad),
  decrypt: (key, nonce, ciphertext, aad) => natives().crypto.open(name, key, nonce, ciphertext, aad)
})

/** AES-GCM and ChaCha20-Poly1305 natively; XChaCha20-Poly1305 in Effect's own code. */
export const layerAead: Layer.Layer<Aead.Aead> = Aead.layerWebCryptoWith({
  implementations: {
    aes128Gcm: implementation("aes128Gcm"),
    aes256Gcm: implementation("aes256Gcm"),
    chacha20Poly1305: implementation("chacha20Poly1305")
  }
}).pipe(Layer.provide(layerSecureRandom))

export const layer: Layer.Layer<
  SecureRandom.SecureRandom | Digest.Digest | Mac.Mac | Kdf.Kdf | Aead.Aead
> = Layer.mergeAll(layerSecureRandom, layerDigest, layerMac, layerKdf, layerAead)
