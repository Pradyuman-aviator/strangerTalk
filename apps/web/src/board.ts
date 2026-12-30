// The page they both draw on: the canvas, the pens beside it, and a small copy in
// the chat, so that a doodle is seen even by someone who has not opened the page.
import { BRUSHES, COLOURS, Doodle, H, SHAPES, shape, W, type Op, type Shape, type Stroke } from './doodle.ts'
import { icon, loop } from './icons.ts'
import { inkOf, pictureOf, Sheet, widthOf } from './sheet.ts'
import { Sounds } from './sounds.ts'
import { load, save } from './store.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const PEN = { pen: 'Pen', crayon: 'Crayon', marker: 'Marker', rainbow: 'Rainbow', eraser: 'Eraser' }
const STAMP = { heart: 'Heart', star: 'Star', flower: 'Flower', spiral: 'Spiral' }
const SEND_EVERY = 230 // with what else a chat sends, this stays under the server's speed limit
const calm = matchMedia('(prefers-reduced-motion: reduce)')

type Says = {
  say(ops: Op[]): void
  card(el: HTMLElement): void // into the chat
  view(picture: string): void
  opened(on: boolean): void
  hint(text: string): void
}

export class Board {
  #on: Says
  #doodle = new Doodle(0)
  #theirs = 'Stranger'
  #live = false
  #sounds = new Sounds()
  #sheet: Sheet
  #cards = new Map<number, { el: HTMLElement; sheet: Sheet }>()
  #look = { brush: 0, colour: 0, size: 1 }
  #stamp: Shape | null = null
  #hand: { id: number; stroke: Stroke | null; x: number; y: number; at: number } | null = null
  #sentAt = 0
  #sending: ReturnType<typeof setTimeout> | undefined
  #tipOff: ReturnType<typeof setTimeout> | undefined

