// One person's side of Doodle Stranger, with no screen attached.
//
// The promise it keeps: every message arrives once, in order, or the chat ends.
// Messages are numbered; anything the server has not acknowledged is sent again
// after a reconnect, as the same encrypted bytes, and the server drops repeats.
import { newKeys, openSession, type Sealed, type Session } from '@strangertalk/e2ee'
import type { EndReason, FromServer, ReportItem, ToServer } from '@strangertalk/protocol'

/** Points at an earlier message: its number, and whether the one who points wrote it. */
export type Ref = { n: number; mine: boolean }
/** What travels inside an encrypted message. A reply carries only a Ref, so nobody can put words in a quote. */
export type Payload = { text: string; re?: Ref } | { react: number; to: Ref } | { pick: number; round: number } | { swap: number } | { chill: boolean }
export type Match = { topic: string; q: number; side: 0 | 1; code: string }

export type Events = {
  online(count: number): void
  waiting(): void
  matched(m: Match): void
  /** `n` is the number of the message it came in. */
  payload(p: Payload, n: number): void
  /** The server has every message up to this number. */
  delivered(n: number): void
  typing(): void
  peer(state: 'here' | 'away'): void
  line(up: boolean): void
  ended(why: EndReason, until?: number): void
  banned(why: string, until: number): void
  reported(ok: boolean, proven: number): void
}

type Matched = Extract<FromServer, { type: 'matched' }>
type Room = {
  id: string
  token: string
  session: Promise<Session>
  outbox: Sealed[]
  have: number
  evidence: ReportItem[]
  live: boolean
  /** Leaving, blocking or a safety stop, kept until the server confirms that the chat is over. */
  finish: ToServer | null
}
type Search = { topic: string; lang: string; any: boolean; keys: Awaited<ReturnType<typeof newKeys>> }

const RETRY = [300, 700, 1500, 3000, 5000]
const GIVE_UP = 40_000 // the server holds a seat for 30 s after it notices
const ACK_WAIT = 8_000
const PROBE_EVERY = 20_000 // a browser cannot see that a line died unless it asks

export class Client {
  #url: string
  #device: string
  #on: Events
  #ws: WebSocket | null = null
  #up = false
  #closed = false
  #tries = 0
  #retry: ReturnType<typeof setTimeout> | undefined
  #ackTimer: ReturnType<typeof setTimeout> | undefined
  #probe: ReturnType<typeof setInterval>
  #probeTimer: ReturnType<typeof setTimeout> | undefined
  #report: ToServer | null = null // kept until the server answers
  #downSince = 0
  #search: Search | null = null
  #room: Room | null = null
  #outgoing: Promise<unknown> = Promise.resolve()
  #incoming: Promise<unknown> = Promise.resolve()

  constructor(url: string, device: string, on: Events) {
    this.#url = url
    this.#device = device
    this.#on = on
    this.#probe = setInterval(() => this.#check(), PROBE_EVERY)
    this.#connect()
  }

  // ---- what the screen can ask for ----

  async find(topic: string, lang: string): Promise<void> {
    const search: Search = { topic, lang, any: false, keys: await newKeys() } // new keys for every chat
    this.#search = search
    this.#room = null
    this.#ask(search)
  }

  anyone(): void {
    if (this.#search) this.#search.any = true
    this.#send({ type: 'anyone' })
  }

  cancel(): void {
    this.#search = null
    this.#send({ type: 'cancel' })
  }

  /** Encrypts and sends. Resolves to the message's number, for matching with delivered(). */
  say(p: Payload): Promise<number> {
    const room = this.#room
    const job = this.#outgoing.then(async () => {
      if (!room?.live) throw new Error('the chat is over')
      const sealed = await (await room.session).seal(JSON.stringify(p))
      room.outbox.push(sealed)
      if (this.#room === room) this.#sendSealed(sealed)
      return sealed.n
    })
    this.#outgoing = job.catch(() => {})
    return job
  }

