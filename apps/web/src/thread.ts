// The list of messages: bubbles, quotes, reactions, and the ways to act on one.
// Every gesture has a button that does the same, so nothing needs a swipe or a mouse.
import { onlyEmoji } from './emoji.ts'
import { icon } from './icons.ts'
import { jpegUrl } from './photos.ts'

/** Both sides must agree on this list, because only a position in it is sent. */
export const REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥'] as const
const NAMES = ['Love', 'Funny', 'Wow', 'Sad', 'Agree', 'Fire']

const JOIN = 120_000 // messages this close together share one time
const LONGEST = 1000 // things kept on screen: a flood of messages must not slow the page down
const PULL = 56 // how far a finger must drag before letting go means "reply"

export type Line = {
  el: HTMLElement
  bubble: HTMLElement
  more: HTMLButtonElement
  chip: HTMLButtonElement
  text: string
  picture?: Picture
  mine: boolean
  /** The message's number, or 0 until it is encrypted. */
  n: number
  at: number
  picks: { mine: number; yours: number }
}

/** A photo in a message. Theirs stays blurred until it is tapped, because nobody has checked it. */
export class Picture {
  readonly el = Object.assign(document.createElement('button'), { type: 'button', className: 'picture' })
  #img: HTMLImageElement | null = null
  #view: (src: string) => void

  constructor(w: number, h: number, view: (src: string) => void) {
    this.#view = view
    const shape = Math.min(2, Math.max(0.6, w / h))
    this.el.style.aspectRatio = String(shape)
    this.el.style.width = `${Math.round(Math.min(260, 300 * shape))}px`
    this.#say('Arriving')
    this.el.onclick = (e) => {
      if (!this.#img) return
      e.stopPropagation() // the bubble would open its tray
      if (!this.el.classList.contains('hidden')) return this.#view(this.#img.src)
      this.el.classList.remove('hidden')
      this.#say('')
    }
  }

  show(data: Uint8Array, hide: boolean): void {
    this.#img = Object.assign(new Image(), { alt: '', draggable: false, src: jpegUrl(data) })
    this.#img.onerror = () => this.lost()
    this.el.prepend(this.#img)
    this.el.classList.toggle('hidden', hide)
    this.#say(hide ? 'Tap to see the photo' : '')
  }

  lost(): void {
    this.#img?.remove()
    this.#img = null
    this.el.classList.remove('hidden')
    this.#say('This photo did not arrive')
  }

  #say(words: string) {
    this.el.querySelector('span')?.remove()
    if (words) this.el.append(Object.assign(document.createElement('span'), { textContent: words }))
    this.el.setAttribute('aria-label', words || 'Open the photo')
  }
}

export class Thread {
  #log: HTMLElement
  #jump: HTMLButtonElement
  #on: { reply(l: Line): void; react(l: Line, pick: number): void }
  #lines: Line[] = []
  #count = 0
  #theirName = ''
  #open = false // false once the chat has ended: reading and copying still work
  #tray: { el: HTMLElement; line: Line } | null = null
  #follow = true
  #last = 0 // where the log was scrolled to, to tell a person's scroll up from ours down
  #unread = 0
  #dragged = false

