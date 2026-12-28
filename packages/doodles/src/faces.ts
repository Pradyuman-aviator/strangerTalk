// Six animal heads for the two strangers, in the same biro as the other pictures.
// They are shown at 40 to 80 pixels, so each has few marks, and every one counts.
import { smooth } from '../anidoodle/gallery.ts'
import type { Pen, Scene } from './scenes.ts'
import { ragged, Sketch, type P } from './sketch.ts'

const S = 64 // the page is S by S, and the heads are symmetric about its middle
const other = (pts: P[]): P[] => pts.map(([x, y]) => [S - x, y])
const both = (left: P[]): P[] => [...left, ...other(left).reverse()]
const oval = (x: number, y: number, rx: number, ry: number, turn = 0, from = 0, to = Math.PI * 2): P[] =>
  Array.from({ length: 21 }, (_, i) => {
    const a = from + ((to - from) * i) / 20
    const [c, s] = [Math.cos(a) * rx, Math.sin(a) * ry]
    return [x + c * Math.cos(turn) - s * Math.sin(turn), y + c * Math.sin(turn) + s * Math.cos(turn)]
  })

const FIRM = { w: 1.9, op: 0.95, wob: 0.35, retrace: true }
const LINE = { w: 1.6, op: 0.92, wob: 0.3 }
const FINE = { w: 1.15, op: 0.8, wob: 0.25 }

type Eyes = { x: number; y: number; r: number }

/** Shade on the side away from the light, which comes from the upper left as in every picture here. */
function shade(s: Sketch, head: P[], edge = 13) {
  s.hatch(head, -0.95, 3.4, (x, y) => (x - 32) * 0.75 + (y - 36) * 0.6 > edge + ragged(x, y, 8), 0.72)
}

/** A dark patch: two layers of hatching, close together. */
function dark(s: Sketch, patch: P[], angle = 0.7) {
  s.hatch(patch, angle, 1.9, () => true, 0.95)
  s.hatch(patch, angle - 1.2, 2.3, () => true, 0.85)
}

