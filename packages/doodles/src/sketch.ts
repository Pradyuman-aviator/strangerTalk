// A ballpoint sketch as a list of marks, in the order a hand would make them.
//
// The medium is anidoodle's `pocketWatch` recipe: one ink, a line that barely
// changes weight, tone only from where the hatching sits, a bead of ink where a
// firm stroke stops. Nothing here knows about time or the page.
import { fractal, rng, type Medium, type P } from '../anidoodle/core.ts'
import { bounds, hatchRuns, inside, lerpP } from '../anidoodle/gallery.ts'

export type { P }

export const BIRO: Medium = { nib: 0.98, taper: 0.12, pressure: 0.1, retrace: true, wobble: 1.15, rough: 0.3 }

export type Mark = {
  pts: P[]
  w: number
  op: number
  seed: number
  wob: number
  retrace: boolean
  bead: boolean
  hatch: boolean
  /** Clears the paper inside this outline, so a nearer thing covers a farther one. */
  lift: boolean
}

export class Sketch {
  marks: Mark[] = []
  #seed: number

  constructor(seed: number) {
    this.#seed = seed * 1000
  }

  line(pts: P[], o: Partial<Pick<Mark, 'w' | 'op' | 'wob' | 'retrace' | 'bead'>> = {}): void {
    this.marks.push({ pts, w: 1.35, op: 0.9, wob: 0.3, retrace: false, bead: false, hatch: false, lift: false, seed: this.#seed++, ...o })
  }

  lift(pts: P[]): void {
    this.marks.push({ pts, w: 0, op: 1, wob: 0, retrace: false, bead: false, hatch: false, lift: true, seed: 0 })
  }

  /** Parallel strokes wherever `dark` says so, cut to the length a hand makes before it moves. */
  hatch(region: P[], angle: number, gap: number, dark: (x: number, y: number) => boolean, op = 0.62): void {
    const seed = this.#seed++
    const r = rng(seed)
    for (const run of hatchRuns(bounds(region), angle, gap, (x, y) => inside(region, x, y) && dark(x, y), 2, seed)) {
      let i = 0
      while (i < run.length - 1) {
        const n = Math.min(run.length - 1 - i, 9 + Math.floor(r() * 20))
        const [a, z] = [run[i]!, run[i + n]!]
        const m = lerpP(a, z, 0.5)
        const bow = (r() - 0.5) * 1.4
        this.marks.push({ pts: [a, [m[0] + bow, m[1] - bow], z], w: 0.95, op: op * (0.75 + r() * 0.35), seed: this.#seed++, wob: 0.22, retrace: false, bead: false, hatch: true, lift: false })
        i += n + (r() < 0.25 ? 1 : 0)
      }
    }
  }
}

/** A hand stops its hatching at a slightly different place every stroke. */
export const ragged = (x: number, y: number, k: number): number => (fractal(5, x, y, 0.035, 0.035, 2) - 0.5) * k

export const shift = (pts: P[], dx: number, dy: number): P[] => pts.map(([x, y]) => [x + dx, y + dy])
