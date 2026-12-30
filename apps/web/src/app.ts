// The screens. Everything about the connection is in client.ts and everything
// about what may be sent is in guard.ts; this file only shows and asks.
import { away, draw, face, phone, plane, snapped, writing, type Doodle } from '@strangertalk/doodles'
import { langs, reasons, topics, type EndReason } from '@strangertalk/protocol'
import { Client, type Match } from './client.ts'
import { Agreement, type Change } from './agree.ts'
import { Board } from './board.ts'
import { emojiPanel } from './emoji.ts'
import { Guard, isAdult } from './guard.ts'
import { icon, isIcon, loop, svg } from './icons.ts'
import { someone, type Someone } from './names.ts'
import { jpegUrl, shrink, type Photo } from './photos.ts'
import { questionFor } from './questions.ts'
import { deviceId, load, save } from './store.ts'
import { Picture, Thread, type Line } from './thread.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const TOPIC: Record<string, string> = { cp: 'CP and DSA', opensource: 'Open source', music: 'Music', movies: 'Movies and shows', gaming: 'Gaming', college: 'College', life: 'Life', anything: 'Anything' }
const LANG: Record<string, string> = { en: 'English', hinglish: 'Hinglish', hi: 'हिन्दी' }
const REASON: Record<string, string> = { underage: 'They seem to be under 18', sexual: 'Sexual messages', abuse: 'Abuse, threats or hate', spam: 'Spam or selling something', other: 'Something else' }
const PERSONAL = { phone: 'Send your phone number to a stranger?', email: 'Send an email address to a stranger?', handle: 'Send your username to a stranger?' }
const DAY = 86_400_000

const screens = ['home', 'waiting', 'chat', 'blocked'] as const
const pictures = { home: ['phone', phone], waiting: ['plane', plane], blocked: ['away', away] } as const
let screen: (typeof screens)[number] | '' = ''
let doodle: Doodle | null = null
let cut: Doodle | null = null
let faces: Doodle[] = [] // the drawings inside the chat; the first is the one at the top

let guard = new Guard()
let match: Match | null = null
let live = false
let choice = { topic: 'anything', lang: 'en' }
const unsent = new Map<number, HTMLElement>()
const thread = new Thread($('log'), $<HTMLButtonElement>('jump'), {
  reply: (line) => replyTo(line),
  react: (line, pick) => void client.say({ react: pick, to: { n: line.n, mine: line.mine } }).catch(() => {}),
})