const animals = {
  cat(s: Sketch) {
    const ear: P[] = [[13, 31], [11.5, 9], [16, 11.5], [27, 19.5]]
    const cheek = smooth([[13, 30], [9.5, 40], [14, 50], [23, 56.5], [32, 58]], false, 6)
    const top = smooth([[26.5, 19.5], [32, 18.6], [37.5, 19.5]], false, 5)
    s.line(ear, FIRM)
    s.line(other(ear), FIRM)
    s.line(top, FIRM)
    s.line([...cheek, ...other(cheek).reverse()], { ...FIRM, bead: true })
    for (const side of [(p: P[]) => p, other]) {
      s.line(side([[15.5, 27], [15, 16], [22.5, 21]]), FINE)
      s.line(side([[17, 43], [5, 40.5]]), FINE)
      s.line(side([[17, 46.5], [5.5, 48.5]]), FINE)
    }
    for (const [x, h] of [[27.5, 25.5], [32, 27.5], [36.5, 25.5]] as const) s.line([[x, 20.5], [x * 0.96 + 1.28, h]], LINE)
    s.line([[29.6, 42.4], [34.4, 42.4], [32, 45.2], [29.6, 42.4]], { ...FIRM, w: 2.2 })
    s.line(smooth([[25.5, 47.5], [28.4, 50.4], [32, 46.4], [35.6, 50.4], [38.5, 47.5]], false, 6), LINE)
    shade(s, [...ear, ...top, ...other(ear).reverse(), ...other(cheek), ...cheek.slice().reverse()])
    return { x: 10, y: 36, r: 2.3 }
  },
  owl(s: Sketch) {
    const half = smooth([[32, 13], [23, 13.5], [14.5, 7.5], [13, 18], [10, 31], [11.5, 45], [20, 55.5], [32, 58.5]], false, 6)
    const head = both(half)
    s.line(half, FIRM)
    s.line(other(half), { ...FIRM, bead: true })
    s.line(smooth([[15, 12], [24, 19.5], [32, 25.5]], false, 6), LINE)
    s.line(other(smooth([[15, 12], [24, 19.5], [32, 25.5]], false, 6)), LINE)
    for (const x of [21.5, 42.5]) {
      s.line(oval(x, 30.5, 9, 9.2, 0, -0.5, 6.1), FIRM)
      for (let i = 0; i < 9; i++) {
        const a = 0.75 + i * 0.27 + (x > 32 ? -0.1 : 0)
        s.line([[x + Math.cos(a) * 10.6, 30.5 + Math.sin(a) * 10.8], [x + Math.cos(a) * 13, 30.5 + Math.sin(a) * 13.2]], FINE)
      }
    }
    s.line([[29.2, 34], [32, 42], [34.8, 34], [32, 32.4], [29.2, 34]], { ...FIRM, w: 2 })
    for (const [y, xs] of [[47, [24, 32, 40]], [51.5, [28, 36]]] as const) for (const x of xs) s.line(smooth([[x - 3.2, y - 1], [x, y + 2.3], [x + 3.2, y - 1]], false, 5), FINE)
    shade(s, head, 15)
    return { x: 10.5, y: 30.5, r: 3.4 }
  },
  bear(s: Sketch) {
    const half = smooth([[32, 15], [23, 16.2], [14.5, 23], [10.5, 34], [12, 46], [20, 55], [32, 57.5]], false, 6)
    for (const side of [(p: P[]) => p, other]) {
      s.line(side(oval(15, 16.5, 7.6, 7.4, 0, 1.95, 6.35)), FIRM)
      s.line(side(oval(15.6, 17.4, 3.6, 3.5, 0, 1.9, 5.9)), FINE)
      s.line(side(half), FIRM)
    }
    s.line(oval(32, 45, 10.5, 8.4, 0, -0.3, 6.1), LINE)
    const nose = smooth([[27.6, 40.6], [32, 39.4], [36.4, 40.6], [34.6, 44], [32, 45.2], [29.4, 44], [27.6, 40.6]], false, 4)
    s.line(nose, FIRM)
    dark(s, nose)
    s.line([[32, 45], [32, 48]], LINE)
    s.line(smooth([[27.4, 47.6], [29.4, 50.2], [32, 48.2], [34.6, 50.2], [36.6, 47.6]], false, 5), LINE)
    shade(s, both(half), 14)
    return { x: 9.5, y: 33, r: 2.3 }
  },
  rabbit(s: Sketch) {
    const ear = smooth([[24.5, 28.5], [17.5, 17], [15.5, 6], [20, 2.6], [26, 9.5], [30, 25.5]], false, 6)
    const half = smooth([[30, 25.6], [22, 28], [15, 35], [13.5, 45], [19, 54.5], [32, 58.6]], false, 6)
    for (const side of [(p: P[]) => p, other]) {
      s.line(side(ear), FIRM)
      s.line(side(smooth([[25, 23], [20.6, 14.5], [19.4, 7.5]], false, 5)), FINE)
      s.line(side(half), FIRM)
      s.line(side([[20, 47], [8.5, 45.5]]), FINE)
      s.line(side([[20.5, 49.8], [9.5, 52]]), FINE)
    }
    s.line(smooth([[29.4, 43.2], [32, 42.2], [34.6, 43.2], [32, 45.8], [29.4, 43.2]], false, 4), { ...FIRM, w: 2.1 })
    s.line(smooth([[26.4, 47.6], [29, 49.4], [32, 46.6], [35, 49.4], [37.6, 47.6]], false, 5), LINE)
    s.line([[29.4, 49.6], [29.6, 54], [34.4, 54], [34.6, 49.6]], LINE)
    s.line([[32, 49.4], [32, 53.8]], FINE)
    shade(s, both(half), 13)
    s.hatch(other(ear), -0.95, 3, (x) => x > 42, 0.7)
    return { x: 8.6, y: 38, r: 2.3 }
  },
  frog(s: Sketch) {
    const half = smooth([[32, 24], [27, 23.4], [25.6, 15.6], [18.6, 11.4], [11.4, 15.6], [10.6, 24.4], [6.6, 34], [8.4, 46], [18, 54], [32, 56]], false, 6)
    s.line(half, FIRM)
    s.line(other(half), { ...FIRM, bead: true })
    s.line(smooth([[10.4, 38.4], [13.4, 41], [22, 46.6], [32, 48], [42, 46.6], [50.6, 41], [53.6, 38.4]], false, 7), FIRM)
    s.line([[29.4, 33], [28.8, 35]], LINE)
    s.line([[34.6, 33], [35.2, 35]], LINE)
    for (const [x, y] of [[14.6, 32.6], [17.6, 29.8], [46.4, 29.8], [49.6, 32.6], [47, 34.4]] as const) s.line(oval(x, y, 1, 0.9), FINE)
    shade(s, both(half), 16)
    return { x: 13.4, y: 20, r: 3 }
  },
  fox(s: Sketch) {
    const ear: P[] = [[12, 31], [9, 6.6], [13.5, 8.6], [25.4, 21]]
    const jaw = smooth([[12, 30], [5.4, 40.4], [14.6, 45.4], [24, 52.6], [32, 59.6]], false, 6)
    for (const side of [(p: P[]) => p, other]) {
      s.line(side(ear), FIRM)
      dark(s, side([[10, 15], [9, 6.6], [13.5, 8.6], [19.6, 15]]), 1)
      s.line(side(jaw), FIRM)
      s.line(side(smooth([[7.6, 41], [18, 40.4], [25, 45.4], [29, 53]], false, 6)), LINE)
      s.line(side([[16, 26], [16.4, 18.6]]), FINE)
    }
    s.line(smooth([[25, 20.8], [32, 19.2], [39, 20.8]], false, 5), FIRM)
    const nose = smooth([[28, 52.6], [32, 51.2], [36, 52.6], [32, 58.4], [28, 52.6]], false, 4)
    s.line(nose, FIRM)
    dark(s, nose)
    shade(s, [...ear, ...other(ear).reverse(), ...other(jaw), ...jaw.slice().reverse()], 11)
    return { x: 9.4, y: 34.5, r: 2.2 }
  },
} satisfies Record<string, (s: Sketch) => Eyes>

