// Puts a scene on a canvas: sketches it stroke by stroke, then keeps only the
// moving part alive. It takes its ink from the canvas's CSS colour and leaves the
// paper transparent, so one drawing works on any page, light or dark.
import { Gfx, type Env, type Layer } from '../anidoodle/core.ts'
import { type Pen, type Scene } from './scenes.ts'
import { BIRO, type Mark, type P } from './sketch.ts'

export { face, type Animal } from './faces.ts'
export { away, phone, plane, snapped, writing } from './scenes.ts'

export type Doodle = {
  /** Pull the string tight, or let it go slack. */
  tighten(on: boolean): void
  /** Draw again in the canvas's CSS colour, after a theme change. */
  recolour(): void
  stop(): void
}

export function draw(canvas: HTMLCanvasElement, scene: Scene): Doodle {
  const { W, H } = scene
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const { from, to, total } = schedule(scene.still.marks)
  const page = canvas.getContext('2d')!
  let base!: Layer
  let env!: Env
  let ink = ''
  let done = 0 // marks already on the base layer
  let started = 0
  let shown = 0
  let tight = 0
  let wantTight = 0
  let frame = 0
  let visible = true
  let napping: ReturnType<typeof setTimeout> | undefined

  function resize() {
    const scale = Math.min(3, (canvas.clientWidth / W) * devicePixelRatio) || 1
    const colour = getComputedStyle(canvas).color
    if (env && Math.abs(env.scale - scale) < 0.01 && ink === colour) return
    ink = colour
    canvas.width = Math.round(W * scale)
    canvas.height = Math.round(H * scale)
    env = { W, H, scale, canvas: surface, cache: new Map() }
    base = surface(canvas.width, canvas.height)
    done = 0
    wake()
  }

  function put(g: Gfx, m: Mark, progress: number) {
    const c = g.cur
    if (m.lift) return lift(g, m.pts)
    g.pen(m.pts, { w: m.w, color: ink, seed: m.seed, wobble: m.wob, boil: 0, taper: 1, opacity: m.op, retrace: m.retrace, progress })
    if (m.bead && progress >= 1) {
      const [x, y] = m.pts.at(-1)!
      c.fillStyle = ink
      c.globalAlpha = 0.8
      c.beginPath()
      c.arc(x, y, 1.3 + (m.seed % 5) * 0.14, 0, Math.PI * 2)
      c.fill()
      c.globalAlpha = 1
    }
  }

  function paint(now: number) {
    frame = 0
    started ||= now
    shown ||= now
    const step = Math.min(0.05, (now - shown) / 1000)
    shown = now
    const t = calm ? Infinity : (now - started) / 1000
    const at = scene.intro ? Math.min(1, t / scene.intro) * total : total

    // Finished marks go on the base layer in order. Only unfinished ones are drawn every frame.
    const marks = scene.still.marks
    const under = new Gfx(base.ctx, env, 0, BIRO)
    while (done < marks.length && to[done]! <= at) put(under, marks[done++]!, 1)
    page.setTransform(1, 0, 0, 1, 0, 0)
    page.clearRect(0, 0, canvas.width, canvas.height)
    page.drawImage(base.canvas, 0, 0)
    const g = new Gfx(page, env, 0, BIRO)
    for (let i = done; i < marks.length && from[i]! < at; i++) {
      if (!marks[i]!.lift) put(g, marks[i]!, Math.min(1, (at - from[i]!) / (to[i]! - from[i]!)))
    }

    const since = calm ? 0 : t - scene.intro
    tight = calm ? wantTight : tight + (wantTight - tight) * (1 - Math.exp(-step * 9))
    if (since >= 0) {
      const pen: Pen = {
        g,
        line: (pts, w = 1.2, op = 0.9, seed = 1) => g.pen(pts, { w, color: ink, seed, wobble: 0.22, boil: 0, taper: 1, opacity: op, retrace: false }),
        lift: (pts) => lift(g, pts),
      }
      scene.live?.(pen, since, tight)
    }
    const settled = done === marks.length && since >= (scene.live ? (scene.rests ?? Infinity) : 0)
    if (calm || settled) return
    const nap = since > 0 && Math.abs(tight - wantTight) < 0.01 ? (scene.nap?.(since) ?? 0) : 0
    if (nap > 0.05) napping = setTimeout(wake, nap * 1000)
    else wake()
  }

  function wake() {
    clearTimeout(napping)
    if (!frame && visible) frame = requestAnimationFrame(paint)
  }

  const sizes = new ResizeObserver(resize)
  sizes.observe(canvas)
  // Nothing is drawn while it is scrolled away. Hidden tabs already pause animation frames.
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting
    if (visible) wake()
  })
  seen.observe(canvas)
  resize()

  return {
    tighten(on) {
      wantTight = on ? 1 : 0
      wake()
    },
    recolour: resize,
    stop() {
      cancelAnimationFrame(frame)
      visible = false
      clearTimeout(napping)
      sizes.disconnect()
      seen.disconnect()
    },
  }
}

/** Long strokes are fast and short ones slow, as with a real pen. Hatching overlaps, like a time-lapse. */
function schedule(marks: Mark[]) {
  const [from, to]: [number[], number[]] = [[], []]
  let clock = 0
  let total = 0
  for (const m of marks) {
    let length = 0
    for (let i = 1; i < m.pts.length; i++) length += Math.hypot(m.pts[i]![0] - m.pts[i - 1]![0], m.pts[i]![1] - m.pts[i - 1]![1])
    const cost = m.lift ? 0 : 4 + length ** 0.85
    from.push(clock)
    to.push(clock + cost)
    total = Math.max(total, clock + cost)
    clock += m.hatch ? cost * 0.12 : cost * 0.8
  }
  return { from, to, total }
}

function lift(g: Gfx, pts: P[]) {
  const c = g.cur
  c.globalCompositeOperation = 'destination-out'
  c.globalAlpha = 1
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  c.fill()
  c.globalCompositeOperation = 'source-over'
}

function surface(w: number, h: number): Layer {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return { canvas, ctx: canvas.getContext('2d')! }
}
