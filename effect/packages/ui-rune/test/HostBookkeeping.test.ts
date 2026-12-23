import { describe, expect, it } from "@effect/vitest"
import { RuneHost } from "../src/index.ts"
import { events } from "../src/internal/protocol.ts"
import { recording } from "../src/internal/transport.ts"

describe("the host", () => {
  const handlers = (names: ReadonlyArray<string>) => Object.fromEntries(names.map((name) => [name, true]))

  it("says which events an element answers only when they change", () => {
    const rec = recording()
    const { host, root } = RuneHost.makeHost(rec.transport)
    const row = host.createElement("row", {})
    const hear = (...names: ReadonlyArray<string>) => host.setEvents(row, handlers(names), () => true, {})
    hear("press")
    host.insertBefore(root, row, undefined)
    hear("press")
    hear("press", "hover")
    hear()
    hear()
    const sent = rec.ops.filter((op) => op[0] === "events").map((op) => op[2])
    expect(sent).toEqual([2 ** events.press, 2 ** events.press + 2 ** events.hover, 0])
  })

  it("forgets the handlers of what is off the tree at a commit, and keeps those of what moved", () => {
    const rec = recording()
    const { host, root } = RuneHost.makeHost(rec.transport)
    const heard: Array<string> = []
    const make = (name: string) => {
      const n = host.createElement("row", {})
      host.setEvents(n, handlers(["press"]), () => void heard.push(name) as unknown as boolean, {})
      return n
    }
    const [box, moved, gone, never] = [host.createElement("col", {}), make("moved"), make("gone"), make("never placed")]
    const [apart, inside] = [host.createElement("col", {}), make("in what was never placed")]
    host.insertBefore(apart, inside, undefined)
    for (const n of [box, gone, moved]) host.insertBefore(root, n, undefined)
    host.commit!()
    host.remove(moved)
    host.remove(gone)
    host.insertBefore(box, moved, undefined)
    host.commit!()
    for (const n of [moved, gone, never, inside]) rec.send(n.id, "press")
    expect(heard).toEqual(["moved"])
  })
})
