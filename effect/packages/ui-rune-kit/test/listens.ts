import { events } from "../../ui-rune/src/internal/protocol.ts"

/** Whether the element with this `id` has a handler for `event`, by the last event mask sent for it. */
export const listens = (
  t: { readonly ops: ReadonlyArray<ReadonlyArray<unknown>>; readonly find: (id: string) => number | undefined },
  id: string,
  event: keyof typeof events
): boolean => {
  const node = t.find(id)
  let mask = 0
  for (const op of t.ops) if (op[0] === "events" && op[1] === node) mask = op[2] as number
  return Math.floor(mask / 2 ** events[event]) % 2 === 1
}
