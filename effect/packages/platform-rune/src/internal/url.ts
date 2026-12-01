// WHATWG URL and URLSearchParams for engines without them. Follows the URL Standard's basic
// URL parser; IDNA mapping is reduced to lowercasing, NFC and Punycode.

type Path = Array<string> | string

interface Parts {
  scheme: string
  username: string
  password: string
  host: string | null
  port: number | null
  path: Path
  query: string | null
  fragment: string | null
}

const FAILURE = Symbol("failure")
type Failure = typeof FAILURE

const SCHEME_START = 0
const SCHEME = 1
const NO_SCHEME = 2
const SPECIAL_RELATIVE_OR_AUTHORITY = 3
const PATH_OR_AUTHORITY = 4
const RELATIVE = 5
const RELATIVE_SLASH = 6
const SPECIAL_AUTHORITY_SLASHES = 7
const SPECIAL_AUTHORITY_IGNORE_SLASHES = 8
const AUTHORITY = 9
const HOST = 10
const HOSTNAME = 11
const PORT = 12
const FILE = 13
const FILE_SLASH = 14
const FILE_HOST = 15
const PATH_START = 16
const PATH = 17
const OPAQUE_PATH = 18
const QUERY = 19
const FRAGMENT = 20

const specialPorts: Record<string, number | null> = {
  ftp: 21,
  file: null,
  http: 80,
  https: 443,
  ws: 80,
  wss: 443
}

const isSpecial = (scheme: string) => Object.prototype.hasOwnProperty.call(specialPorts, scheme)
const defaultPort = (scheme: string) => isSpecial(scheme) ? specialPorts[scheme] : null

const isAlpha = (c: string) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z")
const isDigit = (c: string) => c >= "0" && c <= "9"
const isHex = (c: string) => isDigit(c) || (c >= "a" && c <= "f") || (c >= "A" && c <= "F")

const c0 = (c: number) => c < 0x20 || c > 0x7e
const fragmentSet = (c: number) => c0(c) || c === 0x20 || c === 0x22 || c === 0x3c || c === 0x3e || c === 0x60
const querySet = (c: number) => c0(c) || c === 0x20 || c === 0x22 || c === 0x23 || c === 0x3c || c === 0x3e
const specialQuerySet = (c: number) => querySet(c) || c === 0x27
const pathSet = (c: number) => querySet(c) || c === 0x3f || c === 0x5e || c === 0x60 || c === 0x7b || c === 0x7d
const userinfoSet = (c: number) =>
  pathSet(c) || c === 0x2f || c === 0x3a || c === 0x3b || c === 0x3d || c === 0x40 || (c >= 0x5b && c <= 0x5d) ||
  c === 0x7c

const encoder = new TextEncoder()
const hexByte = (b: number) => "%" + (b < 16 ? "0" : "") + b.toString(16).toUpperCase()

const encodeChar = (c: string, set: (c: number) => boolean): string => {
  const code = c.codePointAt(0)!
  if (!set(code)) return c
  let out = ""
  for (const b of encoder.encode(c)) out += hexByte(b)
  return out
}

const encodeString = (s: string, set: (c: number) => boolean): string => {
  let out = ""
  for (const c of s) out += encodeChar(c, set)
  return out
}

const percentDecode = (bytes: Uint8Array): Uint8Array => {
  const out: Array<number> = []
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b === 0x25 && isHexByte(bytes[i + 1]) && isHexByte(bytes[i + 2])) {
      out.push(parseInt(String.fromCharCode(bytes[i + 1], bytes[i + 2]), 16))
      i += 2
    } else {
      out.push(b)
    }
  }
  return new Uint8Array(out)
}

const isHexByte = (b: number | undefined) =>
  b !== undefined && ((b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x46) || (b >= 0x61 && b <= 0x66))

const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
const decodeUtf8 = (bytes: Uint8Array) => decoder.decode(bytes)

// -- hosts

