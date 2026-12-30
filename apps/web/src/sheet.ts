// Puts a page on a canvas. Finished strokes are kept as a picture, and only the
// ones that are moving are painted in every frame, so a full page is as quick to
// draw on as an empty one. When nothing moves, nothing runs.
import { BRUSHES, H, shown, SIZES, W, type Page, type Stroke } from './doodle.ts'

const PALETTE = {
  dark: ['#e4e9fa', '#ff6b78', '#ff9f5a', '#ffd95a', '#6fdc98', '#5ec8ff', '#b69bff', '#ff8fd0'],
  light: ['#1b2342', '#d8324a', '#e06a10', '#d3a000', '#1f9354', '#1580d0', '#6d3fd6', '#d8379a'],
}
const WIDER = { pen: 1, crayon: 1.7, marker: 2.7, rainbow: 1.5, eraser: 4 }

const light = () => document.documentElement.dataset.theme === 'light'
/** The same colour is lighter on dark paper, so it can be read on both. */
export const inkOf = (colour: number): string => PALETTE[light() ? 'light' : 'dark'][colour]!
export const widthOf = (brush: number, size: number): number => SIZES[size]! * WIDER[BRUSHES[brush]!]

type Tip = (s: Stroke, x: number, y: number, now: number) => void

export class Sheet {
  readonly canvas: HTMLCanvasElement
  page: Page
  /** Painted on top, and not part of the page: a stamp that is still being placed. */
  ghost: Stroke | null = null
  #tip: Tip | undefined
  #to: CanvasRenderingContext2D
  #base = document.createElement('canvas')
  #under = this.#base.getContext('2d')!
  #kept: Stroke[] = [] // what is on the base, in order
  #frame = 0
  #size = new ResizeObserver(() => this.#resize())

  constructor(canvas: HTMLCanvasElement, page: Page, tip?: Tip) {
    this.canvas = canvas
    this.page = page
    this.#tip = tip
    this.#to = canvas.getContext('2d')!
    this.#size.observe(canvas)
  }

  wake(): void {
    this.#frame ||= requestAnimationFrame(() => this.#paint())
  }

  /** Paints all of it again, in the colours of the theme. */
  recolour(): void {
    this.#kept = []
    this.#under.clearRect(0, 0, this.#base.width, this.#base.height)
    this.wake()
  }

  turn(page: Page): void {
    this.page = page
    this.ghost = null
    this.recolour()
  }