  constructor(log: HTMLElement, jump: HTMLButtonElement, on: { reply(l: Line): void; react(l: Line, pick: number): void }) {
    this.#log = log
    this.#jump = jump
    this.#on = on
    log.addEventListener('scroll', () => {
      const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 60
      if (atEnd) this.#follow = true
      else if (log.scrollTop < this.#last - 1) this.#follow = false
      this.#last = log.scrollTop
      this.#showJump()
    })
    // The keyboard, a hint or the emoji panel takes room from the log: the newest line stays in view.
    new ResizeObserver(() => this.#follow && this.end(false)).observe(log)
    jump.onclick = () => this.end()
    document.addEventListener('pointerdown', (e) => {
      if (this.#tray && !this.#tray.line.el.contains(e.target as Node)) this.closeTray()
    })
    log.addEventListener('keydown', (e) => this.#keys(e))
    this.#swipes()
  }

  get count(): number {
    return this.#count
  }

  start(theirName: string): void {
    this.closeTray()
    this.#log.replaceChildren()
    this.#lines = []
    this.#count = 0
    this.#theirName = theirName
    this.#open = true
    this.#follow = true
    this.#last = 0
    this.#unread = 0
    this.#showJump()
  }

  stop(): void {
    this.#open = false
    this.closeTray()
    this.#log.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => (b.disabled = true))
  }

  /** Adds anything to the log, and keeps the newest line in view unless they scrolled up to read. */
  add(el: HTMLElement, mine = false): void {
    const last = this.#log.lastElementChild
    if (last?.classList.contains('writing')) last.before(el)
    else this.#log.append(el)
    while (this.#log.childElementCount > LONGEST) this.#dropOldest()
    if (this.#follow || mine) this.end()
  }

  end(smooth = true): void {
    this.#follow = true
    this.#unread = 0
    this.#log.scrollTo({ top: this.#log.scrollHeight, behavior: smooth ? 'auto' : 'instant' }) // auto: whatever the CSS says
    this.#showJump()
  }

  find(n: number, mine: boolean): Line | undefined {
    return n > 0 ? this.#lines.findLast((l) => l.n === n && l.mine === mine) : undefined
  }

  message(text: string, mine: boolean, n: number, re?: Line, picture?: Picture): Line {
    const el = document.createElement('div')
    el.className = `msg ${mine ? 'mine' : 'yours'}`
    const bubble = document.createElement('div')
    bubble.className = 'bubble'
    if (re) bubble.append(this.#quote(re))
    // Never as HTML: a stranger wrote it.
    bubble.append(picture?.el ?? Object.assign(document.createElement('span'), { className: 'words', textContent: text }))
    if (picture) el.classList.add('pic')
    else if (!re && onlyEmoji(text)) el.classList.add('big-emoji')

    const more = Object.assign(document.createElement('button'), { type: 'button', className: 'more', tabIndex: -1 })
    more.setAttribute('aria-label', 'React, reply or copy')
    more.append(icon('smile'))
    const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'chip', hidden: true })
    const now = new Date()
    const when = document.createElement('span')
    when.className = 'when'
    when.append(Object.assign(document.createElement('time'), { textContent: now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }), dateTime: now.toISOString() }))
    if (mine) when.append(icon('clock'), icon('tick'))
    const pull = document.createElement('span')
    pull.className = 'pull'
    pull.append(icon('reply'))
    el.append(pull, bubble, more, chip, when)

    const line: Line = { el, bubble, more, chip, text, picture, mine, n, at: now.getTime(), picks: { mine: -1, yours: -1 } }
    more.onclick = (e) => (this.#tray?.line === line ? this.closeTray() : this.#openTray(line, e.detail === 0))
    chip.onclick = () => this.#pick(line, line.picks.mine < 0 ? line.picks.yours : line.picks.mine)
    bubble.onclick = (e) => {
      // A tap opens the tray on a phone. With a mouse it is there on hover, and a click may be selecting text.
      if ((e as PointerEvent).pointerType !== 'touch' || this.#dragged || getSelection()?.toString()) return
      if (this.#tray?.line === line) this.closeTray()
      else this.#openTray(line, false)
    }

    const before = this.#lines.at(-1)
    const next = [...this.#log.children].findLast((c) => !c.classList.contains('writing'))
    if (before && before.el === next && before.mine === mine && line.at - before.at < JOIN) {
      before.el.classList.add('joined')
      el.classList.add('joins')
    }
    if (before) before.more.tabIndex = -1
    more.tabIndex = 0 // one stop for the Tab key; the arrow keys go through the rest
    this.#lines.push(line)
    this.#count++
    if (!mine && !this.#follow) this.#unread++
    this.add(el, mine)
    this.#showJump()
    return line
  }

  react(line: Line, whose: 'mine' | 'yours', pick: number): void {
    line.picks[whose] = REACTIONS[pick] ? pick : -1
    const { mine, yours } = line.picks
    const faces = [...new Set([yours, mine])].filter((p) => p >= 0)
    line.chip.hidden = !faces.length
    line.chip.textContent = faces.map((p) => REACTIONS[p]).join('') + (mine >= 0 && mine === yours ? ' 2' : '')
    line.chip.classList.toggle('picked', mine >= 0)
    const said = [yours >= 0 && `${this.#theirName}: ${NAMES[yours]}`, mine >= 0 && `You: ${NAMES[mine]}`].filter(Boolean).join('. ')
    line.chip.setAttribute('aria-label', said)
    line.el.classList.toggle('has-chip', faces.length > 0)
    if (this.#follow) this.end()
  }

  closeTray(): void {
    if (!this.#tray) return
    const { el, line } = this.#tray
    this.#tray = null
    if (el.contains(document.activeElement)) line.more.focus()
    line.el.classList.remove('open')
    el.remove()
  }

  // ---- parts ----

  /** Keeps the first two, which say who is here and show the safety pictures. */
  #dropOldest() {
    const old = this.#log.children[2]!
    if (this.#tray?.line.el === old) this.closeTray()
    old.remove()
    const i = this.#lines.findIndex((l) => l.el === old)
    if (i >= 0) this.#lines.splice(i, 1)
  }

  #quote(re: Line): HTMLElement {
    const q = Object.assign(document.createElement('button'), { type: 'button', className: 'quote' })
    q.append(Object.assign(document.createElement('b'), { textContent: re.mine ? 'You' : this.#theirName }), Object.assign(document.createElement('span'), { textContent: re.text.slice(0, 160) }))
    q.onclick = (e) => {
      e.stopPropagation()
      if (this.#dragged) return
      this.#follow = false
      re.el.scrollIntoView({ block: 'center' })
      re.el.classList.remove('found')
      void re.el.offsetWidth // lets the same highlight run twice
      re.el.classList.add('found')
    }
    return q
  }

  #openTray(line: Line, byKeyboard: boolean) {
    this.closeTray()
    const el = document.createElement('div')
    el.className = 'tray'
    el.setAttribute('role', 'group')
    el.setAttribute('aria-label', 'React, reply or copy')
    if (this.#open) {
      const row = document.createElement('div')
      REACTIONS.forEach((face, i) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: face, title: NAMES[i]! })
        b.setAttribute('aria-label', NAMES[i]!)
        b.setAttribute('aria-pressed', String(line.picks.mine === i))
        b.style.setProperty('--i', String(i))
        b.onclick = () => {
          this.closeTray()
          this.#pick(line, i)
        }
        row.append(b)
      })
      el.append(row)
    }
    const acts = document.createElement('div')
    const act = (name: 'reply' | 'copy', label: string, run: () => void) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'act' })
      b.append(icon(name), label)
      b.onclick = run
      acts.append(b)
    }
    if (this.#open) act('reply', 'Reply', () => (this.closeTray(), this.#on.reply(line)))
    if (!line.picture)
      act('copy', 'Copy', () => {
        navigator.clipboard?.writeText(line.text).catch(() => {})
        this.closeTray()
      })
    if (!acts.childElementCount && !el.childElementCount) return // a photo in a chat that is over
    el.append(acts)
    line.el.append(el)
    line.el.classList.add('open')
    this.#tray = { el, line }
    const room = line.bubble.getBoundingClientRect().top - this.#log.getBoundingClientRect().top
    el.classList.toggle('below', room < el.offsetHeight + 10)
    if (byKeyboard) el.querySelector('button')!.focus()
  }

  #pick(line: Line, i: number) {
    if (!this.#open || line.n === 0) return
    const pick = line.picks.mine === i ? -1 : i
    this.react(line, 'mine', pick)
    this.#on.react(line, pick)
  }

  #showJump() {
    this.#jump.hidden = this.#follow
    this.#jump.dataset.count = this.#unread ? String(Math.min(99, this.#unread)) : ''
    this.#jump.setAttribute('aria-label', this.#unread ? `${this.#unread} new, go to the latest` : 'Go to the latest')
  }

  #keys(e: KeyboardEvent) {
    if (e.key === 'Escape' && this.#tray) {
      e.stopPropagation()
      return this.closeTray()
    }
    const i = this.#lines.findIndex((l) => l.more === e.target)
    const to = this.#lines[i + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0)]
    if (i < 0 || !to || to.more === e.target) return
    e.preventDefault()
    this.#lines[i]!.more.tabIndex = -1
    to.more.tabIndex = 0
    to.more.focus()
  }

  /** Drag a message to the right and let go to reply. CSS leaves up and down to the browser. */
  #swipes() {
    let line: Line | undefined
    let [x, y, by] = [0, 0, 0]
    const rest = (reply: boolean) => {
      const l = line
      line = undefined
      if (!l || !by) return
      by = 0
      l.el.classList.remove('dragged', 'far')
      l.el.style.removeProperty('--by')
      setTimeout(() => (this.#dragged = false)) // after the click that ends the drag
      if (reply) this.#on.reply(l)
    }
    this.#log.addEventListener('pointerdown', (e) => {
      rest(false)
      // The left edge belongs to the phone's own "back" swipe.
      if (e.pointerType !== 'touch' || !e.isPrimary || !this.#open || e.clientX < 24) return
      const el = (e.target as Element).closest('.bubble')
      line = this.#lines.find((l) => l.bubble === el)
      ;[x, y] = [e.clientX, e.clientY]
    })
    this.#log.addEventListener('pointermove', (e) => {
      if (!line || !e.isPrimary) return
      const [dx, dy] = [e.clientX - x, e.clientY - y]
      if (!by) {
        if (Math.abs(dy) > 12) return void (line = undefined)
        if (dx < 10 || dx < Math.abs(dy) * 1.5) return
        this.closeTray()
        this.#dragged = true
        line.el.classList.add('dragged')
        line.el.setPointerCapture(e.pointerId)
      }
      by = Math.max(1, dx < PULL ? dx : PULL + (dx - PULL) * 0.2) // it gets heavier once far enough
      line.el.style.setProperty('--by', `${by}px`)
      const far = dx >= PULL
      if (far && !line.el.classList.contains('far')) navigator.vibrate?.(12)
      line.el.classList.toggle('far', far)
    })
    this.#log.addEventListener('pointerup', () => rest(by >= PULL))
    this.#log.addEventListener('pointercancel', () => rest(false))
  }
}
