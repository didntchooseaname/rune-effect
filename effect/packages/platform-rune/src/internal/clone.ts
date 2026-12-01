// Structured clone across engines: a JSON document plus the byte buffers it references.
// Objects are numbered in visiting order on both sides, so shared and cyclic references survive.

export interface Wire {
  readonly data: string
  readonly buffers: ReadonlyArray<Uint8Array>
}

export class DataCloneError extends Error {
  override readonly name = "DataCloneError"
}

type Encoded = null | boolean | number | string | Array<Encoded> | { [key: string]: Encoded }

const views: Record<string, new(buffer: ArrayBuffer, offset: number, length: number) => ArrayBufferView> = {
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
  BigInt64Array,
  BigUint64Array,
  DataView
}

const errors: Record<string, ErrorConstructor> = {
  Error,
  EvalError,
  RangeError,
  ReferenceError,
  SyntaxError,
  TypeError,
  URIError
}

const isPlain = (o: object): boolean => {
  const proto = Object.getPrototypeOf(o)
  return proto === null || proto === Object.prototype
}

const number = (n: number): Encoded =>
  Number.isFinite(n) && !Object.is(n, -0) ? n : { $: "n", v: Object.is(n, -0) ? "-0" : String(n) }

/** Encodes `value`; `transfer`'s array buffers are detached in this engine afterwards. */
export const encode = (value: unknown, transfer?: ReadonlyArray<unknown>): Wire => {
  const seen = new Map<object, number>()
  const buffers = new Map<ArrayBufferLike, number>()
  const out: Array<Uint8Array> = []
  const buffer = (b: ArrayBufferLike): number => {
    let i = buffers.get(b)
    if (i === undefined) {
      i = out.length
      buffers.set(b, i)
      out.push(new Uint8Array(b))
    }
    return i
  }
  const enc = (v: unknown): Encoded => {
    switch (typeof v) {
      case "string":
      case "boolean":
        return v
      case "number":
        return number(v)
      case "undefined":
        return { $: "u" }
      case "bigint":
        return { $: "b", v: v.toString() }
      case "function":
      case "symbol":
        throw new DataCloneError(`${String(v)} could not be cloned`)
    }
    if (v === null) return null
    const o = v as object
    const ref = seen.get(o)
    if (ref !== undefined) return { $: "r", v: ref }
    if (o instanceof ArrayBuffer) return { $: "B", v: buffer(o) }
    seen.set(o, seen.size)
    if (Array.isArray(o)) {
      const items: Array<Encoded> = new Array(o.length)
      for (let i = 0; i < o.length; i++) items[i] = enc(o[i])
      return items
    }
    if (ArrayBuffer.isView(o)) {
      const kind = o.constructor.name
      if (!(kind in views)) throw new DataCloneError(`${kind} could not be cloned`)
      const length = o instanceof DataView ? o.byteLength : (o as unknown as { readonly length: number }).length
      return { $: "V", t: kind, v: buffer(o.buffer), o: o.byteOffset, l: length }
    }
    if (o instanceof Date) return { $: "d", v: number(o.getTime()) }
    if (o instanceof RegExp) return { $: "x", s: o.source, f: o.flags }
    if (o instanceof Map) {
      const entries: Array<Encoded> = []
      for (const [k, x] of o) entries.push(enc(k), enc(x))
      return { $: "m", v: entries }
    }
    if (o instanceof Set) {
      const items: Array<Encoded> = []
      for (const x of o) items.push(enc(x))
      return { $: "s", v: items }
    }
    if (o instanceof Error) {
      const error: { [key: string]: Encoded } = { $: "e", n: o.name, m: o.message }
      if (typeof o.stack === "string") error.s = o.stack
      if ("cause" in o) error.c = enc(o.cause)
      return error
    }
    if (!isPlain(o) && typeof (o as { then?: unknown }).then === "function") {
      throw new DataCloneError("a promise could not be cloned")
    }
    const fields: { [key: string]: Encoded } = Object.create(null)
    for (const key of Object.keys(o)) fields[key] = enc((o as Record<string, unknown>)[key])
    return "$" in fields ? { $: "o", v: fields } : fields
  }
  const data = JSON.stringify(enc(value))
  // Moving a transferred buffer's bytes into the wire detaches it here.
  for (const t of transfer ?? []) {
    const b = t as { readonly detached?: boolean; readonly transfer?: () => ArrayBuffer }
    if (!(t instanceof ArrayBuffer) || b.detached === true || typeof b.transfer !== "function") continue
    const moved = b.transfer()
    const i = buffers.get(t)
    if (i !== undefined) out[i] = new Uint8Array(moved)
  }
  return { data, buffers: out }
}

