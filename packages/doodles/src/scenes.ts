import type { Gfx } from '../anidoodle/core.ts'
import { smooth } from '../anidoodle/gallery.ts'
import { can } from './can.ts'
import { shift, Sketch, type P } from './sketch.ts'

/** A picture: marks drawn once, plus a few that are redrawn while something moves. */
export type Scene = {
  W: number
  H: number
  /** Seconds it takes to sketch. */
  intro: number
  still: Sketch
  /** Moving marks. `t` is seconds since the sketch was finished, and 0 must look finished too. */
  live?: (pen: Pen, t: number, tight: number) => void
  /** Seconds after which nothing moves any more, if it ever stops. */
  rests?: number
  /** Seconds until something moves again, for pictures that are still most of the time. */
  nap?: (t: number) => number
}
export type Pen = { g: Gfx; line: (pts: P[], w?: number, op?: number, seed?: number) => void; lift: (pts: P[]) => void }

const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k))

/** Distance along a polyline to a place and direction on it. */
function ruler(path: P[]) {
  const at = [0]
  for (let i = 1; i < path.length; i++) at.push(at[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]))
  const total = at.at(-1)!
  return {
    total,
    find(d: number): { p: P; dir: P } {
      let i = 1
      while (i < path.length - 1 && at[i]! < d) i++
      const [a, b] = [path[i - 1]!, path[i]!]
      const l = at[i]! - at[i - 1]! || 1
      const f = Math.max(0, Math.min(1, (d - at[i - 1]!) / l))
      return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }
    },
  }
}

/** Cotton string: two edges and the twist between them, with a thin shadow beside it. */
function twine(pen: Pen, path: P[], shade = 1) {
  const r = ruler(path)
  const side = (k: number, step = 9) => {
    const out: P[] = []
    for (let d = 0; d <= r.total; d += step) {
      const { p, dir } = r.find(d)
      out.push([p[0] - dir[1] * k, p[1] + dir[0] * k])
    }
    return out
  }
  if (shade) pen.line(shift(side(0), 5, 7), 1.1, 0.22, 11)
  pen.line(side(-1.7), 1.05, 0.9, 12)
  pen.line(side(1.7), 1.05, 0.9, 13)
  let k = 0
  for (let d = 3; d < r.total - 2; d += 5.2) {
    const { p, dir } = r.find(d)
    pen.line([[p[0] - dir[0] * 1.7 + dir[1] * 1.6, p[1] - dir[1] * 1.7 - dir[0] * 1.6], [p[0] + dir[0] * 1.7 - dir[1] * 1.6, p[1] + dir[1] * 1.7 + dir[0] * 1.6]], 0.85, 0.7, 20 + (k++ % 9))
  }
}

/** A square of notebook paper folded over the string, with "hi" on it. */
function note(pen: Pen, p: P, dir: P) {
  const tilt = Math.max(-0.5, Math.min(0.5, Math.atan2(dir[1], dir[0]))) - 0.06
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)]
  const on = (pts: P[]): P[] => pts.map(([x, y]) => [p[0] + x * c - y * s, p[1] + x * s + y * c])
  const front: P[] = [[-20, -7], [20, -8], [21, 23], [-19, 25]]
  const back: P[] = [[-18, -8], [-15, -15], [23, -16], [20, -8]]
  for (let i = 0; i < 9; i++) pen.line(on([[-13 + i * 4.4, 27], [-17 + i * 4.4, 31.5]]), 0.9, 0.45, 60 + i)
  for (let i = 0; i < 6; i++) pen.line(on([[23, -4 + i * 4.6], [27, -1 + i * 4.6]]), 0.9, 0.45, 70 + i)
  pen.lift(on(back))
  pen.lift(on(front))
  pen.line(on([back[0]!, back[1]!]), 1.1, 0.85, 39)
  pen.line(on([back[1]!, back[2]!]), 1.1, 0.85, 40)
  pen.line(on([back[2]!, back[3]!]), 1.1, 0.85, 41)
  for (let i = 0; i < 8; i++) pen.line(on([[-13 + i * 4.4, -9], [-10.5 + i * 4.4, -14.5]]), 0.85, 0.55, 80 + i)
  pen.line(on([front[0]!, front[1]!]), 1.25, 0.92, 42)
  pen.line(on([front[1]!, front[2]!]), 1.25, 0.92, 43)
  pen.line(on([front[2]!, front[3]!]), 1.25, 0.92, 44)
  pen.line(on([front[3]!, front[0]!]), 1.25, 0.92, 45)
  pen.line(on([[-8, -1], [-8.6, 8], [-9, 17]]), 1.6, 0.95, 46)
  pen.line(on([[-8.8, 11], [-5, 6.4], [-1.4, 8.6], [-1.4, 16.6]]), 1.6, 0.95, 47)
  pen.line(on([[5, 7.4], [5, 12], [5.6, 16.6]]), 1.6, 0.95, 48)
  pen.line(on([[5, 1.6], [5.9, 2.4]]), 2, 0.95, 49)
}

