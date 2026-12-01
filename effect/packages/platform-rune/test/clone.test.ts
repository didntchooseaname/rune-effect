import { describe, expect, it } from "vitest"
import { DataCloneError, decode, encode } from "../src/internal/clone.ts"

const roundTrip = <A>(value: A, transfer?: ReadonlyArray<unknown>): A => {
  const wire = encode(value, transfer)
  // The host copies each buffer into the other engine.
  return decode({ data: wire.data, buffers: wire.buffers.map((b) => b.slice()) }) as A
}

describe("structured clone", () => {
  it("keeps the values JSON loses", () => {
    const value = {
      u: undefined,
      n: null,
      nan: NaN,
      inf: -Infinity,
      zero: -0,
      big: 12345678901234567890n,
      date: new Date(1_600_000_000_000),
      re: /a+b/gi,
      map: new Map<unknown, unknown>([[1, "one"], ["k", { deep: [1, 2] }]]),
      set: new Set(["x", 2]),
      sparse: [1, , 3]
    }
    const back = roundTrip(value)
    expect(back.u).toBeUndefined()
    expect("u" in back).toBe(true)
    expect(back.n).toBeNull()
    expect(back.nan).toBeNaN()
    expect(back.inf).toBe(-Infinity)
    expect(Object.is(back.zero, -0)).toBe(true)
    expect(back.big).toBe(12345678901234567890n)
    expect(back.date.getTime()).toBe(1_600_000_000_000)
    expect(back.re.source).toBe("a+b")
    expect(back.re.flags).toBe("gi")
    expect(back.map.get("k")).toEqual({ deep: [1, 2] })
    expect([...back.set]).toEqual(["x", 2])
    expect(back.sparse).toEqual([1, undefined, 3])
  })

  it("keeps shared and cyclic references", () => {
    const shared = { name: "shared" }
    const cyclic: Record<string, unknown> = { list: [shared, shared] }
    cyclic.self = cyclic
    const back = roundTrip(cyclic) as { self: unknown; list: Array<unknown> }
    expect(back.self).toBe(back)
    expect(back.list[0]).toBe(back.list[1])
  })

  it("sends bytes beside the document and keeps views on one buffer together", () => {
    const buffer = new ArrayBuffer(8)
    new Uint8Array(buffer).set([1, 2, 3, 4, 5, 6, 7, 8])
    const value = { whole: new Uint8Array(buffer), tail: new Uint16Array(buffer, 4, 2), raw: buffer }
    const wire = encode(value)
    expect(wire.buffers).toHaveLength(1)
    expect(wire.data).not.toContain("5,6")
    const back = roundTrip(value)
    expect(Array.from(back.whole)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(back.tail.buffer).toBe(back.whole.buffer)
    expect(back.raw).toBe(back.whole.buffer)
    expect(back.tail.byteOffset).toBe(4)
    expect(back.tail.length).toBe(2)
  })

  it("detaches transferred buffers in the sender", () => {
    const bytes = new Uint8Array([9, 9])
    const back = roundTrip({ bytes }, [bytes.buffer])
    expect(Array.from(back.bytes)).toEqual([9, 9])
    expect(bytes.byteLength).toBe(0)
  })

  it("keeps errors and escapes objects that use the tag key", () => {
    const cause = new RangeError("inner")
    const back = roundTrip({ error: new TypeError("outer", { cause }), tagged: { $: "u", v: 1 } })
    expect(back.error).toBeInstanceOf(TypeError)
    expect(back.error.message).toBe("outer")
    expect(back.error.cause).toBeInstanceOf(RangeError)
    expect(back.tagged).toEqual({ $: "u", v: 1 })
    const proto = roundTrip(JSON.parse("{\"__proto__\": {\"polluted\": true}}"))
    expect(Object.getPrototypeOf(proto)).toBe(Object.prototype)
    expect(Object.keys(proto)).toEqual(["__proto__"])
  })

  it("refuses functions and symbols", () => {
    expect(() => encode({ f: () => 1 })).toThrow(DataCloneError)
    expect(() => encode([Symbol("s")])).toThrow(DataCloneError)
  })
})
