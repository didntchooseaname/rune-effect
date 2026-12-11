import { events } from "../../ui-rune/src/internal/protocol.ts"

/** Whether the element with this `id` has a handler for `event`, by the last event mask sent for it. */
export const listens = (
  t: { readonly ops: ReadonlyArray<ReadonlyArray<unknown>>; readonly find: (id: string) => number | undefined },
  id: string,
  event: keyof typeof events
): boolean => {
  const node = t.find(id)
  let mask = 0
  let high = 0
  for (const op of t.ops) {
    if (op[0] === "events" && op[1] === node) {
      mask = op[2] as number
      high = (op[3] as number | undefined) ?? 0
    }
  }
  const bit = events[event]
  return bit < 53 ? Math.floor(mask / 2 ** bit) % 2 === 1 : Math.floor(high / 2 ** (bit - 53)) % 2 === 1
}