const forbiddenHost = /[\0\t\n\r #/:<>?@[\\\]^|]/
const forbiddenDomain = /[\0-\x1f #%/:<>?@[\\\]^|\x7f]/

const punycode = (label: string): string => {
  const base = 36
  const tMin = 1
  const tMax = 26
  const points = Array.from(label, (c) => c.codePointAt(0)!)
  let output = points.filter((c) => c < 0x80).map((c) => String.fromCharCode(c)).join("")
  const basic = output.length
  let handled = basic
  if (basic > 0) output += "-"
  let n = 128
  let delta = 0
  let bias = 72
  const adapt = (d: number, count: number, first: boolean) => {
    d = first ? Math.floor(d / 700) : d >> 1
    d += Math.floor(d / count)
    let k = 0
    while (d > ((base - tMin) * tMax) >> 1) {
      d = Math.floor(d / (base - tMin))
      k += base
    }
    return k + Math.floor(((base - tMin + 1) * d) / (d + 38))
  }
  const digit = (d: number) => String.fromCharCode(d + 22 + (d < 26 ? 75 : 0))
  while (handled < points.length) {
    let m = Infinity
    for (const c of points) if (c >= n && c < m) m = c
    delta += (m - n) * (handled + 1)
    n = m
    for (const c of points) {
      if (c < n) delta++
      if (c === n) {
        let q = delta
        for (let k = base;; k += base) {
          const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias
          if (q < t) break
          output += digit(t + ((q - t) % (base - t)))
          q = Math.floor((q - t) / (base - t))
        }
        output += digit(q)
        bias = adapt(delta, handled + 1, handled === basic)
        delta = 0
        handled++
      }
    }
    delta++
    n++
  }
  return output
}

const domainToAscii = (domain: string): string | Failure => {
  const mapped = domain.replace(/[。．｡]/g, ".").normalize("NFC").toLowerCase()
  const ascii = /^[\x00-\x7f]*$/.test(mapped)
    ? mapped
    : mapped.split(".").map((label) => /^[\x00-\x7f]*$/.test(label) ? label : "xn--" + punycode(label)).join(".")
  return ascii === "" ? FAILURE : ascii
}

const parseIpv4Number = (input: string): number | Failure => {
  if (input === "") return FAILURE
  let radix = 10
  if (input.length >= 2 && (input.startsWith("0x") || input.startsWith("0X"))) {
    input = input.slice(2)
    radix = 16
  } else if (input.length >= 2 && input.startsWith("0")) {
    input = input.slice(1)
    radix = 8
  }
  if (input === "") return 0
  const valid = radix === 10 ? /^[0-9]+$/ : radix === 16 ? /^[0-9a-fA-F]+$/ : /^[0-7]+$/
  return valid.test(input) ? parseInt(input, radix) : FAILURE
}

const endsInNumber = (input: string): boolean => {
  const parts = input.split(".")
  if (parts[parts.length - 1] === "") {
    if (parts.length === 1) return false
    parts.pop()
  }
  const last = parts[parts.length - 1]
  if (last !== "" && /^[0-9]+$/.test(last)) return true
  return parseIpv4Number(last) !== FAILURE
}

const parseIpv4 = (input: string): string | Failure => {
  const parts = input.split(".")
  if (parts[parts.length - 1] === "" && parts.length > 1) parts.pop()
  if (parts.length > 4) return FAILURE
  const numbers: Array<number> = []
  for (const part of parts) {
    const n = parseIpv4Number(part)
    if (n === FAILURE) return FAILURE
    numbers.push(n)
  }
  for (let i = 0; i < numbers.length - 1; i++) if (numbers[i] > 255) return FAILURE
  const last = numbers[numbers.length - 1]
  if (last >= 256 ** (5 - numbers.length)) return FAILURE
  let ipv4 = last
  for (let i = 0; i < numbers.length - 1; i++) ipv4 += numbers[i] * 256 ** (3 - i)
  const out: Array<number> = []
  for (let i = 0; i < 4; i++) {
    out.unshift(ipv4 % 256)
    ipv4 = Math.floor(ipv4 / 256)
  }
  return out.join(".")
}

const parseIpv6 = (input: string): string | Failure => {
  const address = [0, 0, 0, 0, 0, 0, 0, 0]
  let piece = 0
  let compress: number | null = null
  let p = 0
  const at = (i: number) => input[i] ?? ""
  if (at(p) === ":") {
    if (at(p + 1) !== ":") return FAILURE
    p += 2
    compress = ++piece
  }
  while (at(p) !== "") {
    if (piece === 8) return FAILURE
    if (at(p) === ":") {
      if (compress !== null) return FAILURE
      p++
      compress = ++piece
      continue
    }
    let value = 0
    let length = 0
    while (length < 4 && isHex(at(p))) {
      value = value * 16 + parseInt(at(p), 16)
      p++
      length++
    }
    if (at(p) === ".") {
      if (length === 0) return FAILURE
      p -= length
      if (piece > 6) return FAILURE
      let seen = 0
      while (at(p) !== "") {
        let v: number | null = null
        if (seen > 0) {
          if (at(p) === "." && seen < 4) p++
          else return FAILURE
        }
        if (!isDigit(at(p))) return FAILURE
        while (isDigit(at(p))) {
          const n = parseInt(at(p), 10)
          if (v === null) v = n
          else if (v === 0) return FAILURE
          else v = v * 10 + n
          if (v > 255) return FAILURE
          p++
        }
        address[piece] = address[piece] * 0x100 + v!
        seen++
        if (seen === 2 || seen === 4) piece++
      }
      if (seen !== 4) return FAILURE
      break
    } else if (at(p) === ":") {
      p++
      if (at(p) === "") return FAILURE
    } else if (at(p) !== "") {
      return FAILURE
    }
    address[piece++] = value
  }
  if (compress !== null) {
    let swaps = piece - compress
    piece = 7
    while (piece !== 0 && swaps > 0) {
      const t = address[piece]
      address[piece] = address[compress + swaps - 1]
      address[compress + swaps - 1] = t
      piece--
      swaps--
    }
  } else if (piece !== 8) {
    return FAILURE
  }
  let best = -1
  let bestLength = 1
  for (let i = 0; i < 8;) {
    if (address[i] !== 0) {
      i++
      continue
    }
    let j = i
    while (j < 8 && address[j] === 0) j++
    if (j - i > bestLength) {
      best = i
      bestLength = j - i
    }
    i = j
  }
  let out = "["
  for (let i = 0; i < 8; i++) {
    if (i === best) {
      out += i === 0 ? "::" : ":"
      i += bestLength - 1
      continue
    }
    out += address[i].toString(16)
    if (i !== 7) out += ":"
  }
  return out + "]"
}

const parseHost = (input: string, opaque: boolean): string | Failure => {
  if (input.startsWith("[")) {
    return input.endsWith("]") ? parseIpv6(input.slice(1, -1)) : FAILURE
  }
  if (opaque) {
    return forbiddenHost.test(input) ? FAILURE : encodeString(input, c0)
  }
  const domain = decodeUtf8(percentDecode(encoder.encode(input)))
  const ascii = domainToAscii(domain)
  if (ascii === FAILURE || forbiddenDomain.test(ascii)) return FAILURE
  return endsInNumber(ascii) ? parseIpv4(ascii) : ascii
}

// -- paths

const isWindowsDriveLetter = (s: string, normalized = false) =>
  s.length === 2 && isAlpha(s[0]) && (s[1] === ":" || (!normalized && s[1] === "|"))

const startsWithWindowsDriveLetter = (cps: Array<string>, i: number) =>
  cps.length - i >= 2 && isAlpha(cps[i]) && (cps[i + 1] === ":" || cps[i + 1] === "|") &&
  (cps.length - i === 2 || ["/", "\\", "?", "#"].includes(cps[i + 2]))

const isSingleDot = (s: string) => s === "." || s.toLowerCase() === "%2e"
const isDoubleDot = (s: string) => {
  const l = s.toLowerCase()
  return l === ".." || l === ".%2e" || l === "%2e." || l === "%2e%2e"
}

const shorten = (url: Parts) => {
  const path = url.path as Array<string>
  if (url.scheme === "file" && path.length === 1 && isWindowsDriveLetter(path[0], true)) return
  path.pop()
}

const includesCredentials = (url: Parts) => url.username !== "" || url.password !== ""

const emptyParts = (): Parts => ({
  scheme: "",
  username: "",
  password: "",
  host: null,
  port: null,
  path: [],
  query: null,
  fragment: null
})

/** The URL Standard's basic URL parser; with `override` it updates `url` in place for setters. */
const basicParse = (input: string, base: Parts | null, given?: Parts, override?: number): Parts | Failure => {
  const url = given ?? emptyParts()
  if (given === undefined) input = input.replace(/^[\0-\x20]+|[\0-\x20]+$/g, "")
  input = input.replace(/[\t\n\r]/g, "")
  const cps = Array.from(input)
  const special = () => isSpecial(url.scheme)
  let state = override ?? SCHEME_START
  let buffer = ""
  let atSeen = false
  let inBrackets = false
  let passwordSeen = false
  for (let p = 0;; p++) {
    const c = p < cps.length ? cps[p] : ""
    const eof = p >= cps.length
    const next = cps[p + 1] ?? ""
    switch (state) {
      case SCHEME_START:
        if (isAlpha(c)) {
          buffer += c.toLowerCase()
          state = SCHEME
        } else if (override === undefined) {
          state = NO_SCHEME
          p--
        } else {
          return FAILURE
        }
        break
      case SCHEME:
        if (isAlpha(c) || isDigit(c) || c === "+" || c === "-" || c === ".") {
          buffer += c.toLowerCase()
        } else if (c === ":") {
          if (override !== undefined) {
            if (isSpecial(url.scheme) !== isSpecial(buffer)) return url
            if ((includesCredentials(url) || url.port !== null) && buffer === "file") return url
            if (url.scheme === "file" && url.host === "") return url
          }
          url.scheme = buffer
          if (override !== undefined) {
            if (url.port === defaultPort(url.scheme)) url.port = null
            return url
          }
          buffer = ""
          if (url.scheme === "file") {
            state = FILE
          } else if (special() && base !== null && base.scheme === url.scheme) {
            state = SPECIAL_RELATIVE_OR_AUTHORITY
          } else if (special()) {
            state = SPECIAL_AUTHORITY_SLASHES
          } else if (next === "/") {
            state = PATH_OR_AUTHORITY
            p++
          } else {
            url.path = ""
            state = OPAQUE_PATH
          }
        } else if (override === undefined) {
          buffer = ""
          state = NO_SCHEME
          p = -1
        } else {
          return FAILURE
        }
        break
      case NO_SCHEME:
        if (base === null || (typeof base.path === "string" && c !== "#")) {
          return FAILURE
        } else if (typeof base.path === "string" && c === "#") {
          url.scheme = base.scheme
          url.path = base.path
          url.query = base.query
          url.fragment = ""
          state = FRAGMENT
        } else {
          state = base.scheme !== "file" ? RELATIVE : FILE
          p--
        }
        break
      case SPECIAL_RELATIVE_OR_AUTHORITY:
        if (c === "/" && next === "/") {
          state = SPECIAL_AUTHORITY_IGNORE_SLASHES
          p++
        } else {
          state = RELATIVE
          p--
        }
        break
      case PATH_OR_AUTHORITY:
        if (c === "/") {
          state = AUTHORITY
        } else {
          state = PATH
          p--
        }
        break
      case RELATIVE:
        url.scheme = base!.scheme
        if (c === "/" || (special() && c === "\\")) {
          state = RELATIVE_SLASH
        } else {
          url.username = base!.username
          url.password = base!.password
          url.host = base!.host
          url.port = base!.port
          url.path = (base!.path as Array<string>).slice()
          url.query = base!.query
          if (c === "?") {
            url.query = ""
            state = QUERY
          } else if (c === "#") {
            url.fragment = ""
            state = FRAGMENT
          } else if (!eof) {
            url.query = null
            shorten(url)
            state = PATH
            p--
          }
        }
        break
      case RELATIVE_SLASH:
        if (special() && (c === "/" || c === "\\")) {
          state = SPECIAL_AUTHORITY_IGNORE_SLASHES
        } else if (c === "/") {
          state = AUTHORITY
        } else {
          url.username = base!.username
          url.password = base!.password
          url.host = base!.host
          url.port = base!.port
          state = PATH
          p--
        }
        break
      case SPECIAL_AUTHORITY_SLASHES:
        state = SPECIAL_AUTHORITY_IGNORE_SLASHES
        if (c === "/" && next === "/") p++
        else p--
        break
      case SPECIAL_AUTHORITY_IGNORE_SLASHES:
        if (c !== "/" && c !== "\\") {
          state = AUTHORITY
          p--
        }
        break
      case AUTHORITY:
        if (c === "@") {
          if (atSeen) buffer = "%40" + buffer
          atSeen = true
          for (const b of buffer) {
            if (b === ":" && !passwordSeen) {
              passwordSeen = true
              continue
            }
            const encoded = encodeChar(b, userinfoSet)
            if (passwordSeen) url.password += encoded
            else url.username += encoded
          }
          buffer = ""
        } else if (eof || c === "/" || c === "?" || c === "#" || (special() && c === "\\")) {
          if (atSeen && buffer === "") return FAILURE
          p -= Array.from(buffer).length + 1
          buffer = ""
          state = HOST
        } else {
          buffer += c
        }
        break
      case HOST:
      case HOSTNAME:
        if (override !== undefined && url.scheme === "file") {
          p--
          state = FILE_HOST
        } else if (c === ":" && !inBrackets) {
          if (buffer === "") return FAILURE
          if (override === HOSTNAME) return FAILURE
          const host = parseHost(buffer, !special())
          if (host === FAILURE) return FAILURE
          url.host = host
          buffer = ""
          state = PORT
        } else if (eof || c === "/" || c === "?" || c === "#" || (special() && c === "\\")) {
          p--
          if (special() && buffer === "") return FAILURE
          if (override !== undefined && buffer === "" && (includesCredentials(url) || url.port !== null)) {
            return FAILURE
          }
          const host = parseHost(buffer, !special())
          if (host === FAILURE) return FAILURE
          url.host = host
          buffer = ""
          state = PATH_START
          if (override !== undefined) return url
        } else {
          if (c === "[") inBrackets = true
          if (c === "]") inBrackets = false
          buffer += c
        }
        break
      case PORT:
        if (isDigit(c)) {
          buffer += c
        } else if (eof || c === "/" || c === "?" || c === "#" || (special() && c === "\\") || override !== undefined) {
          if (buffer !== "") {
            const port = parseInt(buffer, 10)
            if (port > 65535) return FAILURE
            url.port = port === defaultPort(url.scheme) ? null : port
            buffer = ""
            if (override !== undefined) return url
          }
          if (override !== undefined) return FAILURE
          state = PATH_START
          p--
        } else {
          return FAILURE
        }
        break
      case FILE:
        url.scheme = "file"
        url.host = ""
        if (c === "/" || c === "\\") {
          state = FILE_SLASH
        } else if (base !== null && base.scheme === "file") {
          url.host = base.host
          url.path = (base.path as Array<string>).slice()
          url.query = base.query
          if (c === "?") {
            url.query = ""
            state = QUERY
          } else if (c === "#") {
            url.fragment = ""
            state = FRAGMENT
          } else if (!eof) {
            url.query = null
            if (!startsWithWindowsDriveLetter(cps, p)) shorten(url)
            else url.path = []
            state = PATH
            p--
          }
        } else {
          state = PATH
          p--
        }
        break
      case FILE_SLASH:
        if (c === "/" || c === "\\") {
          state = FILE_HOST
        } else {
          if (base !== null && base.scheme === "file") {
            url.host = base.host
            const first = (base.path as Array<string>)[0]
            if (!startsWithWindowsDriveLetter(cps, p) && first !== undefined && isWindowsDriveLetter(first, true)) {
              ;(url.path as Array<string>).push(first)
            }
          }
          state = PATH
          p--
        }
        break
      case FILE_HOST:
        if (eof || c === "/" || c === "\\" || c === "?" || c === "#") {
          p--
          if (override === undefined && isWindowsDriveLetter(buffer)) {
            state = PATH
          } else if (buffer === "") {
            url.host = ""
            if (override !== undefined) return url
            state = PATH_START
          } else {
            let host = parseHost(buffer, !special())
            if (host === FAILURE) return FAILURE
            if (host === "localhost") host = ""
            url.host = host
            if (override !== undefined) return url
            buffer = ""
            state = PATH_START
          }
        } else {
          buffer += c
        }
        break
      case PATH_START:
        if (special()) {
          state = PATH
          if (c !== "/" && c !== "\\") p--
        } else if (override === undefined && c === "?") {
          url.query = ""
          state = QUERY
        } else if (override === undefined && c === "#") {
          url.fragment = ""
          state = FRAGMENT
        } else if (!eof) {
          state = PATH
          if (c !== "/") p--
        } else if (override !== undefined && url.host === null) {
          ;(url.path as Array<string>).push("")
        }
        break
      case PATH:
        if (
          eof || c === "/" || (special() && c === "\\") || (override === undefined && (c === "?" || c === "#"))
        ) {
          const slash = c === "/" || (special() && c === "\\")
          const path = url.path as Array<string>
          if (isDoubleDot(buffer)) {
            shorten(url)
            if (!slash) path.push("")
          } else if (isSingleDot(buffer) && !slash) {
            path.push("")
          } else if (!isSingleDot(buffer)) {
            if (url.scheme === "file" && path.length === 0 && isWindowsDriveLetter(buffer)) {
              buffer = buffer[0] + ":"
            }
            path.push(buffer)
          }
          buffer = ""
          if (c === "?") {
            url.query = ""
            state = QUERY
          }
          if (c === "#") {
            url.fragment = ""
            state = FRAGMENT
          }
        } else {
          buffer += encodeChar(c, pathSet)
        }
        break
      case OPAQUE_PATH:
        if (c === "?") {
          url.query = ""
          state = QUERY
        } else if (c === "#") {
          url.fragment = ""
          state = FRAGMENT
        } else if (!eof) {
          url.path = (url.path as string) + encodeChar(c, c0)
        }
        break
      case QUERY:
        if ((override === undefined && c === "#") || eof) {
          url.query = (url.query ?? "") + encodeString(buffer, special() ? specialQuerySet : querySet)
          buffer = ""
          if (c === "#") {
            url.fragment = ""
            state = FRAGMENT
          }
        } else {
          buffer += c
        }
        break
      case FRAGMENT:
        if (!eof) url.fragment = (url.fragment ?? "") + encodeChar(c, fragmentSet)
        break
    }
    if (p >= cps.length) return url
  }
}

const serializePath = (url: Parts) => typeof url.path === "string" ? url.path : url.path.map((s) => "/" + s).join("")

const serialize = (url: Parts, excludeFragment = false): string => {
  let out = url.scheme + ":"
  if (url.host !== null) {
    out += "//"
    if (includesCredentials(url)) {
      out += url.username
      if (url.password !== "") out += ":" + url.password
      out += "@"
    }
    out += url.host
    if (url.port !== null) out += ":" + url.port
  } else if (typeof url.path !== "string" && url.path.length > 1 && url.path[0] === "") {
    out += "/."
  }
  out += serializePath(url)
  if (url.query !== null) out += "?" + url.query
  if (!excludeFragment && url.fragment !== null) out += "#" + url.fragment
  return out
}

// -- application/x-www-form-urlencoded

const formSafe = /[*\-._0-9A-Za-z]/

const formEncode = (s: string): string => {
  let out = ""
  for (const b of encoder.encode(s)) {
    const ch = String.fromCharCode(b)
    out += b === 0x20 ? "+" : formSafe.test(ch) ? ch : hexByte(b)
  }
  return out
}

const formDecode = (s: string): string => decodeUtf8(percentDecode(encoder.encode(s.replace(/\+/g, " "))))

const parseForm = (input: string): Array<[string, string]> => {
  const out: Array<[string, string]> = []
  for (const seq of input.split("&")) {
    if (seq === "") continue
    const eq = seq.indexOf("=")
    const name = eq === -1 ? seq : seq.slice(0, eq)
    const value = eq === -1 ? "" : seq.slice(eq + 1)
    out.push([formDecode(name), formDecode(value)])
  }
  return out
}

const serializeForm = (list: ReadonlyArray<readonly [string, string]>) =>
  list.map(([k, v]) => formEncode(k) + "=" + formEncode(v)).join("&")

const toUsv = (value: unknown) =>
  String(value).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD")

export class URLSearchParams {
  #list: Array<[string, string]> = []
  #url: URL | undefined

  constructor(
    init?: string | URLSearchParams | Iterable<readonly [string, string]> | Record<string, string> | undefined
  ) {
    if (init === undefined || init === null) return
    if (typeof init === "object" || typeof init === "function") {
      if (typeof (init as Iterable<unknown>)[Symbol.iterator] === "function") {
        for (const pair of init as Iterable<Iterable<unknown>>) {
          const items = Array.from(pair)
          if (items.length !== 2) throw new TypeError("URLSearchParams: each pair must have exactly two items")
          this.#list.push([toUsv(items[0]), toUsv(items[1])])
        }
      } else {
        for (const key of Object.keys(init)) {
          this.#list.push([toUsv(key), toUsv((init as Record<string, unknown>)[key])])
        }
      }
    } else {
      const s = toUsv(init)
      this.#list = parseForm(s.startsWith("?") ? s.slice(1) : s)
    }
  }

  /** @internal */
  static linked(url: URL, query: string | null): URLSearchParams {
    const params = new URLSearchParams()
    params.#url = url
    params.#list = query === null ? [] : parseForm(query)
    return params
  }

  /** @internal */
  static reset(params: URLSearchParams, query: string | null) {
    params.#list = query === null ? [] : parseForm(query)
  }

  #update() {
    if (this.#url !== undefined) URL.setQuery(this.#url, serializeForm(this.#list))
  }

  get size(): number {
    return this.#list.length
  }

  append(name: string, value: string): void {
    this.#list.push([toUsv(name), toUsv(value)])
    this.#update()
  }

  delete(name: string, value?: string): void {
    const n = toUsv(name)
    const v = value === undefined ? undefined : toUsv(value)
    this.#list = this.#list.filter(([k, x]) => !(k === n && (v === undefined || x === v)))
    this.#update()
  }

  get(name: string): string | null {
    const n = toUsv(name)
    return this.#list.find(([k]) => k === n)?.[1] ?? null
  }

  getAll(name: string): Array<string> {
    const n = toUsv(name)
    return this.#list.filter(([k]) => k === n).map(([, v]) => v)
  }

  has(name: string, value?: string): boolean {
    const n = toUsv(name)
    const v = value === undefined ? undefined : toUsv(value)
    return this.#list.some(([k, x]) => k === n && (v === undefined || x === v))
  }

  set(name: string, value: string): void {
    const n = toUsv(name)
    const v = toUsv(value)
    const i = this.#list.findIndex(([k]) => k === n)
    if (i === -1) {
      this.#list.push([n, v])
    } else {
      this.#list[i][1] = v
      this.#list = this.#list.filter(([k], j) => j <= i || k !== n)
    }
    this.#update()
  }

  sort(): void {
    const units = (s: string) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i))
    this.#list = this.#list
      .map((pair, i) => [pair, i] as const)
      .sort(([a, i], [b, j]) => {
        const x = units(a[0])
        const y = units(b[0])
        for (let k = 0; k < Math.min(x.length, y.length); k++) if (x[k] !== y[k]) return x[k] - y[k]
        return x.length - y.length || i - j
      })
      .map(([pair]) => pair)
    this.#update()
  }

  forEach(callback: (value: string, key: string, parent: URLSearchParams) => void, thisArg?: unknown): void {
    for (const [k, v] of this.#list.slice()) callback.call(thisArg, v, k, this)
  }

  *entries(): IterableIterator<[string, string]> {
    for (const [k, v] of this.#list) yield [k, v]
  }

  *keys(): IterableIterator<string> {
    for (const [k] of this.#list) yield k
  }

  *values(): IterableIterator<string> {
    for (const [, v] of this.#list) yield v
  }

  [Symbol.iterator](): IterableIterator<[string, string]> {
    return this.entries()
  }

  toString(): string {
    return serializeForm(this.#list)
  }

  get [Symbol.toStringTag]() {
    return "URLSearchParams"
  }
}

const parseOrThrow = (url: string, base?: string | URL): Parts => {
  let baseParts: Parts | null = null
  if (base !== undefined) {
    const b = basicParse(toUsv(base), null)
    if (b === FAILURE) throw new TypeError(`Invalid base URL: ${String(base)}`)
    baseParts = b
  }
  const parts = basicParse(toUsv(url), baseParts)
  if (parts === FAILURE) throw new TypeError(`Invalid URL: ${String(url)}`)
  return parts
}

export class URL {
  #parts: Parts
  #params: URLSearchParams | undefined

  constructor(url: string | URL, base?: string | URL) {
    this.#parts = parseOrThrow(String(url), base)
  }

  static canParse(url: string | URL, base?: string | URL): boolean {
    try {
      parseOrThrow(String(url), base)
      return true
    } catch {
      return false
    }
  }

  static parse(url: string | URL, base?: string | URL): URL | null {
    try {
      return new URL(url, base)
    } catch {
      return null
    }
  }

  /** @internal */
  static setQuery(url: URL, query: string) {
    url.#parts.query = query === "" ? null : query
  }

  #reparse(input: string, state: number) {
    const copy = { ...this.#parts, path: typeof this.#parts.path === "string" ? this.#parts.path : this.#parts.path.slice() }
    if (basicParse(input, null, copy, state) !== FAILURE) this.#parts = copy
  }

  get href(): string {
    return serialize(this.#parts)
  }

  set href(value: string) {
    this.#parts = parseOrThrow(value)
    if (this.#params !== undefined) URLSearchParams.reset(this.#params, this.#parts.query)
  }

  get origin(): string {
    const { host, port, scheme } = this.#parts
    if (scheme === "blob") {
      const inner = URL.parse(serializePath(this.#parts))
      return inner !== null && (inner.protocol === "http:" || inner.protocol === "https:") ? inner.origin : "null"
    }
    if (isSpecial(scheme) && scheme !== "file") return `${scheme}://${host}${port === null ? "" : ":" + port}`
    return "null"
  }

  get protocol(): string {
    return this.#parts.scheme + ":"
  }

  set protocol(value: string) {
    this.#reparse(toUsv(value) + ":", SCHEME_START)
  }

  get username(): string {
    return this.#parts.username
  }

  set username(value: string) {
    if (this.#noCredentials()) return
    this.#parts.username = encodeString(toUsv(value), userinfoSet)
  }

  get password(): string {
    return this.#parts.password
  }

  set password(value: string) {
    if (this.#noCredentials()) return
    this.#parts.password = encodeString(toUsv(value), userinfoSet)
  }

  #noCredentials() {
    return this.#parts.host === null || this.#parts.host === "" || this.#parts.scheme === "file"
  }

  get host(): string {
    const { host, port } = this.#parts
    return host === null ? "" : port === null ? host : `${host}:${port}`
  }

  set host(value: string) {
    if (typeof this.#parts.path === "string") return
    this.#reparse(toUsv(value), HOST)
  }

  get hostname(): string {
    return this.#parts.host ?? ""
  }

  set hostname(value: string) {
    if (typeof this.#parts.path === "string") return
    this.#reparse(toUsv(value), HOSTNAME)
  }

  get port(): string {
    return this.#parts.port === null ? "" : String(this.#parts.port)
  }

  set port(value: string) {
    if (this.#noCredentials()) return
    const v = toUsv(value)
    if (v === "") this.#parts.port = null
    else this.#reparse(v, PORT)
  }

  get pathname(): string {
    return serializePath(this.#parts)
  }

  set pathname(value: string) {
    if (typeof this.#parts.path === "string") return
    const copy = { ...this.#parts, path: [] }
    if (basicParse(toUsv(value), null, copy, PATH_START) !== FAILURE) this.#parts = copy
  }

  get search(): string {
    const q = this.#parts.query
    return q === null || q === "" ? "" : "?" + q
  }

  set search(value: string) {
    const v = toUsv(value)
    if (v === "") {
      this.#parts.query = null
    } else {
      const input = v.startsWith("?") ? v.slice(1) : v
      this.#parts.query = ""
      basicParse(input, null, this.#parts, QUERY)
    }
    if (this.#params !== undefined) URLSearchParams.reset(this.#params, this.#parts.query)
  }

  get searchParams(): URLSearchParams {
    return this.#params ??= URLSearchParams.linked(this, this.#parts.query)
  }

  get hash(): string {
    const f = this.#parts.fragment
    return f === null || f === "" ? "" : "#" + f
  }

  set hash(value: string) {
    const v = toUsv(value)
    if (v === "") {
      this.#parts.fragment = null
      return
    }
    this.#parts.fragment = ""
    basicParse(v.startsWith("#") ? v.slice(1) : v, null, this.#parts, FRAGMENT)
  }

  toString(): string {
    return this.href
  }

  toJSON(): string {
    return this.href
  }

  get [Symbol.toStringTag]() {
    return "URL"
  }
}

/** Defines `URL` and `URLSearchParams` when the engine lacks them. */
export const installGlobals = (): void => {
  const g = globalThis as Record<string, unknown>
  for (const [name, value] of [["URL", URL], ["URLSearchParams", URLSearchParams]] as const) {
    if (typeof g[name] !== "function") {
      Object.defineProperty(g, name, { value, writable: true, configurable: true, enumerable: false })
    }
  }
}