const define = (target: Record<string, unknown>, key: string, value: unknown) => {
  if (key === "__proto__") {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
  } else {
    target[key] = value
  }
}

const revive = (n: Encoded): number => typeof n === "number" ? n : Number((n as { readonly v: string }).v)

export const decode = (wire: Wire): unknown => {
  const objects: Array<unknown> = []
  const buffers: Array<ArrayBuffer | undefined> = []
  const buffer = (i: number): ArrayBuffer => {
    let b = buffers[i]
    if (b === undefined) {
      const bytes = wire.buffers[i]
      if (bytes === undefined) throw new DataCloneError(`missing buffer ${i}`)
      b = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? bytes.buffer as ArrayBuffer
        : bytes.slice().buffer
      buffers[i] = b
    }
    return b
  }
  const fill = (target: Record<string, unknown>, fields: { readonly [key: string]: Encoded }) => {
    for (const key of Object.keys(fields)) define(target, key, dec(fields[key]!))
    return target
  }
  const dec = (e: Encoded): unknown => {
    if (e === null || typeof e !== "object") return e
    if (Array.isArray(e)) {
      const items: Array<unknown> = new Array(e.length)
      objects.push(items)
      for (let i = 0; i < e.length; i++) items[i] = dec(e[i]!)
      return items
    }
    const tagged = e as { readonly [key: string]: Encoded }
    switch (tagged.$) {
      case undefined:
        return fill(track({}), tagged)
      case "u":
        return undefined
      case "n":
        return revive(tagged)
      case "b":
        return BigInt(tagged.v as string)
      case "r":
        return objects[tagged.v as number]
      case "B":
        return buffer(tagged.v as number)
      case "V": {
        const View = views[tagged.t as string]
        if (View === undefined) throw new DataCloneError(`unknown view ${String(tagged.t)}`)
        return track(new View(buffer(tagged.v as number), tagged.o as number, tagged.l as number))
      }
      case "d":
        return track(new Date(revive(tagged.v)))
      case "x":
        return track(new RegExp(tagged.s as string, tagged.f as string))
      case "m": {
        const map = track(new Map<unknown, unknown>())
        const entries = tagged.v as Array<Encoded>
        for (let i = 0; i < entries.length; i += 2) {
          const k = dec(entries[i]!)
          map.set(k, dec(entries[i + 1]!))
        }
        return map
      }
      case "s": {
        const set = track(new Set<unknown>())
        for (const x of tagged.v as Array<Encoded>) set.add(dec(x))
        return set
      }
      case "e": {
        const Ctor = errors[tagged.n as string] ?? Error
        const error = track(new Ctor(tagged.m as string))
        if (error.name !== tagged.n) {
          Object.defineProperty(error, "name", { value: tagged.n, writable: true, configurable: true })
        }
        if (tagged.s !== undefined) {
          Object.defineProperty(error, "stack", { value: tagged.s, writable: true, configurable: true })
        }
        if ("c" in tagged) {
          Object.defineProperty(error, "cause", { value: dec(tagged.c!), writable: true, configurable: true })
        }
        return error
      }
      case "o":
        return fill(track({}), tagged.v as { readonly [key: string]: Encoded })
      default:
        throw new DataCloneError(`unknown tag ${String(tagged.$)}`)
    }
  }
  const track = <A>(value: A): A => {
    objects.push(value)
    return value
  }
  return dec(JSON.parse(wire.data) as Encoded)
}