  constructor(on: Says) {
    this.#on = on
    this.#sounds.on = !load('quiet')
    this.#sheet = new Sheet($<HTMLCanvasElement>('paper'), this.#doodle.page, (s, x, y, now) => this.#tip(s, x, y, now))
    this.#tools()
    this.#pointer()
    $('board-close').onclick = () => this.open(false)
    $('board-save').onclick = () => {
      const a = Object.assign(document.createElement('a'), { href: pictureOf(this.#doodle.page), download: 'doodle.png' })
      a.click()
    }
    $('board-sound').onclick = () => {
      this.#sounds.toggle(!this.#sounds.on)
      save('quiet', !this.#sounds.on)
      this.#showSound()
      this.#sounds.pluck(7)
    }
    this.#showSound()
    document.addEventListener('keydown', (e) => {
      if ($('board').hidden || (e.target as Element).closest('textarea, dialog')) return
      if (e.key === 'Escape') this.open(false)
      else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) this.#undo()
      else return
      e.preventDefault()
    })
  }

  start(side: 0 | 1, theirs: string): void {
    this.stop()
    this.#cards.forEach((c) => c.sheet.stop())
    this.#cards.clear()
    this.#doodle = new Doodle(side)
    this.#theirs = theirs
    this.#live = true
    this.#sheet.turn(this.#doodle.page)
    this.#title()
  }

  /** The chat is over. What was drawn can still be looked at. */
  stop(): void {
    this.#live = false
    this.#hand = null
    clearTimeout(this.#sending)
    this.#sending = undefined
    this.open(false)
    this.#cards.forEach((c) => c.el.querySelector('.join')?.remove())
  }

  get isOpen(): boolean {
    return !$('board').hidden
  }

  open(on: boolean): void {
    if (on && !this.#live) return
    if (on === this.isOpen) return
    if (!on) this.#up(null)
    $('board').hidden = !on
    $('stamps').hidden = true
    $('tip').hidden = true
    if (on) this.#sounds.unlock()
    else this.#sounds.hush()
    this.#sheet.wake()
    this.#on.opened(on)
  }

  hear(ops: readonly Op[]): boolean {
    const at = this.#doodle.page
    const { drew, turned } = this.#doodle.hear(ops, performance.now())
    if (turned) this.#turned(at.number)
    if (drew) this.#card()
    this.#wake()
    return drew
  }

  recolour(): void {
    this.#sheet.recolour()
    this.#cards.forEach((c) => c.sheet.recolour())
    this.#show()
  }

  // ---- drawing ----

  #pointer() {
    const canvas = this.#sheet.canvas
    const nib = $('nib')
    const where = (e: PointerEvent): [number, number] => {
      const r = canvas.getBoundingClientRect()
      return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]
    }
    canvas.onpointerdown = (e) => {
      if (!this.#live || this.#hand || e.button) return
      e.preventDefault() // the message box keeps its focus, and a phone its keyboard
      canvas.setPointerCapture(e.pointerId)
      this.#sounds.unlock()
      $('stamps').hidden = true
      this.#on.hint('')
      const [x, y] = where(e)
      const stroke = this.#stamp ? null : this.#doodle.begin(this.#look)
      if (!this.#stamp && !stroke) return this.#on.hint('This page is full. Turn to a new one.')
      this.#hand = { id: e.pointerId, stroke, x, y, at: e.timeStamp }
      if (stroke) {
        this.#doodle.extend(stroke, x, y)
        this.#card()
        this.#send()
      } else this.#place(x, y)
      this.#wake()
    }
    canvas.onpointermove = (e) => {
      nib.hidden = e.pointerType === 'touch' || !this.#live
      const at = where(e)
      nib.style.left = `${(at[0] / W) * 100}%`
      nib.style.top = `${(at[1] / H) * 100}%`
      const hand = this.#hand
      if (hand?.id !== e.pointerId) return
      if (!hand.stroke) return this.#place(...at)
      // A fast hand makes several points between two frames. Following each one a little late takes the shake out.
      const all = e.getCoalescedEvents?.() ?? []
      for (const p of all.length ? all : [e]) {
        if (p.timeStamp - hand.at < 7) continue
        const [x, y] = where(p)
        const pull = Math.min(1, 0.5 * ((p.timeStamp - hand.at) / 8))
        hand.at = p.timeStamp
        hand.x += (x - hand.x) * pull
        hand.y += (y - hand.y) * pull
        this.#doodle.extend(hand.stroke, hand.x, hand.y)
      }
      this.#send()
      this.#wake()
    }
    canvas.onpointerup = (e) => this.#hand?.id === e.pointerId && this.#up(where(e))
    canvas.onpointercancel = (e) => this.#hand?.id === e.pointerId && this.#up(null)
    canvas.onpointerleave = () => (nib.hidden = true)
  }

  #up(at: [number, number] | null) {
    const hand = this.#hand
    this.#hand = null
    if (!hand) return
    if (hand.stroke) {
      if (at) this.#doodle.extend(hand.stroke, ...at)
      this.#doodle.end(hand.stroke)
      this.#sounds.lift(0)
    } else {
      const ghost = this.#sheet.ghost
      this.#sheet.ghost = null
      if (at && ghost) {
        if (!this.#doodle.stamp(this.#look, ghost.pts, performance.now())) this.#on.hint('This page is full. Turn to a new one.')
        this.#sounds.chime(hand.x)
        navigator.vibrate?.(10)
        this.#card()
      }
    }
    this.#send()
    this.#wake()
  }

  /** A stamp starts at a good size. Dragging away from its middle makes it bigger and turns it. */
  #place(x: number, y: number) {
    const { x: cx, y: cy } = this.#hand!
    const [far, angle] = [Math.hypot(x - cx, y - cy), Math.atan2(x - cx, cy - y)]
    const pulled = far > 45
    const pts = shape(this.#stamp!, cx, cy, pulled ? Math.min(420, far) : [45, 75, 120][this.#look.size]!, pulled ? angle : 0)
    this.#sheet.ghost = { ...this.#look, pts, order: 0, side: 0, over: true, gone: 0, from: Infinity, at: 0, rate: 0 }
    this.#sheet.wake()
  }

  #undo() {
    if (this.#hand || !this.#live || !this.#doodle.undo(performance.now())) return
    this.#sounds.takeBack()
    this.#send()
    this.#wake()
  }

  #turn() {
    if (!this.#live) return
    this.#up(null)
    const before = this.#doodle.page
    if (!this.#doodle.turn()) return this.#on.hint(before.strokes.length ? 'That was the last page in this notebook.' : 'This page is still clean.')
    this.#send()
    this.#turned(before.number)
  }

  #turned(from: number) {
    const canvas = this.#sheet.canvas
    if (this.#hand) this.#up(null)
    if (this.isOpen && !calm.matches) {
      const old = Object.assign(document.createElement('canvas'), { className: 'turning', width: canvas.width, height: canvas.height })
      old.getContext('2d')!.drawImage(canvas, 0, 0)
      old.onanimationend = () => old.remove()
      canvas.after(old)
    }
    if (this.isOpen) this.#sounds.turn()
    $('tip').hidden = true
    const card = this.#cards.get(from)?.el
    card?.classList.remove('now')
    card?.querySelector('.join')?.remove()
    this.#sheet.turn(this.#doodle.page)
    this.#title()
  }

  // ---- telling them ----

  #send() {
    if (this.#sending || !this.#doodle.waiting) return
    this.#sending = setTimeout(
      () => {
        this.#sending = undefined
        if (!this.#live) return
        const ops = this.#doodle.take()
        this.#sentAt = performance.now()
        if (ops.length) this.#on.say(ops)
        this.#send()
      },
      Math.max(50, this.#sentAt + SEND_EVERY - performance.now()),
    )
  }

  #wake() {
    this.#sheet.wake()
    this.#cards.get(this.#doodle.page.number)?.sheet.wake()
  }

  /** Runs wherever ink is flowing: it makes the sound, and moves the face that shows where they are. */
  #tip(s: Stroke, x: number, y: number, now: number) {
    if (s.gone || !this.isOpen) return
    const mine = s.side === this.#doodle.side
    if (mine && s.over) return // a stamp has a sound of its own
    this.#sounds.move(mine ? 0 : 1, s.brush, x, y, now, mine ? 1 : 0.5)
    if (mine) return
    const tip = $('tip')
    tip.hidden = false
    tip.style.left = `${(x / W) * 100}%`
    tip.style.top = `${(y / H) * 100}%`
    clearTimeout(this.#tipOff)
    this.#tipOff = setTimeout(() => {
      tip.hidden = true
      this.#sounds.lift(1)
    }, 900)
  }

  // ---- the small copy in the chat ----

  #card() {
    const page = this.#doodle.page
    if (this.#cards.has(page.number)) return
    const el = document.createElement('section')
    el.className = 'doodled now'
    const small = document.createElement('canvas')
    const look = Object.assign(document.createElement('button'), { type: 'button', className: 'small' })
    look.setAttribute('aria-label', 'Look at the doodle')
    look.append(small)
    look.onclick = () => (this.#live && page === this.#doodle.page ? this.open(true) : this.#on.view(pictureOf(page)))
    const join = Object.assign(document.createElement('button'), { type: 'button', className: 'outline join', textContent: `Draw with ${this.#theirs}` })
    join.onclick = () => this.open(true)
    el.append(look, join)
    this.#cards.set(page.number, { el, sheet: new Sheet(small, page) })
    this.#on.card(el)
  }

  // ---- the tools ----

  #tools() {
    const button = (label: string, run: () => void) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', title: label })
      b.setAttribute('aria-label', label)
      b.onpointerdown = (e) => e.preventDefault()
      b.onclick = () => {
        this.#sounds.unlock()
        run()
        this.#show()
      }
      return b
    }
    COLOURS.forEach((name, i) => {
      const b = button(name, () => {
        this.#look.colour = i
        if (BRUSHES[this.#look.brush] === 'eraser' || BRUSHES[this.#look.brush] === 'rainbow') this.#look.brush = 0
        this.#sounds.pluck(i + 3)
      })
      b.append(document.createElement('i'), loop())
      $('colours').append(b)
    })
    const size = button('Thickness', () => {
      this.#look.size = (this.#look.size + 1) % 3
      this.#sounds.pluck(9 - this.#look.size * 3)
    })
    size.id = 'size'
    size.append(document.createElement('i'))
    $('colours').append(size)

    BRUSHES.forEach((name, i) => {
      const b = button(PEN[name], () => {
        this.#look.brush = i
        this.#stamp = null
        $('stamps').hidden = true
        this.#sounds.pluck(i + 1)
      })
      b.append(icon(name))
      $('pens').append(b)
    })
    const stamps = button('Stamps', () => ($('stamps').hidden = !$('stamps').hidden))
    stamps.append(icon('heart'))
    const undo = button('Take back my last line', () => this.#undo())
    undo.append(icon('undo'))
    undo.className = 'apart'
    const turn = button('New page', () => this.#turn())
    turn.append(icon('page'))
    $('pens').append(stamps, undo, turn)
    for (const name of SHAPES) {
      const b = button(STAMP[name], () => {
        this.#stamp = name
        if (BRUSHES[this.#look.brush] === 'eraser') this.#look.brush = 0
        $('stamps').hidden = true
        this.#sounds.pluck(8)
      })
      b.append(icon(name))
      $('stamps').append(b)
    }
    this.#show()
  }

  /** The buttons show what the next line will look like. */
  #show() {
    const { brush, colour, size } = this.#look
    const plain = BRUSHES[brush] !== 'eraser' && BRUSHES[brush] !== 'rainbow'
    $('board').style.setProperty('--pen', BRUSHES[brush] === 'eraser' ? 'var(--quiet)' : inkOf(colour))
    ;[...$('colours').children].forEach((b, i) => {
      if (i < COLOURS.length) (b as HTMLElement).style.setProperty('--dip', inkOf(i))
      if (i < COLOURS.length) b.setAttribute('aria-pressed', String(plain && i === colour))
    })
    ;[...$('pens').children].forEach((b, i) => {
      if (i <= BRUSHES.length) b.setAttribute('aria-pressed', String(i === BRUSHES.length ? !!this.#stamp : !this.#stamp && i === brush))
    })
    const last = $('pens').children[BRUSHES.length]!
    last.replaceChildren(icon(this.#stamp ?? 'heart'))
    $('size').style.setProperty('--dot', `${[7, 13, 21][size]}px`)
    $('size').setAttribute('aria-label', `Thickness: ${['thin', 'medium', 'thick'][size]}`)
    $('nib').style.width = `${(widthOf(brush, size) / W) * 100}%`
  }

  #showSound() {
    const b = $('board-sound')
    b.replaceChildren(icon(this.#sounds.on ? 'sound' : 'silent'))
    b.setAttribute('aria-label', this.#sounds.on ? 'Turn sounds off' : 'Turn sounds on')
  }

  #title() {
    const n = this.#doodle.page.number
    $('board-title').textContent = n ? `Page ${n + 1}` : `You and ${this.#theirs}`
  }
}
