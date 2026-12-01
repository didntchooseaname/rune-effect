/** What window listeners report while a test fires a window event. */
export interface Heard {
  heard: boolean
  handled: boolean
}

let current: Heard | undefined

/** Runs `fire` and returns its result with what the listeners it reached reported. */
export const observe = <A>(fire: () => A): readonly [A, Heard] => {
  const outer = current
  const own: Heard = current = { heard: false, handled: false }
  try {
    return [fire(), own]
  } finally {
    current = outer
  }
}

/** Called by a window listener as it runs, with whether it produced a message. */
export const hear = (handled: boolean): void => {
  if (current === undefined) return
  current.heard = true
  if (handled) current.handled = true
}