const client = new Client(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`, deviceId(), {
  online(count) {
    $('count').hidden = count < 10 // a small number is more off-putting than none
    $('count').textContent = `${count} people are here right now`
  },
  waiting() {},
  matched(m) {
    match = m
    startChat(m)
  },
  payload(p, n) {
    if ('text' in p) {
      const seen = guard.incoming(p.text)
      if (seen.minor) return client.flag('peer-minor')
      setTyping(false)
      // What is theirs to them is not ours to us, so the side is turned round.
      thread.message(seen.text, false, n, p.re && thread.find(p.re.n, !p.re.mine))
      if (document.hidden) document.title = 'New message | Doodle Stranger'
    } else if ('react' in p) {
      const line = thread.find(p.to.n, !p.to.mine)
      if (line) thread.react(line, 'yours', p.react)
    } else if ('pick' in p) question?.theirs(p.round, p.pick)
    else if ('chill' in p) agreed('chill', deals.chill.hear(p.chill))
    else if ('photos' in p) agreed('photos', deals.photos.hear(p.photos))
    else if ('photo' in p) {
      setTyping(false)
      const picture = new Picture(p.photo.w, p.photo.h, view)
      thread.message('Photo', false, n, p.re && thread.find(p.re.n, !p.re.mine), picture)
      if (document.hidden) document.title = 'New photo | Doodle Stranger'
    } else if ('draw' in p) {
      if (board.hear(p.draw)) setDrawing()
    } else if (p.swap > (question?.round ?? 0)) ask(p.swap)
  },
  picture(n, data) {
    const picture = thread.find(n, false)?.picture
    if (data) picture?.show(data, true)
    else picture?.lost()
  },
  delivered(n) {
    for (const [k, el] of unsent) {
      if (k > n) continue
      el.classList.remove('unsent')
      unsent.delete(k)
    }
  },
  typing: () => setTyping(true),
  peer(state) {
    peerAway = state === 'away'
    showStatus()
  },
  line(up) {
    lineUp = up
    showStatus()
  },
  ended: (why, until) => endChat(why, until),
  banned: (why, until) => block(why as 'age' | 'cuss' | 'reports', until),
  reported(ok, proven) {
    if (screen !== 'chat') return
    tell(!ok ? 'Your report could not be saved. Please try again in a minute.' : proven ? 'Report sent. Thank you for looking out for the next person.' : 'Report sent. They had not written anything we could check.')
  },
})

const board = new Board({
  say: (ops) => void client.say({ draw: ops }).catch(() => {}),
  card: (el) => thread.add(el),
  view,
  hint,
  opened(on) {
    $('chat').classList.toggle('drawing', on)
    $('doodle').setAttribute('aria-pressed', String(on))
    if (on) {
      showPanel(false)
      if (matchMedia('(pointer: coarse)').matches) box.blur() // the page needs the keyboard's place
    }
  },
})

// ---- moving between screens ----

function show(next: (typeof screens)[number]) {
  if (screen === next) return
  screen = next
  for (const s of screens) $(s).hidden = s !== next
  doodle?.stop()
  doodle = null
  cut?.stop()
  cut = null
  faces.forEach((f) => f.stop())
  faces = []
  if (next !== 'chat') {
    const [id, scene] = pictures[next]
    doodle = draw($<HTMLCanvasElement>(id), scene())
  }
  scrollTo(0, 0)
}

function home() {
  live = false
  match = null
  const b = load('blocked')
  if (b && b.until > Date.now()) return block(b.why, b.until)
  const birth = load('birth')
  if (birth && !isAdult(birth.year, birth.month)) return tooYoung()
  show('home')
}

// ---- finding someone ----

function chips(into: string, name: 'topic' | 'lang', values: readonly string[], labels: Record<string, string>) {
  const picked = load(name)
  choice[name] = picked && values.includes(picked) ? picked : name === 'topic' ? 'anything' : 'en'
  for (const v of values) {
    const input = Object.assign(document.createElement('input'), { type: 'radio', name, value: v, checked: v === choice[name] })
    input.onchange = () => {
      choice[name] = v
      save(name, v)
    }
    const label = document.createElement('label')
    const words = Object.assign(document.createElement('span'), { textContent: labels[v] ?? v })
    if (name === 'topic' && isIcon(v)) words.prepend(icon(v))
    label.append(input, words)
    $(into).append(label)
  }
}

let widen: ReturnType<typeof setTimeout> | undefined

async function search() {
  const b = load('blocked')
  if (b && b.until > Date.now()) return block(b.why, b.until)
  if (!load('birth')) {
    // One wrong tap could shut an adult out for years, so the date is shown back before it counts.
    // Everyone sees the same words: saying "you are too young" here would only teach people to lie.
    let given: Awaited<ReturnType<typeof askBirth>>
    do {
      given = await askBirth('You must be 18 or over. We only ask once, and the answer stays on your device.')
      if (!given) return
      $('birth-said').textContent = new Date(given.year, given.month - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    } while (!(await open('birth-check')))
    save('birth', given)
  }
  const birth = load('birth')!
  if (!isAdult(birth.year, birth.month)) return tooYoung()

  live = false
  match = null
  doodle?.tighten(true)
  show('waiting')
  $('waiting-for').textContent = `${TOPIC[choice.topic]}, in ${LANG[choice.lang]}. Keep this page open.`
  $('anyone').hidden = true
  clearTimeout(widen)
  if (choice.topic !== 'anything') widen = setTimeout(() => ($('anyone').hidden = false), 10_000)
  await client.find(choice.topic, choice.lang)
}

// ---- the chat ----

let peerAway = false
let lineUp = true
let typing = false
let drawing: ReturnType<typeof setTimeout> | undefined
let typingOff: ReturnType<typeof setTimeout> | undefined
let them: Someone = { name: 'Stranger', animal: 'cat' }
let replying: Line | null = null
let began = 0

function startChat(m: Match) {
  clearTimeout(widen)
  guard = new Guard()
  deals = {
    chill: new Agreement((want) => void client.say({ chill: want }).catch(() => {})),
    photos: new Agreement((want) => void client.say({ photos: want }).catch(() => {})),
  }
  for (const what of ['chill', 'photos'] as const) agreed(what, null)
  closePhoto()
  question = null
  unsent.clear()
  live = true
  peerAway = false
  lineUp = true
  typing = false
  began = Date.now()
  const me = someone(m.code, m.side)
  them = someone(m.code, m.side ? 0 : 1)
  thread.start(them.name)
  board.start(m.side, them.name)
  replyTo(null)
  showPanel(false)
  $('name').textContent = them.name
  $('composer').hidden = false
  $('over').hidden = true
  $('block').hidden = false
  $('next').hidden = false
  hint('')
  const text = $<HTMLTextAreaElement>('text')
  text.value = ''
  sized()
  show('chat')
  faces.forEach((f) => f.stop()) // the chat screen may already have been open
  faces = [draw($<HTMLCanvasElement>('face'), face(them.animal)), draw($<HTMLCanvasElement>('tip-face'), face(them.animal))]
  showStatus()

  const met = document.createElement('div')
  met.className = 'met'
  met.append(portrait(me, 'You are'), svg(['M2 13C22 26 34 1 58 12 78 21 92 6 118 13'], '0 0 120 26'), portrait(them, 'They are'))
  $('log').append(met)

  const safe = document.createElement('details')
  safe.className = 'told'
  const title = document.createElement('summary')
  title.textContent = `You are both here${m.topic === 'anything' ? '' : ` for ${TOPIC[m.topic]}`}. Only you two can read this.`
  const code = document.createElement('span')
  code.className = 'code'
  code.textContent = m.code
  safe.append(title, 'Their screen shows these same four pictures. If it ever shows different ones, someone is in the middle.', code)
  $('log').append(safe)
  ask(0)
  if (!load('tips')) {
    save('tips', true)
    tell(matchMedia('(pointer: coarse)').matches ? 'Swipe a message to the right to reply. Tap it to react.' : 'Point at a message to react or reply.')
  }
  if (document.hidden) document.title = 'Someone is here | Doodle Stranger'
  if (matchMedia('(pointer: fine)').matches) text.focus()
}

/** A face with its name for this chat. */
function portrait(who: Someone, says: string): HTMLElement {
  const el = document.createElement('figure')
  const canvas = Object.assign(document.createElement('canvas'), { className: 'doodle face' })
  canvas.setAttribute('aria-hidden', 'true')
  el.append(canvas, Object.assign(document.createElement('figcaption'), { textContent: says }), Object.assign(document.createElement('strong'), { textContent: who.name }))
  faces.push(draw(canvas, face(who.animal)))
  return el
}

function showStatus() {
  const away = !lineUp || peerAway
  $('status').textContent = !live ? 'gone' : !lineUp ? 'You are offline, reconnecting' : peerAway ? 'lost connection, waiting for them' : typing ? 'writing' : drawing ? 'drawing' : deals.chill.on ? 'chill mode' : 'here now'
  $('status').dataset.is = !live || away ? 'away' : 'here'
  $('chat').classList.toggle('gone', !live)
}

let scribble: { el: HTMLElement; pen: Doodle } | null = null

function setTyping(on: boolean) {
  clearTimeout(typingOff)
  typing = on
  if (on) typingOff = setTimeout(() => setTyping(false), 4000)
  showStatus()
  faces[0]?.tighten(on)
  if (on === !!scribble) return
  scribble?.pen.stop()
  scribble?.el.remove()
  scribble = null
  if (!on) return
  const el = document.createElement('div')
  el.className = 'writing'
  el.setAttribute('aria-hidden', 'true') // the status line says it
  const canvas = Object.assign(document.createElement('canvas'), { className: 'doodle' })
  el.append(canvas)
  thread.add(el)
  scribble = { el, pen: draw(canvas, writing()) }
}

/** They drew something a moment ago. */
function setDrawing() {
  clearTimeout(drawing)
  drawing = setTimeout(() => {
    drawing = undefined
    showStatus()
  }, 1500)
  showStatus()
}

function tell(text: string) {
  thread.add(Object.assign(document.createElement('p'), { className: 'told', textContent: text }))
}

function hint(text: string) {
  $('hint').textContent = text
  $('hint').hidden = !text
}

function replyTo(line: Line | null) {
  replying = line
  $('replying').hidden = !line
  if (!line) return
  $('reply-name').textContent = line.mine ? 'Your message' : them.name
  $('reply-text').textContent = line.text.slice(0, 160)
  $('text').focus()
}

/** The send button slides in once there is something to send, and the box grows with the words. */
function sized() {
  $('composer').classList.toggle('ready', !!box.value.trim())
  if (GROWS) return
  box.style.height = 'auto'
  box.style.height = `${box.scrollHeight}px`
}

function deliver(text: string) {
  const re = replying?.n ? replying : undefined
  const line = thread.message(text, true, 0, re)
  line.el.classList.add('unsent')
  replyTo(null)
  client.say({ text, ...(re && { re: { n: re.n, mine: re.mine } }) }).then(
    (n) => {
      line.n = n
      unsent.set(n, line.el)
    },
    () => {},
  )
}

let lastTyping = 0

async function submit(personalOk = false) {
  if (!live) return
  const d = guard.outgoing(box.value, { personalOk })
  hint('')
  switch (d.do) {
    case 'send':
      box.value = ''
      sized()
      $('send').classList.add('flown')
      lastTyping = 0
      deliver(d.text)
      if (d.warnWords !== undefined) hint(d.warnWords === 1 ? 'One more bad word ends this chat.' : `Bad words turn into stars. ${d.warnWords} more and the chat ends.`)
      return
    case 'refuse':
      if (d.why === 'link') hint('Links are not allowed here. Say it in words instead.')
      if (d.why === 'nudes') hint('Asking for nude pictures is not allowed here.')
      if (d.why === 'asl') hint('Everyone gets asked that. Try the question above, or say what you did today.')
      return
    case 'confirm':
      $('personal-title').textContent = PERSONAL[d.what]
      if (await open('personal')) await submit(true)
      return
    case 'ask-birth': {
      const said = load('birth')!
      for (const text of ['Please enter it again to keep chatting.', 'That is not what you entered before. Please check it.']) {
        const given = await askBirth(text)
        if (!given) return // the message stays in the box, unsent
        if (given.year === said.year && given.month === said.month) {
          guard.confirmBirth()
          return submit(personalOk)
        }
      }
      return stop('minor')
    }
    case 'end':
      return stop(d.kind)
  }
}

/** Ends the chat for a rule. Works even when the line is down. */
function stop(kind: 'minor' | 'cuss') {
  $<HTMLTextAreaElement>('text').value = ''
  client.flag(kind)
  if (kind === 'minor') block('age', Date.now() + 30 * DAY)
  else block('cuss', Date.now() + 10 * 60_000)
}

function endChat(why: EndReason, until?: number) {
  if (why === 'age' || why === 'cuss') return block(why, until ?? Date.now() + 10 * 60_000)
  if (screen !== 'chat') return
  live = false
  setTyping(false)
  hint('')
  thread.stop()
  board.stop()
  for (const card of Object.values(offers)) card?.remove()
  closePhoto()
  $<HTMLDialogElement>('photos-ask').close()
  replyTo(null)
  showPanel(false)
  $('composer').hidden = true
  $('block').hidden = true
  $('next').hidden = true
  document.querySelectorAll('.ask .foot button').forEach((b) => b.remove())
  $('over-why').textContent = { you: 'You ended the chat.', left: 'They left.', dropped: 'The line was down too long.', safety: 'This chat was stopped by a safety check.' }[why]
  const minutes = Math.round((Date.now() - began) / 60_000)
  $('over-sum').textContent = `${them.name} and you: ${thread.count} ${thread.count === 1 ? 'message' : 'messages'} in ${minutes < 1 ? 'under a minute' : minutes === 1 ? 'a minute' : `${minutes} minutes`}.`
  $('over').hidden = false
  cut ??= draw($<HTMLCanvasElement>('snapped'), snapped())
  thread.end()
  $('again').focus()
  if (document.hidden) document.title = 'Chat ended | Doodle Stranger'
}

// ---- chill mode and photos, which both people must want ----

type Deal = 'chill' | 'photos'
let deals: Record<Deal, Agreement> = { chill: new Agreement(() => {}), photos: new Agreement(() => {}) }
const offers: Partial<Record<Deal, HTMLElement>> = {}
const SAYS = {
  chill: {
    label: ['Chill mode', 'Stop asking for chill mode', 'Turn chill mode off'],
    name: 'chill mode',
    on: 'Chill mode is on: bad words show without stars. Either of you can turn it off.',
    off: 'Chill mode is off. Bad words turn into stars again.',
    offer: 'bad words without stars. OK with you?',
  },
  photos: {
    label: ['Photos', 'Stop asking for photos', 'Send a photo'],
    name: 'photos',
    on: 'Photos are on. Theirs stay blurred until you tap them. Either of you can turn photos off.',
    off: 'Photos are off.',
    offer: 'you can both send them, and save what you get. Nude pictures are not allowed. OK with you?',
  },
} as const

function agreed(what: Deal, change: Change) {
  const deal = deals[what]
  const says = SAYS[what]
  if (what === 'chill') guard.chill = deal.on
  else {
    client.allowPhotos(deal.on)
    if (!deal.on) closePhoto()
  }
  const b = $(what)
  b.setAttribute('aria-pressed', String(deal.on))
  b.dataset.asked = String(deal.mine && !deal.on)
  b.setAttribute('aria-label', says.label[deal.on ? 2 : deal.mine ? 1 : 0])
  if (change !== 'offered') offers[what]?.remove()
  if (change === 'asked') tell(`Asked ${them.name} for ${says.name}.`)
  if (change === 'refused') tell(`${them.name} does not want ${says.name}.`)
  if (change === 'on' || change === 'off') tell(says[change])
  if (change === 'offered') {
    const offer = document.createElement('section')
    offers[what] = offer
    offer.className = 'offer'
    const answer = (yes: boolean, className: string, textContent: string) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className, textContent })
      b.onclick = () => {
        if (!live) return
        offer.remove()
        agreed(what, deal.want(yes))
        if (matchMedia('(pointer: fine)').matches) box.focus()
      }
      return b
    }
    offer.append(
      Object.assign(document.createElement('p'), { textContent: `${them.name} wants ${says.name}: ${says.offer}` }),
      answer(false, 'plain', 'No'),
      answer(true, 'primary', 'Yes, fine'),
    )
    thread.add(offer)
  }
  showStatus()
}

// ---- sending a photo ----

let picked: Photo | null = null
let choosing = 0 // tells the newest choice from one that is still being made smaller

function choosePhoto() {
  offerPhoto(null, 'It is made smaller first, and the place and time inside it are removed.')
  $<HTMLDialogElement>('photo').showModal()
  $('photo-file').click()
}

function closePhoto() {
  choosing++
  $<HTMLDialogElement>('photo').close()
  offerPhoto(null, '')
}

function offerPhoto(photo: Photo | null, note: string) {
  picked = photo
  const frame = $('photo-preview')
  frame.replaceChildren()
  if (photo) frame.append(Object.assign(new Image(), { alt: 'The photo you chose', src: jpegUrl(photo.data) }))
  frame.hidden = !photo
  $('photo-note').textContent = note
  $('photo-note').hidden = !note
  $('photo-send').hidden = !photo
  $('photo-pick').textContent = photo ? 'Choose another' : 'Choose a photo'
}

async function chosePhoto() {
  const input = $<HTMLInputElement>('photo-file')
  const file = input.files?.[0]
  input.value = '' // so that the same one can be chosen again
  if (!file) return
  const mine = ++choosing
  offerPhoto(null, 'Making it smaller')
  const photo = await shrink(file).catch(() => null)
  if (mine !== choosing) return
  offerPhoto(photo, photo ? '' : 'This photo cannot be opened here. Try another one, or a screenshot of it.')
  if (photo) $('photo-send').focus()
}

async function sendPhoto() {
  const photo = picked
  const deal = deals.photos
  closePhoto()
  if (!photo || !live || !deal.on) return
  const re = replying?.n ? replying : undefined
  const picture = new Picture(photo.w, photo.h, view)
  let line: Line | null = null
  hint('')
  try {
    await client.photo(photo, re && { n: re.n, mine: re.mine }, (n) => {
      line = thread.message('Photo', true, n, re, picture)
      line.el.classList.add('unsent')
      picture.show(photo.data, false)
      if (replying === re) replyTo(null)
    })
    line!.el.classList.remove('unsent')
  } catch (e) {
    if (line) picture.lost()
    if (!live || deal !== deals.photos) return
    const why = (e as Error).message
    if (why === 'busy') hint('Too much data was used today, so photos are paused for now. Words still work.')
    else if (why === 'wait') hint('That was a lot of photos. Wait a few seconds before the next one.')
    else if (why === 'not now') hint('One photo at a time. The last one is still on its way.')
  }
}

function view(src: string) {
  const viewer = $<HTMLDialogElement>('viewer')
  viewer.querySelector('img')?.remove()
  viewer.prepend(Object.assign(new Image(), { alt: '', src }))
  viewer.showModal()
}

// ---- the opening question ----

let question: { round: number; theirs(round: number, pick: number): void } | null = null

function ask(round: number) {
  if (!match) return
  const { ask: words, options } = questionFor(match.topic, match.q, round)
  const card = document.createElement('section')
  card.className = 'ask'
  const list = document.createElement('div')
  list.className = 'options'
  const foot = document.createElement('div')
  foot.className = 'foot'
  const note = Object.assign(document.createElement('span'), { className: 'quiet', textContent: 'You see their answer once you have both picked.' })
  const swap = Object.assign(document.createElement('button'), { type: 'button', className: 'plain', textContent: 'Another question' })
  let mine = -1
  let yours = -1

  const buttons = options.map((text, i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text })
    b.onclick = () => {
      if (mine >= 0 || !live) return
      mine = i
      client.say({ pick: i, round }).catch(() => {})
      update()
    }
    return b
  })
  const update = () => {
    const both = mine >= 0 && yours >= 0
    buttons.forEach((b, i) => {
      const by = [mine === i && 'you', both && yours === i && 'them'].filter(Boolean)
      b.disabled = mine >= 0
      b.dataset.by = by.join(' ')
      b.querySelector('small')?.remove()
      if (by.length && !b.querySelector('.loop')) b.append(loop())
      if (by.length) b.append(Object.assign(document.createElement('small'), { textContent: by.length === 2 ? 'both of you' : by[0]! }))
    })
    note.textContent = both ? (mine === yours ? 'Same answer. Ask them why.' : 'You disagree. Good, start there.') : mine >= 0 ? 'Waiting for their pick.' : yours >= 0 ? 'They have picked. Your turn.' : note.textContent
  }
  swap.onclick = () => {
    if (!live) return
    client.say({ swap: round + 1 }).catch(() => {})
    ask(round + 1)
  }
  list.append(...buttons)
  foot.append(note, swap)
  card.append(Object.assign(document.createElement('h3'), { textContent: words }), list, foot)

  // An unanswered card is replaced. An answered one stays, as part of the conversation.
  const old = $('log').querySelector<HTMLElement>('.ask:last-of-type:not([data-done])')
  $('log').querySelectorAll('.ask .foot button').forEach((b) => b.remove())
  if (old && !old.querySelector('[data-by~=them]')) old.remove()
  thread.add(card)
  question = {
    round,
    theirs(r, pick) {
      if (r !== round || yours >= 0 || !options[pick]) return
      yours = pick
      update()
    },
  }
}

// ---- being kept out ----

let countdown: ReturnType<typeof setInterval> | undefined

function block(why: 'age' | 'cuss' | 'reports', until: number) {
  live = false
  save('blocked', { why, until })
  show('blocked')
  clearInterval(countdown)
  $('blocked-title').textContent = why === 'age' ? 'Doodle Stranger is for 18 and over' : why === 'cuss' ? 'Take a short break' : 'You are paused for now'
  const day = new Date(until).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  const tick = () => {
    const left = until - Date.now()
    $('blocked-back').hidden = left > 0
    if (left <= 0) {
      clearInterval(countdown)
      $('blocked-text').textContent = 'Your break is over.'
      return
    }
    const minutes = Math.ceil(left / 60_000)
    const wait = minutes > 90 ? `in ${Math.ceil(minutes / 60)} hours` : minutes === 1 ? 'in a minute' : `in ${minutes} minutes`
    $('blocked-text').textContent =
      why === 'age' ? `You can come back on ${day}.` : why === 'cuss' ? `That chat had too many bad words. You can chat again ${wait}.` : `Several people reported your messages today. You can chat again ${wait}.`
  }
  tick()
  countdown = setInterval(tick, 5000)
}

function tooYoung() {
  show('blocked')
  $('blocked-title').textContent = 'Doodle Stranger is for 18 and over'
  $('blocked-text').textContent = 'Come back after your 18th birthday.'
  $('blocked-back').hidden = true
}

// ---- dialogs ----

function open(id: string): Promise<boolean> {
  const box = $<HTMLDialogElement>(id)
  box.returnValue = ''
  box.showModal()
  return new Promise((done) => box.addEventListener('close', () => done(box.returnValue === 'ok'), { once: true }))
}

async function askBirth(text: string): Promise<{ year: number; month: number } | null> {
  const [month, year] = [$<HTMLSelectElement>('birth-month'), $<HTMLSelectElement>('birth-year')]
  $('birth-text').textContent = text
  month.value = ''
  year.value = ''
  return (await open('birth')) ? { year: Number(year.value), month: Number(month.value) } : null
}

function options(select: string, list: [value: string, label: string][]) {
  $(select).append(new Option('Choose', ''), ...list.map(([v, l]) => new Option(l, v)))
}

// ---- wiring ----

chips('topics', 'topic', topics, TOPIC)
chips('langs', 'lang', langs, LANG)
options('birth-month', Array.from({ length: 12 }, (_, i) => [String(i + 1), new Date(2000, i, 1).toLocaleDateString(undefined, { month: 'long' })]))
options('birth-year', Array.from({ length: 90 }, (_, i) => [String(new Date().getFullYear() - i), String(new Date().getFullYear() - i)]))
for (const [i, r] of reasons.entries()) {
  const label = document.createElement('label')
  label.append(Object.assign(document.createElement('input'), { type: 'radio', name: 'reason', value: r, required: true, checked: i === reasons.length - 1 }), REASON[r] ?? r)
  $('reasons').append(label)
}
document.querySelectorAll<HTMLElement>('[data-icon]').forEach((b) => isIcon(b.dataset.icon!) && b.prepend(icon(b.dataset.icon)))
document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog')!.close()))

$('find').onsubmit = (e) => {
  e.preventDefault()
  void search()
}
$('anyone').onclick = () => {
  client.anyone()
  $('anyone').hidden = true
  $('waiting-for').textContent = `Any topic, in ${LANG[choice.lang]}. Keep this page open.`
}
$('cancel').onclick = () => {
  clearTimeout(widen)
  client.cancel()
  home()
}
$('again').onclick = () => void search()
$('change').onclick = home
$('blocked-back').onclick = home

// theme.ts has already applied the saved choice; this only changes it.
function paintTheme() {
  const light = document.documentElement.dataset.theme === 'light'
  $('theme').replaceChildren(icon(light ? 'moon' : 'sun'), Object.assign(document.createElement('span'), { textContent: light ? 'Dark' : 'Light' }))
  document.querySelector<HTMLMetaElement>('[name=theme-color]')!.content = light ? '#f7f9fd' : '#131a2e'
  doodle?.recolour()
  board.recolour()
}
$('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
  document.documentElement.dataset.theme = next
  save('theme', next)
  paintTheme()
}
paintTheme()

// Next and Block cannot be undone, so each needs a second tap.
function twice(id: string, run: () => void) {
  const b = $(id)
  const words = b.querySelector('span')!
  const label = words.textContent
  let armed: ReturnType<typeof setTimeout> | undefined
  const reset = () => {
    clearTimeout(armed)
    armed = undefined
    words.textContent = label
  }
  b.onclick = () => {
    if (armed) {
      reset()
      return run()
    }
    words.textContent = 'Sure?'
    armed = setTimeout(reset, 3000)
  }
}
twice('next', () => {
  client.leave()
  void search()
})
twice('block', () => client.block())
$('report').onclick = async () => {
  if (await open('reporting')) client.report(document.querySelector<HTMLInputElement>('[name=reason]:checked')?.value ?? 'other')
}

$('composer').onsubmit = (e) => {
  e.preventDefault()
  void submit()
}
const box = $<HTMLTextAreaElement>('text')
const GROWS = CSS.supports('field-sizing', 'content')
const panel = emojiPanel($('panel'), (emoji) => {
  if (box.value.length + emoji.length > box.maxLength) return
  box.setRangeText(emoji, box.selectionStart, box.selectionEnd, 'end')
  typed()
})

function showPanel(on: boolean) {
  if (on) panel.open()
  else panel.close()
  $('emoji').setAttribute('aria-expanded', String(on))
}
$('emoji').onclick = (e) => {
  const on = !!$('panel').hidden
  showPanel(on)
  if (on && e.detail === 0) panel.focus() // opened from the keyboard
  if (on && matchMedia('(pointer: coarse)').matches) box.blur() // the panel takes the keyboard's place
}
// Tapping these must not take the focus from the box, or a phone would fold its keyboard after every message.
for (const id of ['send', 'chill', 'photos', 'doodle', 'reply-off']) $(id).onmousedown = (e) => e.preventDefault()
for (const what of ['chill', 'photos'] as const) {
  $(what).onclick = async () => {
    if (!live) return
    const deal = deals[what]
    if (what === 'photos' && deal.on) return choosePhoto()
    if (deal.mine) return agreed(what, deal.want(false))
    // They have asked already, so this is a yes and needs no more questions.
    if ((deal.theirs || (await open(`${what}-ask`))) && live && deal === deals[what]) agreed(what, deal.want(true))
  }
}
$('doodle').onclick = () => board.open(!board.isOpen)
$('photo-pick').onclick = () => $<HTMLInputElement>('photo-file').click()
$('photo-file').onchange = () => void chosePhoto()
$('photos-off').onclick = () => {
  closePhoto()
  if (live) agreed('photos', deals.photos.want(false))
}
$('photo').querySelector('form')!.onsubmit = (e) => {
  e.preventDefault()
  void sendPhoto()
}
$('viewer').onclick = () => $<HTMLDialogElement>('viewer').close()
$('viewer').onclose = () => $('viewer').querySelector('img')?.remove()
$('send').onanimationend = () => $('send').classList.remove('flown')
$('reply-off').onclick = () => replyTo(null)
$('composer').onkeydown = (e) => {
  if (e.key !== 'Escape') return
  if (!$('panel').hidden) {
    showPanel(false)
    box.focus()
  } else replyTo(null)
}
box.onfocus = () => matchMedia('(pointer: coarse)').matches && showPanel(false)
box.onkeydown = (e) => {
  // isComposing: Enter also confirms a word in Hindi and other keyboards.
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  e.preventDefault()
  void submit()
}
box.oninput = typed
function typed() {
  sized()
  if (!box.value.trim() || Date.now() - lastTyping < 2500) return
  lastTyping = Date.now()
  client.typing()
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return
  document.title = title
  client.wake()
})
const title = document.title
addEventListener('online', () => client.wake())
addEventListener('offline', () => client.drop())
// The keys live only in this page, so once it is gone nobody can continue the chat.
addEventListener('pagehide', (e) => {
  if (!e.persisted) client.leave()
})

// The oldest trick there is: "paste this in the console to see who you are talking to".
console.log('%cStop!', 'font: bold 40px sans-serif; color: #e5484d')
console.log('%cThis is for developers. If someone told you to paste something here, it is a trick: they could read your chat and write as you.', 'font: 16px sans-serif')

home()