/** Two tin cans and a string: the oldest private line there is. The note goes across and comes back. */
export function phone(): Scene {
  const s = new Sketch(3)
  const left = can(s, [128, 118], [-0.78, 0.2, 0.55], { label: true })
  const right = can(s, [394, 116], [0.74, -0.36, 0.52])
  const [a, b] = [left.hole, right.hole]
  const slack: P[] = [a, [a[0] + 34, a[1] + 14], [a[0] + 78, a[1] + 66], [262, 196], [b[0] - 70, b[1] + 42], [b[0] - 26, b[1] + 16], b]
  return {
    W: 520,
    H: 232,
    intro: 2.6,
    still: s,
    live(pen, t, tight) {
      const go = 2.6 // seconds to cross, then a rest at the other end
      const lap = tight > 0.5 ? go + 0.5 : go + 4
      const n = Math.floor(t / lap)
      const k = ease((t - n * lap) / go)
      const along = 0.16 + 0.68 * (n % 2 ? 1 - k : k)
      const path = slack.map(([x, y], i): P => {
        const f = i / (slack.length - 1)
        const straight: P = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f + Math.sin(f * Math.PI) * 7]
        return [x + (straight[0] - x) * tight, y + (straight[1] - y) * tight]
      })
      const curve = smooth(path, false, 14)
      twine(pen, curve)
      const r = ruler(curve)
      const { p, dir } = r.find(r.total * along)
      note(pen, p, dir)
    },
  }
}

/** A folded dart, flying a loop, with the dashes it leaves behind. */
export function plane(): Scene {
  const loop = smooth([[-50, 150], [60, 132], [150, 104], [228, 60], [250, 26], [214, 16], [196, 52], [238, 92], [320, 96], [410, 66], [480, 34], [560, 0]], false, 16)
  const r = ruler(loop)
  return {
    W: 480,
    H: 170,
    intro: 0,
    still: new Sketch(5),
    live(pen, t) {
      const lap = 5.2
      const d = (((t + 2.9) % lap) / lap) * r.total
      for (let back = 34; back < 210 && d - back > 0; back += 15) {
        const [from, to] = [r.find(d - back), r.find(d - back - 8)]
        pen.line([from.p, to.p], 1.2, 0.75 - back / 420, 200 + (back % 7))
      }
      const { p, dir } = r.find(d)
      const [c, s] = dir
      const on = (pts: P[]): P[] => pts.map(([x, y]) => [p[0] + x * c - y * s, p[1] + x * s + y * c])
      // Seen a little from above: near wing, the folded keel below it, and the far wing.
      const nose: P = [32, 0]
      const near: P[] = [nose, [-28, 15], [-19, 2]]
      const far: P[] = [nose, [-24, -17], [-20, -3]]
      const keel: P[] = [nose, [-19, 2], [-24, 12], [-17, 13.5]]
      pen.lift(on(far))
      pen.lift(on(keel))
      pen.line(on([nose, [-24, -17]]), 1.3, 0.92, 210)
      pen.line(on([[-24, -17], [-20, -3]]), 1.2, 0.9, 211)
      for (let i = 0; i < 7; i++) pen.line(on([[-19 + i * 6, -13 + i * 1.7], [-17 + i * 6, -3 + i * 0.4]]), 0.85, 0.5, 220 + i)
      pen.lift(on(near))
      pen.line(on([nose, [-20, -3], [-19, 2]]), 1.15, 0.85, 212)
      pen.line(on([nose, [-28, 15]]), 1.35, 0.94, 213)
      pen.line(on([[-28, 15], [-19, 2]]), 1.2, 0.9, 214)
      pen.line(on([nose, [-19, 2]]), 1.1, 0.8, 215)
      pen.line(on([[14, 6.4], [-14, 17], [-20, 11.5]]), 1.15, 0.88, 216)
      for (let i = 0; i < 6; i++) pen.line(on([[8 - i * 5, 8.2 + i * 1.6], [5 - i * 5, 9.6 + i * 1.7]]), 0.9, 0.7, 230 + i)
    },
  }
}

