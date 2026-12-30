// The page two people draw on, with no screen attached.
//
// Both browsers must end up with the same picture. Every stroke has a place in one
// shared order, so it does not matter which of two strokes arrives first, and only
// the person who drew a stroke can take it back.

/** The page is this big, whatever the size of the screen. */
export const [W, H] = [1000, 900]

export const BRUSHES = ['pen', 'crayon', 'marker', 'rainbow', 'eraser'] as const
export const COLOURS = ['Ink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink'] as const
export const SIZES = [7, 14, 28] as const
export const SHAPES = ['heart', 'star', 'flower', 'spiral'] as const
export type Brush = (typeof BRUSHES)[number]
export type Shape = (typeof SHAPES)[number]

/** Lists of brushes, colours and sizes travel as positions, so both sides must agree on them. */
type Look = { brush: number; colour: number; size: number }
export type Op =
  | ({ page: number; stroke: number; pts: string; end?: boolean } & Look) // the next part of a stroke
  | { page: number; undo: number }
  | { turn: number } // to a clean page

export type Stroke = Look & {
  order: number
  side: 0 | 1
  /** x and y, one after the other. */
  pts: number[]
  over: boolean
  gone: number // when it was taken back, or 0
  // How much of it can be seen: `from` points at the time `at`, and `rate` more every millisecond.
  from: number
  at: number
  rate: number
}

const CATCH_UP = 240 // parts arrive in bunches; showing each bunch over this long makes a moving hand of them
const TAKE_BACK = 200
const MOST = { pages: 40, strokes: 1500, points: 40_000, inStroke: 2000, ahead: 10_000 } // nobody may fill the other one's memory
const PART = 2000 // letters in one part of a stroke
const PARTS = 40

export class Page {
  readonly number: number
  readonly strokes: Stroke[] = []
  #points = 0

  constructor(number: number) {
    this.number = number
  }

  get full(): boolean {
    return this.strokes.length >= MOST.strokes || this.#points >= MOST.points
  }

  put(s: Stroke): void {
    let i = this.strokes.length
    while (i && later(this.strokes[i - 1]!, s)) i--
    this.strokes.splice(i, 0, s)
  }

  find(order: number, side: 0 | 1): Stroke | undefined {
    return this.strokes.findLast((s) => s.order === order && s.side === side)
  }