  stop(): void {
    this.#size.disconnect()
    cancelAnimationFrame(this.#frame)
    this.#frame = 0
  }

  #resize() {
    const width = Math.round(this.canvas.clientWidth * Math.min(3, devicePixelRatio))
    if (!width || width === this.canvas.width) return
    for (const c of [this.canvas, this.#base]) [c.width, c.height] = [width, Math.round((width * H) / W)]
    this.#kept = []
    this.#frame ||= 1 // now, not in the next frame: a canvas that changed size is empty until then
    this.#paint()
  }

  #paint() {
    this.#frame = 0
    const { width, height } = this.canvas
    const now = performance.now()
    this.page.prune(now)
    const moving: Stroke[] = []
    const still: Stroke[] = []
    for (const s of this.page.strokes) (s.over && !s.gone && shown(s, now) >= s.pts.length / 2 ? still : moving).push(s)

    if (this.#kept.some((s, i) => s !== still[i])) { // one was taken back, or belongs underneath
      this.#kept = []
      this.#under.clearRect(0, 0, width, height)
    }
    const k = width / W
    this.#under.setTransform(k, 0, 0, k, 0, 0)
    for (const s of still.slice(this.#kept.length)) paint(this.#under, s, s.pts.length / 2)
    this.#under.setTransform(1, 0, 0, 1, 0, 0)
    this.#kept = still

    const to = this.#to
    to.setTransform(1, 0, 0, 1, 0, 0)
    to.clearRect(0, 0, width, height)
    to.drawImage(this.#base, 0, 0)
    to.setTransform(k, 0, 0, k, 0, 0)
    let busy = false
    for (const s of moving) {
      const n = shown(s, now)
      const tip = paint(to, s, n)
      if (tip) this.#tip?.(s, tip[0], tip[1], now)
      busy ||= !!s.gone || n < s.pts.length / 2
    }
    if (this.ghost) paint(to, this.ghost, this.ghost.pts.length / 2)
    if (busy) this.wake()
  }
}

/** The page as a picture file, on its notebook paper. */
export function pictureOf(page: Page): string {
  const k = 1.4
  const make = () => Object.assign(document.createElement('canvas'), { width: W * k, height: H * k })
  const [paper, ink] = [make(), make()]
  const css = getComputedStyle(document.documentElement)
  const on = paper.getContext('2d')!
  on.scale(k, k)
  on.fillStyle = css.getPropertyValue('--paper')
  on.fillRect(0, 0, W, H)
  on.fillStyle = css.getPropertyValue('--rule')
  for (let y = 60; y < H; y += 60) on.fillRect(0, y, W, 2)
  const to = ink.getContext('2d')! // apart from the paper, or the eraser would rub that out too
  to.scale(k, k)
  for (const s of page.strokes) if (!s.gone) paint(to, s, s.pts.length / 2)
  on.drawImage(ink, 0, 0, W, H)
  return paper.toDataURL('image/png')
}

// ---- the brushes ----

/** Paints the first `n` points of a stroke, and says where that ends. */
function paint(to: CanvasRenderingContext2D, s: Stroke, n: number): [number, number] | null {
  const { pts } = s
  const whole = Math.min(Math.floor(n), pts.length / 2)
  if (whole < 1) return null
  const brush = BRUSHES[s.brush]!
  const wide = widthOf(s.brush, s.size)
  let [tx, ty] = [pts[whole * 2 - 2]!, pts[whole * 2 - 1]!]
  const part = n - whole
  const end = part > 0 && whole * 2 < pts.length ? whole + 1 : whole
  if (end > whole) {
    tx += (pts[whole * 2]! - tx) * part
    ty += (pts[whole * 2 + 1]! - ty) * part
  }
  const x = (i: number) => (i >= end - 1 ? tx : pts[i * 2]!)
  const y = (i: number) => (i >= end - 1 ? ty : pts[i * 2 + 1]!)

  to.save()
  to.lineCap = to.lineJoin = 'round'
  to.strokeStyle = to.fillStyle = brush === 'crayon' ? grain(to, inkOf(s.colour)) : brush === 'rainbow' ? hue(s.order * 47) : inkOf(s.colour)
  if (brush === 'eraser') to.globalCompositeOperation = 'destination-out'
  if (brush === 'marker') to.globalAlpha = 0.5

  if (end === 1) {
    to.beginPath()
    to.arc(tx, ty, wide * 0.55, 0, Math.PI * 2)
    to.fill()
  } else if (brush === 'marker' || brush === 'eraser') {
    // One line, or a see-through ink would be darker wherever two pieces meet.
    to.lineWidth = wide
    to.beginPath()
    to.moveTo(x(0), y(0))
    for (let i = 1; i < end - 1; i++) to.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2)
    to.lineTo(tx, ty)
    to.stroke()
  } else {
    // A real pen leaves less ink the faster it goes, starts thin, and thins out as it lifts.
    let press = 0.55
    let far = 0
    let [fx, fy] = [x(0), y(0)]
    for (let i = 1; i < end; i++) {
      const step = Math.hypot(x(i) - x(i - 1), y(i) - y(i - 1))
      far += step
      press += (Math.min(1.2, Math.max(0.5, 1.25 - step / 55)) - press) * 0.28
      const lift = s.over && !s.gone ? Math.min(1, 0.4 + (pts.length / 2 - i) * 0.15) : 1
      const last = i === end - 1
      const [mx, my] = last ? [tx, ty] : [(x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2]
      if (brush === 'rainbow') to.strokeStyle = hue(s.order * 47 + far * 0.45)
      to.lineWidth = wide * press * lift
      to.beginPath()
      to.moveTo(fx, fy)
      to.quadraticCurveTo(x(i), y(i), mx, my)
      to.stroke()
      ;[fx, fy] = [mx, my]
    }
  }
  to.restore()
  return [tx, ty]
}

const hue = (degrees: number) => `hsl(${Math.round(degrees) % 360} ${light() ? '78% 46%' : '88% 70%'})`

const tiles = new Map<string, HTMLCanvasElement>()

/** Wax on rough paper: the colour with small gaps in it, always in the same places. */
function grain(to: CanvasRenderingContext2D, colour: string): CanvasPattern {
  let tile = tiles.get(colour)
  if (!tile) {
    const size = 128
    tile = Object.assign(document.createElement('canvas'), { width: size, height: size })
    const on = tile.getContext('2d')!
    on.fillStyle = colour
    on.fillRect(0, 0, size, size)
    const img = on.getImageData(0, 0, size, size)
    let r = 7
    for (let i = 3; i < img.data.length; i += 4) {
      r = (r * 48271) % 2147483647
      const v = r / 2147483647
      img.data[i] = v < 0.3 ? 0 : v < 0.55 ? 110 : 235
    }
    on.putImageData(img, 0, 0)
    tiles.set(colour, tile)
  }
  const pattern = to.createPattern(tile, 'repeat')!
  pattern.setTransform(new DOMMatrix().scale(1.7)) // measured on the page and not on the screen, so both people get the same gaps
  return pattern
}