/** The line is cut: one can, and a string that ends in loose threads. */
export function snapped(): Scene {
  const s = new Sketch(8)
  const { hole } = can(s, [118, 82], [-0.7, 0.26, 0.6], { r: 34, len: 74, label: true })
  const path = smooth([hole, [hole[0] + 26, hole[1] + 8], [hole[0] + 62, hole[1] + 44], [hole[0] + 112, hole[1] + 40], [hole[0] + 142, hole[1] + 6]], false, 14)
  const end = path.at(-1)!
  return {
    W: 340,
    H: 160,
    intro: 1.6,
    still: s,
    rests: 1.6,
    live(pen, t) {
      // The cut end springs back once and settles.
      const kick = Math.exp(-t * 3.2) * Math.sin(t * 13) * 9
      const moved = path.map(([x, y], i): P => [x, y + kick * (i / path.length) ** 2])
      twine(pen, moved)
      const e: P = [end[0], end[1] + kick]
      for (const [i, [dx, dy]] of ([[8, -17], [15, -13], [17, -5], [1, -16]] as P[]).entries()) pen.line([e, [e[0] + dx * 0.5, e[1] + dy * 0.6], [e[0] + dx, e[1] + dy]], 0.95, 0.8, 90 + i)
    },
  }
}

/** Put away: the can stands upside down on its string. */
export function away(): Scene {
  const s = new Sketch(13)
  const coil: P[] = []
  for (let i = 0; i <= 46; i++) {
    const th = i * 0.42 + 2.4
    const rad = 46 + i * 0.35
    coil.push([196 + Math.cos(th) * rad, 126 + Math.sin(th) * rad * 0.3])
  }
  const scene: Scene = { W: 340, H: 178, intro: 1.6, still: s, rests: 0.01, live: (pen) => twine(pen, smooth(coil, false, 4)) }
  can(s, [112, 44], [0.03, 1, -0.32], { r: 38, len: 84, shadow: [26, 10] })
  // The bottom faces up, so its seam and the hole for the string can be seen.
  const ring = (k: number): P[] => Array.from({ length: 33 }, (_, i) => [112 + Math.cos(i * 0.2) * 38 * k, 44 + Math.sin(i * 0.2) * 38 * 0.31 * k])
  s.lift(ring(1.05))
  s.line(ring(1.05), { retrace: true, bead: true })
  s.line(ring(0.93), { w: 1.05 })
  s.hatch(ring(0.93), 0.5, 3.8, (x, y) => x - 112 + (y - 44) * 2 < -14, 0.5)
  s.line(ring(0.07), { w: 1.6 })
  return scene
}

/** A pen scribbling a line, over and over, while someone writes. */
export function writing(): Scene {
  const row: P[] = Array.from({ length: 61 }, (_, i) => {
    const a = i * 0.62
    return [5 + i * 0.72 - Math.sin(a) * 2.6, 17 - Math.cos(a) * (3.6 + 1.5 * Math.sin(i * 0.33)) + Math.sin(i * 0.2)]
  })
  const body: P[] = [[0, 0], [1.6, -4.6], [8.8, -13.4], [12.2, -10.6], [5, -1.8], [0, 0]]
  return {
    W: 64,
    H: 28,
    intro: 0,
    still: new Sketch(31),
    live(pen, t) {
      const k = (t / 1.9 + 0.8) % 1 // starts nearly full, which is also what a still picture shows
      const at = Math.max(2, Math.round(Math.min(1, k / 0.82) * row.length))
      const fade = k > 0.86 ? 1 - (k - 0.86) / 0.14 : 1
      pen.line(row.slice(0, at), 1.7, 0.95 * fade, 1)
      const [x, y] = row[at - 1]!
      const nib = shift(body, x + 0.6, y)
      pen.lift(nib)
      pen.line(nib, 1.3, 0.95, 2)
      pen.line([nib[1]!, nib[4]!], 1.1, 0.9, 3)
    },
  }
}