  grow(s: Stroke, pts: readonly number[]): void {
    const room = 2 * Math.max(0, Math.min(MOST.inStroke - s.pts.length / 2, MOST.points - this.#points))
    const more = pts.slice(0, room)
    s.pts.push(...more)
    this.#points += more.length / 2
  }

  /** Forgets strokes that have finished disappearing. */
  prune(now: number): void {
    for (let i = this.strokes.length; i--; ) {
      const s = this.strokes[i]!
      if (!s.gone || now - s.gone < TAKE_BACK) continue
      this.strokes.splice(i, 1)
      this.#points -= s.pts.length / 2
    }
  }
}

const later = (a: Stroke, b: Stroke) => a.order > b.order || (a.order === b.order && a.side > b.side)

/** How many of its points can be seen. A part of a point means on the way to the next one. */
export function shown(s: Stroke, now: number): number {
  const all = s.pts.length / 2
  if (s.gone) return Math.max(0, all * (1 - (now - s.gone) / TAKE_BACK))
  return Math.min(all, s.from + (now - s.at) * s.rate)
}

export class Doodle {
  readonly side: 0 | 1
  readonly pages = new Map<number, Page>()
  #at = 0
  #clock = 0
  #told = new Map<Stroke, { page: number; sent: number }>() // my strokes that they do not have all of
  #ops: Op[] = []

  constructor(side: 0 | 1) {
    this.side = side
    this.pages.set(0, new Page(0))
  }

  get page(): Page {
    return this.pages.get(this.#at)!
  }

  /** Whether there is something to send. */
  get waiting(): boolean {
    return this.#ops.length > 0 || [...this.#told].some(([s, t]) => s.over || s.pts.length > t.sent)
  }

  // ---- my side ----

  begin(look: Look): Stroke | null {
    if (this.page.full) return null
    const s: Stroke = { ...look, order: ++this.#clock, side: this.side, pts: [], over: false, gone: 0, from: Infinity, at: 0, rate: 0 }
    this.page.put(s)
    this.#told.set(s, { page: this.#at, sent: 0 })
    return s
  }

  extend(s: Stroke, x: number, y: number): void {
    const page = this.pages.get(this.#told.get(s)?.page ?? -1)
    if (!page || s.over) return
    const near = s.pts.length > 1 && Math.hypot(x - s.pts.at(-2)!, y - s.pts.at(-1)!) < 2.5
    if (!near) page.grow(s, unpack(pack([x, y]))) // rounded the way they will get it, so that both draw the same
  }

  end(s: Stroke): void {
    s.over = true
  }

  /** Puts a finished stroke on the page, which then draws itself. */
  stamp(look: Look, pts: readonly number[], now: number, takes = 420): Stroke | null {
    const s = this.begin(look)
    if (!s) return null
    this.page.grow(s, unpack(pack(pts)))
    Object.assign(s, { over: true, from: 0, at: now, rate: s.pts.length / 2 / takes })
    return s
  }

  undo(now: number): Stroke | null {
    const s = this.page.strokes.findLast((s) => s.side === this.side && !s.gone && s.over)
    if (!s) return null
    s.gone = now
    this.#told.delete(s)
    this.#ops.push({ page: this.#at, undo: s.order })
    return s
  }

  /** Turns to a clean page. The old one stays as it is. */
  turn(): boolean {
    if (!this.page.strokes.length || this.#at + 1 >= MOST.pages) return false
    this.#go(this.#at + 1)
    this.#ops.push({ turn: this.#at })
    return true
  }

  /** What to send now. Asked for a few times a second, so that a stroke is many points and few messages. */
  take(): Op[] {
    // A turned page goes first, or they would not know the page that the next line is on.
    const out = this.#ops.splice(0, PARTS / 2)
    if (this.#ops.length) return out
    let room = PART
    for (const [s, t] of this.#told) {
      const pts = pack(s.pts.slice(t.sent, t.sent + Math.floor(room / 4) * 2))
      if (!pts && !s.over) continue
      t.sent += pts.length / 2
      room -= pts.length
      const end = s.over && t.sent === s.pts.length
      out.push({ page: t.page, stroke: s.order, brush: s.brush, colour: s.colour, size: s.size, pts, ...(end && { end }) })
      if (end) this.#told.delete(s)
      if (room < 4 || out.length === PARTS) break // the rest goes with the next one
    }
    return out
  }

  // ---- their side ----

  hear(ops: readonly Op[], now: number): { drew: boolean; turned: boolean } {
    const heard = { drew: false, turned: false }
    const side = this.side ? 0 : 1
    for (const op of ops) {
      if ('turn' in op) {
        if (op.turn !== this.#at + 1 || op.turn >= MOST.pages) continue // they turned at the same time as I did
        this.#go(op.turn)
        heard.turned = true
        continue
      }
      const page = this.pages.get(op.page)
      if (!page) continue
      if ('undo' in op) {
        const s = page.find(op.undo, side)
        if (s && !s.gone) s.gone = now
        continue
      }
      let s = page.find(op.stroke, side)
      if (!s) {
        if (page.full || op.stroke > this.#clock + MOST.ahead) continue
        const { brush, colour, size } = op
        page.put((s = { brush, colour, size, order: op.stroke, side, pts: [], over: false, gone: 0, from: 0, at: now, rate: 0 }))
        this.#clock = Math.max(this.#clock, op.stroke)
      }
      if (s.over || s.gone) continue
      s.from = shown(s, now)
      s.at = now
      page.grow(s, unpack(op.pts))
      s.rate = (s.pts.length / 2 - s.from) / CATCH_UP
      s.over = !!op.end
      heard.drew = true
    }
    return heard
  }

  #go(to: number) {
    for (const [s, t] of this.#told) if (t.page === this.#at) s.over = true
    this.#at = to
    this.pages.set(to, new Page(to))
  }
}

// ---- how points travel: two letters for each number, a quarter of a unit apart ----

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const VALUE = new Map([...LETTERS].map((l, i) => [l, i]))

export function pack(pts: readonly number[]): string {
  let out = ''
  pts.forEach((v, i) => {
    const n = Math.round(Math.min(i % 2 ? H : W, Math.max(0, v)) * 4)
    out += LETTERS[n >> 6]! + LETTERS[n & 63]!
  })
  return out
}

export function unpack(text: string): number[] {
  const out: number[] = []
  for (let i = 0; i < text.length; i += 2) out.push(Math.min(i % 4 ? H : W, (VALUE.get(text[i]!)! * 64 + VALUE.get(text[i + 1]!)!) / 4))
  return out
}

/** Another person's browser wrote this, so nothing about its shape is taken for granted. */
export function parseOps(raw: unknown): Op[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > PARTS) return null
  const out: Op[] = []
  for (const o of raw as Record<string, unknown>[]) {
    const { turn, page, undo, stroke, brush, colour, size, pts, end } = o ?? {}
    if (below(turn, 1e6)) out.push({ turn })
    else if (!below(page, 1e6)) return null
    else if (below(undo, 1e6)) out.push({ page, undo })
    else if (below(stroke, 1e6) && below(brush, BRUSHES.length) && below(colour, COLOURS.length) && below(size, SIZES.length) && typeof pts === 'string' && pts.length <= PART && pts.length % 4 === 0 && /^[A-Za-z0-9+/]*$/.test(pts))
      out.push({ page, stroke, brush, colour, size, pts, ...(end === true && { end }) })
    else return null
  }
  return out
}

const below = (n: unknown, limit: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < limit

// ---- stamps, each one line that a hand could draw without lifting the pen ----

const OUTLINE: Record<Shape, (t: number) => [number, number]> = {
  heart: (t) => {
    const a = t * Math.PI * 2
    return [Math.sin(a) ** 3, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16]
  },
  star: (t) => {
    const tip = (i: number): [number, number] => [Math.sin(i * 0.8 * Math.PI), -Math.cos(i * 0.8 * Math.PI)]
    const i = Math.min(4, Math.floor(t * 5))
    const [a, b, f] = [tip(i), tip(i + 1), t * 5 - i]
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
  },
  flower: (t) => {
    const a = t * Math.PI * 2
    const r = 0.62 + 0.38 * Math.cos(5 * a)
    return [r * Math.sin(a), -r * Math.cos(a)]
  },
  spiral: (t) => [t * Math.cos(t * Math.PI * 6), t * Math.sin(t * Math.PI * 6)],
}

export function shape(name: Shape, x: number, y: number, radius: number, turn = 0): number[] {
  const steps = Math.round(Math.min(110, Math.max(40, radius * 0.8)))
  const [c, s] = [Math.cos(turn) * radius, Math.sin(turn) * radius]
  const out: number[] = []
  for (let i = 0; i <= steps; i++) {
    const [px, py] = OUTLINE[name](i / steps)
    out.push(x + px * c - py * s, y + px * s + py * c)
  }
  return out
}
