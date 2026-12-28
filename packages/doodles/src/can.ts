// A tin can, as an actual cylinder: a rolled seam at the bottom, a rolled lip at
// the mouth, pressed ribs round the middle, and a dark inside.
import { ragged, shift, type P, type Sketch } from './sketch.ts'

type V = [number, number, number] // x right, y down, z toward the viewer
const LIGHT: V = unit([-0.55, -0.72, 0.42])

export type Can = {
  /** Where a string through the hole in the bottom comes into view. */
  hole: P
  outline: P[]
}

/** `at` is the middle of the bottom; `axis` points from there out of the mouth. */
export function can(s: Sketch, at: P, axis: V, o: { r?: number; len?: number; shadow?: P; label?: boolean } = {}): Can {
  const { r = 40, len = 88, shadow = [15, 17], label = false } = o
  const a = unit(axis)
  const flat = Math.hypot(a[0], a[1]) || 1e-6
  const u: V = [-a[1] / flat, a[0] / flat, 0]
  const v = cross(a, u)
  if (v[2] < 0) v.forEach((x, i) => (v[i] = -x))
  // Half of each ring faces us: the angles from 0 to pi. The other half shows only inside the mouth.
  const point = (t: number, th: number, rad = r): P => {
    const [c, n] = [Math.cos(th) * rad, Math.sin(th) * rad]
    return [at[0] + a[0] * t + u[0] * c + v[0] * n, at[1] + a[1] * t + u[1] * c + v[1] * n]
  }
  const arc = (t: number, from: number, to: number, rad = r, n = 22): P[] => Array.from({ length: n + 1 }, (_, i) => point(t, from + ((to - from) * i) / n, rad))
  const PI = Math.PI

  const open = a[2] > 0 // whether we can see into the mouth
  const outline: P[] = open ? [...arc(1, 0, PI, r + 2), ...arc(len, PI, 2 * PI, r + 2.5)] : [...arc(len, 0, PI, r + 2.5), ...arc(1, PI, 2 * PI, r + 2)]
  const mouth = arc(len, 0, 2 * PI, r - 1.5, 40)
  const inMouth = (x: number, y: number) => within(mouth, x, y)

  // The shadow on the page, under everything.
  const cast = shift(outline, shadow[0], shadow[1])
  s.hatch(cast, -0.95, 4.2, (x, y) => !within(outline, x, y), 0.55)
  s.hatch(cast, 0.5, 4.6, (x, y) => !within(outline, x, y) && within(shift(outline, shadow[0] * 0.55, shadow[1] * 0.55), x, y), 0.5)
  s.lift(outline)

  // Contours: the lip first, since everything else hangs from it.
  if (open) {
    s.line(arc(len, -0.4, 2 * PI - 0.35, r + 2.5, 44), { retrace: true, bead: true })
    s.line(arc(len, 0.5, 2 * PI + 0.55, r - 1.5, 40), { w: 1.15 })
  } else {
    s.line(arc(len, -0.1, PI + 0.1, r + 2.5), { retrace: true, bead: true })
  }
  s.line(arc(len - 5, 0.03, PI - 0.03, r + 2), { w: 1.05, op: 0.8 })
  s.line([point(len - 5, 0), point(len / 2, 0), point(7, 0)], { retrace: true, bead: true })
  s.line([point(len - 5, PI), point(len / 2, PI), point(7, PI)], { retrace: true, bead: true })
  s.line(arc(6.5, 0, PI, r + 1), { w: 1.05, op: 0.8 })
  s.line(arc(1, -0.12, PI + 0.12, r + 2), { retrace: true, bead: true })

  // Pressed ribs. Each is a pair: the lit edge is thin, the shaded one firm.
  const ribs = label ? [0.72, 0.81] : [0.27, 0.37, 0.47, 0.57, 0.67]
  for (const k of ribs) {
    s.line(arc(len * k, 0.02, PI - 0.02), { w: 1.05, op: 0.78 })
    s.line(arc(len * k + 2.6, 0.12, PI - 0.3), { w: 0.8, op: 0.45 })
  }
  if (label) {
    // What is left of the paper label, torn along one side.
    const torn = Array.from({ length: 19 }, (_, i): P => {
      const th = 0.04 + (i / 18) * (PI - 0.08)
      return point(len * (0.6 + 0.035 * Math.sin(i * 2.3) + 0.028 * Math.sin(i * 5.1 + 1)), th, r + 0.6)
    })
    s.line(torn, { w: 1.1, op: 0.88 })
    s.line(arc(len * 0.17, 0.03, PI - 0.03, r + 0.6), { w: 1.05, op: 0.85 })
    for (const [k, from, to] of [[0.47, 0.8, 2.3], [0.39, 0.95, 2.05], [0.31, 0.85, 1.7]] as const) s.line(arc(len * k, from, to, r + 0.6, 10), { w: 1, op: 0.62, wob: 0.8 })
  }

  // Tone. Across the can, `side` runs from -1 to 1, and gives the angle the surface faces.
  const lit = (x: number, y: number) => {
    const side = Math.max(-1, Math.min(1, ((x - at[0]) * u[0] + (y - at[1]) * u[1]) / r))
    const up = Math.sqrt(1 - side * side)
    const facing = u.map((c, i) => c * side + v[i]! * up) as V
    const bounce = Math.max(0, Math.abs(side) - 0.86) * 1.7 // light coming back off the page
    return 0.16 + 0.84 * Math.max(0, dot(facing, LIGHT)) + bounce + ragged(x, y, 0.2)
  }
  const body = (x: number, y: number) => within(outline, x, y) && !(open && within(arc(len, 0, 2 * PI, r + 2.5, 40), x, y))
  const slant = Math.atan2(a[1], a[0])
  s.hatch(outline, slant + 1.18, 3.3, (x, y) => body(x, y) && lit(x, y) < 0.6, 0.66)
  s.hatch(outline, slant - 0.72, 3.5, (x, y) => body(x, y) && lit(x, y) < 0.42, 0.62)
  s.hatch(outline, slant + 0.25, 3.7, (x, y) => body(x, y) && lit(x, y) < 0.27, 0.6)

  // Inside: the ribs again on the far wall, then dark, except where light reaches in.
  if (open) {
    for (const back of [9, 17, 26]) {
      const seen = arc(len - back, PI + 0.1, 2 * PI - 0.1, r - 1.5, 30).filter(([x, y]) => inMouth(x, y))
      if (seen.length > 3) s.line(seen, { w: 0.95, op: 0.6 })
    }
    const m = point(len, 0, 0)
    const depth = (x: number, y: number) => ((x - m[0]) * LIGHT[0] + (y - m[1]) * LIGHT[1]) / r // + is the side nearer the light: in shade
    s.hatch(mouth, slant + 1.05, 3, (x, y) => inMouth(x, y) && depth(x, y) > -0.62 + ragged(x, y, 0.3), 0.78)
    s.hatch(mouth, slant - 0.6, 3.1, (x, y) => inMouth(x, y) && depth(x, y) > -0.34 + ragged(x, y, 0.3), 0.74)
    s.hatch(mouth, slant + 0.2, 3.2, (x, y) => inMouth(x, y) && depth(x, y) > -0.02 + ragged(x, y, 0.3), 0.7)
  }

  const end = Math.max(0, a[2]) * r - 1
  return { hole: [at[0] - (a[0] / flat) * end, at[1] - (a[1] / flat) * end], outline }
}

function unit(p: V): V {
  const l = Math.hypot(...p)
  return [p[0] / l, p[1] / l, p[2] / l]
}
function cross(a: V, b: V): V {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function dot(a: V, b: V): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function within(poly: P[], x: number, y: number): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i]!, poly[j]!]
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit
  }
  return hit
}
