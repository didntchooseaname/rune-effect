export type SnapPoint = number | string

export interface Snap {
  readonly point: SnapPoint
  readonly height: number
}

const REM = 16

/**
 * Points a snap point shows in a viewport `viewport` points tall: a number up to 1 is a share
 * of it, a larger one points, a string `px` or `rem`. `null` while it can't tell.
 */
export const snapHeight = (point: SnapPoint, viewport: number): number | null => {
  if (typeof point === "number") return point <= 1 ? (viewport > 0 ? point * viewport : null) : point
  const m = /^\s*(\d+(?:\.\d+)?)\s*(px|rem)\s*$/.exec(point)
  return m === null ? null : Number(m[1]) * (m[2] === "rem" ? REM : 1)
}

/** The snap points with their heights, lowest first, each height once. */
export const snapsOf = (points: ReadonlyArray<SnapPoint>, viewport: number): ReadonlyArray<Snap> => {
  const out: Array<Snap> = []
  for (const point of points) {
    const height = snapHeight(point, viewport)
    if (height !== null && !out.some((s) => s.height === height)) out.push({ point, height })
  }
  return out.sort((a, b) => a.height - b.height)
}

/** Where a drawer released showing `visible` points rests: the nearest snap point, or `null` (closed) past the lowest. */
export const restingSnap = (snaps: ReadonlyArray<Snap>, visible: number): Snap | null => {
  let best: Snap | null = null
  let distance = Math.max(0, visible)
  for (const snap of snaps) {
    const d = Math.abs(snap.height - visible)
    if (d < distance) {
      best = snap
      distance = d
    }
  }
  return best
}
