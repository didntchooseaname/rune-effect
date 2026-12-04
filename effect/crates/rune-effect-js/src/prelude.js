// Web globals QuickJS-ng lacks, built on the host natives in `__rq`.
(function (rq) {
  "use strict"
  const g = globalThis
  const define = (name, value) =>
    Object.defineProperty(g, name, { value, writable: true, configurable: true, enumerable: false })

  const show = (v) => {
    if (typeof v === "string") return v
    if (v instanceof Error) return v.stack ? `${v.name}: ${v.message}\n${v.stack}` : `${v.name}: ${v.message}`
    if (typeof v === "object" && v !== null) {
      try {
        return JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x))
      } catch {
        return Object.prototype.toString.call(v)
      }
    }
    return String(v)
  }
  const level = (n) => (...args) => rq.log(n, args.map(show).join(" "))
  const counts = new Map()
  const timers = new Map()
  define("console", {
    debug: level(0),
    log: level(1),
    info: level(1),
    warn: level(2),
    error: level(3),
    trace: level(0),
    dir: level(1),
    group: level(1),
    groupCollapsed: level(1),
    groupEnd() {},
    table: level(1),
    assert(cond, ...args) {
      if (!cond) rq.log(3, ["Assertion failed", ...args].map(show).join(" "))
    },
    count(label = "default") {
      const n = (counts.get(label) ?? 0) + 1
      counts.set(label, n)
      rq.log(1, `${label}: ${n}`)
    },
    countReset(label = "default") {
      counts.delete(label)
    },
    time(label = "default") {
      timers.set(label, rq.now())
    },
    timeEnd(label = "default") {
      const t = timers.get(label)
      if (t !== undefined) rq.log(1, `${label}: ${rq.now() - t}ms`)
      timers.delete(label)
    },
    timeLog(label = "default", ...args) {
      const t = timers.get(label)
      if (t !== undefined) rq.log(1, [`${label}: ${rq.now() - t}ms`, ...args].map(show).join(" "))
    }
  })

  // Host clock, the one timers are due on.
  const origin = Date.now() - rq.now()
  define("performance", {
    now: () => rq.now(),
    timeOrigin: origin,
    mark() {},
    measure() {},
    clearMarks() {},
    clearMeasures() {},
    getEntriesByName: () => [],
    getEntriesByType: () => []
  })

  const callbacks = new Map()
  let nextId = 1
  const arm = (fn, delay, args, repeat) => {
    if (typeof fn !== "function") throw new TypeError("timer callback must be a function")
    const id = nextId++
    const ms = Math.max(0, Number(delay) || 0)
    callbacks.set(id, { fn, args, repeat: repeat ? Math.max(1, ms) : 0 })
    rq.timerArm(id, ms)
    return id
  }
  const clear = (id) => {
    if (callbacks.delete(id)) rq.timerCancel(id)
  }
  rq.fire = (id) => {
    const t = callbacks.get(id)
    if (t === undefined) return
    if (t.repeat) rq.timerArm(id, t.repeat)
    else callbacks.delete(id)
    t.fn(...t.args)
  }
  define("setTimeout", (fn, delay, ...args) => arm(fn, delay, args, false))
  define("setInterval", (fn, delay, ...args) => arm(fn, delay, args, true))
  define("setImmediate", (fn, ...args) => arm(fn, 0, args, false))
  define("clearTimeout", clear)
  define("clearInterval", clear)
  define("clearImmediate", clear)

  const bytesOf = (input) => {
    if (input === undefined) return new Uint8Array(0)
    if (input instanceof Uint8Array) return input
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    if (input instanceof ArrayBuffer) return new Uint8Array(input)
    throw new TypeError("The provided value is not of type '(ArrayBuffer or ArrayBufferView)'")
  }
  class TextEncoder {
    get encoding() {
      return "utf-8"
    }
    encode(input = "") {
      return rq.utf8Encode(String(input))
    }
    encodeInto(input, dest) {
      const bytes = rq.utf8Encode(String(input))
      if (bytes.length <= dest.length) {
        dest.set(bytes)
        return { read: String(input).length, written: bytes.length }
      }
      // Write whole code points only.
      let read = 0
      let written = 0
      for (const ch of String(input)) {
        const b = rq.utf8Encode(ch)
        if (written + b.length > dest.length) break
        dest.set(b, written)
        written += b.length
        read += ch.length
      }
      return { read, written }
    }
  }
  const labels = new Set(["utf-8", "utf8", "unicode-1-1-utf-8"])
  class TextDecoder {
    #fatal
    #ignoreBOM
    constructor(label = "utf-8", options = {}) {
      if (!labels.has(String(label).trim().toLowerCase())) {
        throw new RangeError(`The encoding label provided ('${label}') is not supported`)
      }
      this.#fatal = Boolean(options.fatal)
      this.#ignoreBOM = Boolean(options.ignoreBOM)
    }
    get encoding() {
      return "utf-8"
    }
    get fatal() {
      return this.#fatal
    }
    get ignoreBOM() {
      return this.#ignoreBOM
    }
    decode(input, _options) {
      return rq.utf8Decode(bytesOf(input), this.#fatal, this.#ignoreBOM)
    }
  }
  define("TextEncoder", TextEncoder)
  define("TextDecoder", TextDecoder)

  class Event {
    #type
    #defaultPrevented = false
    constructor(type, init = {}) {
      this.#type = String(type)
      this.bubbles = Boolean(init.bubbles)
      this.cancelable = Boolean(init.cancelable)
      this.timeStamp = rq.now()
      this.target = null
      this.currentTarget = null
    }
    get type() {
      return this.#type
    }
    get defaultPrevented() {
      return this.#defaultPrevented
    }
    preventDefault() {
      if (this.cancelable) this.#defaultPrevented = true
    }
    stopPropagation() {}
    stopImmediatePropagation() {
      this._stop = true
    }
  }
  class EventTarget {
    #listeners = new Map()
    addEventListener(type, listener, options) {
      if (listener == null) return
      const once = typeof options === "object" && options !== null && Boolean(options.once)
      const list = this.#listeners.get(type) ?? []
      if (list.some((l) => l.listener === listener)) return
      list.push({ listener, once })
      this.#listeners.set(type, list)
      const signal = typeof options === "object" && options !== null ? options.signal : undefined
      if (signal) signal.addEventListener("abort", () => this.removeEventListener(type, listener), { once: true })
    }
    removeEventListener(type, listener) {
      const list = this.#listeners.get(type)
      if (list === undefined) return
      const i = list.findIndex((l) => l.listener === listener)
      if (i >= 0) list.splice(i, 1)
    }
    dispatchEvent(event) {
      event.target = this
      event.currentTarget = this
      const handler = this[`on${event.type}`]
      if (typeof handler === "function") handler.call(this, event)
      for (const l of [...(this.#listeners.get(event.type) ?? [])]) {
        if (l.once) this.removeEventListener(event.type, l.listener)
        if (typeof l.listener === "function") l.listener.call(this, event)
        else l.listener.handleEvent(event)
        if (event._stop) break
      }
      return !event.defaultPrevented
    }
  }
  const abortError = () => new DOMException("This operation was aborted", "AbortError")
  class AbortSignal extends EventTarget {
    aborted = false
    reason = undefined
    onabort = null
    throwIfAborted() {
      if (this.aborted) throw this.reason
    }
    static abort(reason) {
      const c = new AbortController()
      c.abort(reason)
      return c.signal
    }
    static timeout(ms) {
      const c = new AbortController()
      setTimeout(() => c.abort(new DOMException("The operation timed out.", "TimeoutError")), ms)
      return c.signal
    }
    static any(signals) {
      const c = new AbortController()
      for (const s of signals) {
        if (s.aborted) {
          c.abort(s.reason)
          return c.signal
        }
      }
      for (const s of signals) s.addEventListener("abort", () => c.abort(s.reason), { once: true })
      return c.signal
    }
  }
  class AbortController {
    #signal = new AbortSignal()
    get signal() {
      return this.#signal
    }
    abort(reason) {
      const s = this.#signal
      if (s.aborted) return
      s.aborted = true
      s.reason = reason === undefined ? abortError() : reason
      s.dispatchEvent(new Event("abort"))
    }
  }
  define("Event", Event)
  define("EventTarget", EventTarget)
  define("AbortSignal", AbortSignal)
  define("AbortController", AbortController)

  const hex = (b) => b.toString(16).padStart(2, "0")
  define("crypto", {
    getRandomValues(array) {
      if (!ArrayBuffer.isView(array) || array instanceof Float32Array || array instanceof Float64Array) {
        throw new TypeError("getRandomValues: expected an integer TypedArray")
      }
      if (array.byteLength > 65536) throw new DOMException("quota exceeded", "QuotaExceededError")
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength).set(rq.randomBytes(array.byteLength))
      return array
    },
    randomUUID() {
      const b = rq.randomBytes(16)
      b[6] = (b[6] & 0x0f) | 0x40
      b[8] = (b[8] & 0x3f) | 0x80
      const h = Array.from(b, hex).join("")
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    }
  })

  if (typeof g.structuredClone !== "function") {
    // Plain data only.
    define("structuredClone", (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value))))
  }
  define("navigator", { userAgent: `rune-effect QuickJS-ng`, language: rq.locale(), languages: rq.languages() })
  if (Error.stackTraceLimit === undefined) Error.stackTraceLimit = 10

  define("__rq_fire", rq.fire)
  delete g.__rq
})(globalThis.__rq)
