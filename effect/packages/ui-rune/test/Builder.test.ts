import { describe, expect, it } from "@effect/vitest"
import * as View from "effect/ui/View"
import { Rune } from "../src/index.ts"

// The `h` a view gets, which Effect's types keep to itself.
const h = (View as unknown as { readonly makeHelper: (props: {}, vocabulary: typeof Rune) => Rune.H<string> }).makeHelper({}, Rune)
const built = (b: View.ElementBuilder<any, any, any, any>) => View.build(b, [])

describe("Rune's builders", () => {
  it("leave the builder they are chained from as it was", () => {
    const base = h.row.style({ gap: 4 })
    const [a, b] = [base.key("a").style({ gap: 8 }).on("press", "a"), base.style({ pad: 2 }).children(h.text("b"))]
    expect(built(base)).toMatchObject({ elementKey: undefined, props: { gap: 4 }, handlers: {}, children: [] })
    expect(built(a)).toMatchObject({ elementKey: "a", props: { gap: 8 }, handlers: { press: "a" }, children: [] })
    expect(built(b)).toMatchObject({ elementKey: undefined, props: { gap: 4, pad: 2 }, handlers: {} })
    expect(built(h.row)).toMatchObject({ tag: "row", props: {}, handlers: {}, children: [] })
  })

  it("build the node Effect's own methods build", () => {
    // Effect's copy, on a builder holding every field.
    const effects = new View.ContainerBuilder<string, never, any, any>("row")
      .key("k").props({ gap: 4, fill: "bg" }).prop("fill", "card")
      .on("press", "p").on("hover", "h", { preventDefault: true }).on("press", "again")
      .children("text", h.text("t"), false, [h.col, null])
    const rune = h.text.key("k").style({ gap: 4, fill: "bg" } as any).prop("fill", "card")
      .on("press", "p").on("hover", "h", { preventDefault: true }).on("press", "again")
      .children("text", h.text("t"), false, [h.col as any, null])
    expect({ ...built(rune), tag: "row" }).toEqual(built(effects))
  })

  it("take an option away with undefined, and keep the rest", () => {
    const b = h.row.style({ gap: 4, pad: 2 }).style({ gap: undefined, fill: "bg" })
    expect(Object.keys(built(b).props)).toEqual(["pad", "fill"])
    expect(Object.keys(built(h.row.style({ gap: undefined })).props)).toEqual([])
  })

  it("don't share the options they were given", () => {
    const options = { gap: 4 }
    const b = h.row.style(options)
    options.gap = 8
    expect(built(b).props).toEqual({ gap: 4 })
  })

  it("refuse text where Rune draws none, however it comes", () => {
    expect(() => h.row("text" as any)).toThrow(/can't hold text in the rune vocabulary/)
    expect(() => h.row(["text"] as any)).toThrow(/text goes inside text, span/)
    // A slot is told, to refuse what it is given later.
    const [, slot] = built(h.row(h.text("text"), { _tag: "Outlet", name: "rest" })).children
    expect(slot).toMatchObject({ _tag: "Outlet", name: "rest", noText: expect.stringContaining("can't hold text") })
  })

  it("wrap and take parts like any builder", () => {
    const framed = h.input.forward((node) => h.row.style({ pad: 2 }).children(node))
    const frame = built(framed.style({ w: 100 }).on("input", "typed").key("k"))
    expect(frame).toMatchObject({ tag: "row", elementKey: "k", props: { pad: 2 } })
    expect(frame.children[0]).toMatchObject({ tag: "input", props: { w: 100 }, handlers: { input: "typed" } })
  })
})