  typing(): void {
    if (this.#room?.live) this.#send({ type: 'typing' })
  }

  leave(): void {
    this.#finish({ type: 'leave' })
  }

  block(): void {
    this.#finish({ type: 'block' })
  }

  flag(kind: 'minor' | 'peer-minor' | 'cuss'): void {
    this.#finish({ type: 'flag', kind })
  }

  /** Sends the other person's latest messages with proof that they are real. */
  report(reason: string): void {
    const room = this.#room
    if (!room) return
    const items: ReportItem[] = []
    let size = 0
    for (const item of room.evidence.toReversed()) {
      size += JSON.stringify(item).length * 3 // at most three bytes for each character
      if (items.length === 20 || size > 60_000) break
      items.unshift(item)
    }
    this.#report = { type: 'report', room: room.id, token: room.token, reason, items }
    this.#send(this.#report)
    this.#check()
  }

  /** The network changed, or the tab woke up: check the line now instead of waiting. */
  wake(): void {
    if (this.#closed) return
    if (this.#up) return this.#check()
    this.#tries = 0
    this.#connect()
  }

  /** Drops a line that is known to be dead and starts again. */
  drop(): void {
    const ws = this.#ws
    if (!ws) return
    this.#ws = null
    ws.close()
    this.#lost()
  }

  close(): void {
    this.#closed = true
    clearInterval(this.#probe)
    clearTimeout(this.#probeTimer)
    clearTimeout(this.#retry)
    clearTimeout(this.#ackTimer)
    this.#ws?.close()
  }

  // ---- the line ----

  #connect() {
    clearTimeout(this.#retry)
    this.#ws?.close()
    const ws = new WebSocket(this.#url)
    this.#ws = ws
    ws.onopen = () => {
      if (this.#ws !== ws) return
      this.#up = true
      this.#tries = 0
      this.#downSince = 0
      this.#send({ type: 'hello', device: this.#device })
      const room = this.#room
      if (room?.live) this.#send({ type: 'resume', room: room.id, token: room.token, have: room.have })
      else if (this.#search) this.#ask(this.#search)
      if (this.#report) this.#send(this.#report)
      if (!room?.live) this.#on.line(true) // in a chat, wait until the seat is ours again
    }
    ws.onmessage = (e) => {
      if (this.#ws !== ws) return
      clearTimeout(this.#probeTimer)
      this.#probeTimer = undefined
      this.#receive(JSON.parse(e.data as string) as FromServer)
    }
    ws.onclose = () => {
      if (this.#ws !== ws) return
      this.#ws = null
      this.#lost()
    }
  }

  /** Any answer proves the line works. None within a few seconds means it is dead. */
  #check() {
    if (!this.#up || this.#probeTimer) return
    this.#send({ type: 'hello', device: this.#device })
    this.#probeTimer = setTimeout(() => this.drop(), ACK_WAIT)
  }

  #finish(m: ToServer) {
    const room = this.#room
    if (!room?.live) return
    room.finish = m
    this.#send(m)
    this.#check()
  }

  #lost() {
    clearTimeout(this.#probeTimer)
    this.#probeTimer = undefined
    clearTimeout(this.#ackTimer)
    this.#ackTimer = undefined
    if (this.#closed) return
    this.#up = false
    this.#downSince ||= Date.now()
    this.#on.line(false)
    if (this.#room?.live && Date.now() - this.#downSince > GIVE_UP) this.#over('dropped')
    const wait = RETRY[Math.min(this.#tries++, RETRY.length - 1)]!
    // The random part keeps everyone from coming back in the same instant after a restart.
    this.#retry = setTimeout(() => this.#connect(), wait * (0.7 + Math.random() * 0.6))
  }

  #send(m: ToServer) {
    if (this.#up) this.#ws!.send(JSON.stringify(m))
  }

  #sendSealed(s: Sealed) {
    this.#send({ type: 'msg', ...s })
    // No answer for a while means the line is dead even if the browser has not noticed.
    this.#ackTimer ??= setTimeout(() => this.drop(), ACK_WAIT)
  }

  #ask(s: Search) {
    this.#send({ type: 'find', topic: s.topic, lang: s.lang, pub: s.keys.pub })
    if (s.any) this.#send({ type: 'anyone' })
  }

  // ---- what the server says ----

  #receive(m: FromServer) {
    const room = this.#room
    switch (m.type) {
      case 'welcome':
        return this.#on.online(m.online ?? 0)
      case 'waiting':
        this.#on.online(m.online ?? 0)
        return this.#on.waiting()
      case 'matched':
        return this.#start(m)
      case 'banned':
        this.#search = null
        return this.#on.banned(m.why, m.until)
      case 'reported':
        this.#report = null
        return this.#on.reported(m.why !== 'failed', m.count ?? 0)
      case 'ended':
        if (room?.live) this.#over(m.why, m.until)
        return
    }
    if (!room?.live) return
    switch (m.type) {
      case 'ack':
        room.outbox = room.outbox.filter((s) => s.n > m.n)
        clearTimeout(this.#ackTimer)
        this.#ackTimer = room.outbox.length ? setTimeout(() => this.drop(), ACK_WAIT) : undefined
        return this.#on.delivered(m.n)
      case 'msg':
        if (m.n <= room.have) return // a repeat after a reconnect
        room.have = m.n
        this.#incoming = this.#incoming.then(() => this.#open(room, m))
        return
      case 'typing':
        return this.#on.typing()
      case 'peer':
        return this.#on.peer(m.state === 'back' ? 'here' : 'away')
      case 'resumed':
        room.outbox = room.outbox.filter((s) => s.n > m.got)
        if (m.got) this.#on.delivered(m.got)
        if (room.finish) return this.#finish(room.finish)
        for (const s of room.outbox) this.#sendSealed(s)
        this.#on.line(true)
        return this.#on.peer(m.state)
    }
  }

  #start(m: Matched) {
    const search = this.#search
    if (!search) return this.#send({ type: 'leave' }) // cancelled a moment too late
    if (search.keys.pub !== m.mine) return // an answer to an older search, which the newer one has already ended
    this.#search = null
    const session = openSession({ ...search.keys, peerPub: m.pub, room: m.room, side: m.side })
    const room: Room = { id: m.room, token: m.token, session, outbox: [], have: 0, evidence: [], live: true, finish: null }
    this.#room = room
    session.then(
      (s) => room.live && this.#on.matched({ topic: m.topic, q: m.q, side: m.side, code: s.code }),
      () => this.leave(), // their key was not a key
    )
  }

  async #open(room: Room, m: Extract<FromServer, { type: 'msg' }>) {
    try {
      const { text, key } = await (await room.session).open(m)
      const payload = parse(text)
      if (!payload) return // never shown, so nothing to report
      // Only words are evidence. Otherwise twenty quick reactions would push a nasty message out.
      if ('text' in payload) {
        room.evidence.push({ n: m.n, ts: m.ts, text, key, commit: m.commit, stamp: m.stamp })
        if (room.evidence.length > 20) room.evidence.shift()
      }
      if (room.live) this.#on.payload(payload, m.n)
    } catch {
      // Changed on the way, or not made by our page. Nothing in it can be trusted.
    }
  }

  #over(why: EndReason, until?: number) {
    if (this.#room) this.#room.live = false
    clearTimeout(this.#ackTimer)
    this.#ackTimer = undefined
    this.#on.ended(why, until)
  }
}

/** Another person's browser wrote this, so nothing about its shape is taken for granted. */
function parse(text: string): Payload | null {
  const p = JSON.parse(text) as Record<string, unknown>
  if (typeof p?.text === 'string') {
    const re = ref(p.re)
    return { text: p.text.slice(0, 1000), ...(re && { re }) }
  }
  const to = ref(p?.to)
  if (whole(p?.react) && to) return { react: p.react, to }
  if (whole(p?.pick) && whole(p?.round)) return { pick: p.pick, round: p.round }
  if (whole(p?.swap)) return { swap: p.swap }
  if (typeof p?.chill === 'boolean') return { chill: p.chill }
  return null
}

function ref(r: unknown): Ref | null {
  const { n, mine } = (r ?? {}) as Record<string, unknown>
  return whole(n) && typeof mine === 'boolean' ? { n, mine } : null
}

/** A whole number of a sensible size. -1 means "took the reaction back". */
function whole(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= -1 && (n as number) < 1_000_000
}
