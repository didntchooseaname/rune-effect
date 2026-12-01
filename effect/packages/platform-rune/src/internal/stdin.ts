import * as Effect from "effect/Effect"
import { natives } from "./native.ts"

// The host's stdin has one reader, so every consumer (Stdio, Terminal) takes chunks from
// here. A read that lands after its consumer left is kept for the next one.
const chunks: Array<Uint8Array> = []
const waiters = new Set<() => void>()
let inflight = false
let ended = false
let failure: unknown = undefined

const wake = () => {
  for (const waiter of [...waiters]) waiter()
}

const pull = () => {
  if (inflight || ended) return
  inflight = true
  const n = natives()
  n.stream.read(n.sys.stdio(0)).then(
    (chunk) => {
      inflight = false
      if (chunk === undefined) ended = true
      else chunks.push(chunk)
      wake()
    },
    (cause) => {
      inflight = false
      ended = true
      failure = cause
      wake()
    }
  )
}

/** The next chunk of stdin, `undefined` at its end. */
export const next: Effect.Effect<Uint8Array | undefined, unknown> = Effect.callback((resume) => {
  const take = (): boolean => {
    if (chunks.length > 0) {
      resume(Effect.succeed(chunks.shift()!))
      return true
    }
    if (ended) {
      resume(failure === undefined ? Effect.succeed(undefined) : Effect.fail(failure))
      return true
    }
    return false
  }
  if (take()) return
  const waiter = () => {
    if (take()) waiters.delete(waiter)
    else pull()
  }
  waiters.add(waiter)
  pull()
  return Effect.sync(() => {
    waiters.delete(waiter)
  })
})

/** Decodes UTF-8 chunk by chunk, holding back a character split across chunks. */
export const utf8Decoder = (): (chunk: Uint8Array) => string => {
  const decoder = new TextDecoder()
  let carry = new Uint8Array(0)
  return (chunk) => {
    let bytes = chunk
    if (carry.length > 0) {
      bytes = new Uint8Array(carry.length + chunk.length)
      bytes.set(carry)
      bytes.set(chunk, carry.length)
    }
    let start = bytes.length - 1
    while (start > 0 && bytes.length - start < 4 && (bytes[start]! & 0xc0) === 0x80) start--
    const lead = bytes[start] ?? 0
    const width = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
    const end = start >= 0 && width > bytes.length - start ? start : bytes.length
    carry = bytes.slice(end)
    return decoder.decode(bytes.subarray(0, end))
  }
}