export type Animal = keyof typeof animals

const BLINK = 4.3 // seconds from one blink to the next
const SHUT = 0.16

/** A head that blinks now and then, and squeezes its eyes shut in delight while it is `tight`. */
export function face(name: Animal): Scene {
  const s = new Sketch(20 + Object.keys(animals).indexOf(name))
  const eyes: Eyes = animals[name](s)
  return {
    W: S,
    H: S,
    intro: 0.9,
    still: s,
    live(pen, t, tight) {
      const at = (t + 1.5) % BLINK
      for (const side of [-1, 1]) eye(pen, 32 + eyes.x * side, eyes.y, eyes.r, at < SHUT ? 'shut' : tight > 0.5 ? 'glad' : 'open', side)
    },
    // Nothing moves between blinks, so nothing is drawn.
    nap: (t) => {
      const at = (t + 1.5) % BLINK
      return at < SHUT ? 0 : BLINK - at
    },
  }
}

function eye(pen: Pen, x: number, y: number, r: number, state: 'open' | 'shut' | 'glad', side: number) {
  const seed = 400 + side
  if (state === 'open') {
    // A pen fills a small circle by going round and round.
    const pts: P[] = Array.from({ length: 26 }, (_, i) => [x + Math.cos(i * 0.75) * r * 0.62 * (1 - i / 40), y + Math.sin(i * 0.75) * r * 0.78 * (1 - i / 40)])
    pen.line(pts, r * 0.95, 1, seed)
  } else if (state === 'shut') pen.line([[x - r * 1.5, y + 0.3], [x, y + 0.9], [x + r * 1.5, y + 0.3]], 1.7, 0.95, seed)
  else pen.line(smooth([[x - r * 1.6, y + r * 0.7], [x, y - r * 0.8], [x + r * 1.6, y + r * 0.7]], false, 5), 1.9, 0.95, seed)
}
