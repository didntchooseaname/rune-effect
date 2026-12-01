import { describe, expect, it } from "vitest"
import { URL as RuneURL, URLSearchParams as RuneSearchParams } from "../src/internal/url.ts"

const fields = ["href", "origin", "protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash"] as const

const view = (u: { readonly [K in (typeof fields)[number]]: string }) => Object.fromEntries(fields.map((f) => [f, u[f]]))

const parse = <A>(f: () => A): A | "failure" => {
  try {
    return f()
  } catch {
    return "failure"
  }
}

const cases: ReadonlyArray<readonly [string, string?]> = [
  ["http://example.com"],
  ["HTTP://EXAMPLE.COM:80/a/b?c=d#e"],
  ["https://user:pa%20ss@example.com:8443/p?q=1&r=two#frag"],
  ["https://example.com/a/./b/../c/%2e%2E/d"],
  ["http://example.com/ space/\"quote\"/<>/`tick`/{x}"],
  ["http://example.com/?q=a b&c='d'#f g"],
  ["ws://localhost:8080/socket"],
  ["wss://example.com:443/x"],
  ["http://127.0.0.1:3000/"],
  ["http://0x7f.1/"],
  ["http://[::1]:8080/path"],
  ["http://[2001:db8:0:0:0:0:2:1]/"],
  ["http://[::ffff:192.168.0.1]/"],
  ["http://bücher.example/straße"],
  ["http://EXAMPLE.com./trailing"],
  ["http:example.com/no-slashes"],
  ["http:\\\\example.com\\back\\slashes"],
  ["  http://example.com/trim  "],
  ["http://ex\tam\nple.com/"],
  ["file:///home/user/a%20b.txt"],
  ["file:///C:/Windows/x"],
  ["file://localhost/etc/hosts"],
  ["file:/single/slash"],
  ["mailto:someone@example.com?subject=hi"],
  ["data:text/plain,hello world#x"],
  ["foo://host/path?q#f"],
  ["foo:/path/only"],
  ["blob:https://example.com/uuid"],
  ["javascript:alert(1)"],
  ["sc://ñ.test/"],
  ["http://example.com:65536/"],
  ["http://exa mple.com/"],
  ["http://[::1/"],
  ["http://user@/"],
  ["not a url"],
  ["//example.com/x", "https://base.org/a/b"],
  ["/abs?x", "https://base.org/a/b?y#z"],
  ["rel/path", "https://base.org/a/b"],
  ["../up", "https://base.org/a/b/c"],
  ["?only=query", "https://base.org/a/b?y#z"],
  ["#only-hash", "https://base.org/a/b?y#z"],
  ["", "https://base.org/a/b?y#z"],
  ["C:/drive", "file:///base/dir"],
  ["sibling", "file:///base/dir/file"],
  ["x", "mailto:a@b"],
  ["#frag", "mailto:a@b"],
  ["http://other.com/", "https://base.org/"],
  ["https:relative", "https://base.org/a/b"]
]

describe("URL", () => {
  it.each(cases)("parses %j like the platform URL", (raw, base) => {
    const input = String(raw)
    const want = parse(() => view(base === undefined ? new URL(input) : new URL(input, base)))
    const got = parse(() => view(base === undefined ? new RuneURL(input) : new RuneURL(input, base)))
    expect(got).toEqual(want)
  })

  it("applies setters like the platform URL", () => {
    const edits: ReadonlyArray<readonly [string, (typeof fields)[number], string]> = [
      ["https://a.com/x?y#z", "search", "q=1 2"],
      ["https://a.com/x?y#z", "search", ""],
      ["https://a.com/x?y#z", "hash", "frag ment"],
      ["https://a.com/x?y#z", "hash", ""],
      ["https://a.com/x?y#z", "pathname", "/new path/../p"],
      ["https://a.com/x", "port", "8443"],
      ["https://a.com:8443/x", "port", "443"],
      ["https://a.com/x", "hostname", "b.org"],
      ["https://a.com/x", "host", "b.org:81"],
      ["https://a.com/x", "username", "us er"],
      ["https://a.com/x", "password", "p@ss"],
      ["https://a.com/x", "protocol", "http"],
      ["https://a.com/x", "protocol", "foo"],
      ["file:///", "pathname", "/tmp/a b#c?d"],
      ["mailto:a@b", "pathname", "/ignored"]
    ]
    for (const [href, field, value] of edits) {
      const a = new URL(href)
      const b = new RuneURL(href)
      ;(a as any)[field] = value
      ;(b as any)[field] = value
      expect(view(b), `${href} ${field}=${value}`).toEqual(view(a))
    }
  })

  it("keeps searchParams and search in sync", () => {
    const u = new RuneURL("https://a.com/p?x=1&y=2#h")
    u.searchParams.append("z", "a b&c")
    expect(u.href).toBe("https://a.com/p?x=1&y=2&z=a+b%26c#h")
    u.search = "?k=v"
    expect([...u.searchParams]).toEqual([["k", "v"]])
    u.searchParams.delete("k")
    expect(u.href).toBe("https://a.com/p#h")
  })
})

describe("URLSearchParams", () => {
  const inputs = ["a=1&b=2&a=3", "?x=%20y+z&empty=&flag", "q=%E2%9C%93&bad=%zz&plus=a+b", "", "=&&="]
  it.each(inputs)("parses and serializes %j like the platform", (input) => {
    const want = new URLSearchParams(input)
    const got = new RuneSearchParams(input)
    expect([...got]).toEqual([...want])
    expect(got.toString()).toBe(want.toString())
  })

  it("supports the mutation methods", () => {
    const want = new URLSearchParams([["b", "2"], ["a", "1"], ["b", "3"]])
    const got = new RuneSearchParams([["b", "2"], ["a", "1"], ["b", "3"]])
    for (const p of [want, got]) {
      p.set("b", "x")
      p.append("c", "~!*'()")
      p.sort()
    }
    expect(got.toString()).toBe(want.toString())
    expect(got.getAll("b")).toEqual(want.getAll("b"))
    expect(got.has("c")).toBe(true)
    expect(new RuneSearchParams({ k: "v", w: "x y" }).toString()).toBe("k=v&w=x+y")
  })
})
