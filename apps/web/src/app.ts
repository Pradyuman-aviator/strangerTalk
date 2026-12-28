// The screens. Everything about the connection is in client.ts and everything
// about what may be sent is in guard.ts; this file only shows and asks.
import { away, draw, phone, plane, snapped, type Doodle } from '@strangertalk/doodles'
import { langs, reasons, topics, type EndReason } from '@strangertalk/protocol'
import { Client, type Match } from './client.ts'
import { Guard, isAdult } from './guard.ts'
import { questionFor } from './questions.ts'
import { deviceId, load, save } from './store.ts'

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

let guard = new Guard()
let match: Match | null = null
let live = false
let choice = { topic: 'anything', lang: 'en' }
const unsent = new Map<number, HTMLElement>()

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
  payload(p) {
    if ('text' in p) {
      const seen = guard.incoming(p.text)
      if (seen.minor) return client.flag('peer-minor')
      setTyping(false)
      addMessage(seen.text, 'yours')
      if (document.hidden) document.title = 'New message | strangerTalk'
    } else if ('pick' in p) question?.theirs(p.round, p.pick)
    else if (p.swap > (question?.round ?? 0)) ask(p.swap)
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

// ---- moving between screens ----

function show(next: (typeof screens)[number]) {
  if (screen === next) return
  screen = next
  for (const s of screens) $(s).hidden = s !== next
  doodle?.stop()
  doodle = null
  cut?.stop()
  cut = null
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
    label.append(input, Object.assign(document.createElement('span'), { textContent: labels[v] ?? v }))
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
let typingOff: ReturnType<typeof setTimeout> | undefined

function startChat(m: Match) {
  clearTimeout(widen)
  guard = new Guard()
  question = null
  unsent.clear()
  live = true
  peerAway = false
  lineUp = true
  typing = false
  $('log').replaceChildren()
  $('composer').hidden = false
  $('over').hidden = true
  $('block').hidden = false
  $('next').hidden = false
  hint('')
  const text = $<HTMLTextAreaElement>('text')
  text.value = ''
  show('chat')
  showStatus()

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
  if (document.hidden) document.title = 'Someone is here | strangerTalk'
  if (matchMedia('(pointer: fine)').matches) text.focus()
}

function showStatus() {
  $('status').textContent = !live ? '' : !lineUp ? 'You are offline, reconnecting' : peerAway ? 'lost connection, waiting for them' : typing ? 'typing' : ''
}

function setTyping(on: boolean) {
  clearTimeout(typingOff)
  typing = on
  if (on) typingOff = setTimeout(() => setTyping(false), 4000)
  showStatus()
}

/** Adds to the log and keeps the newest line in view, unless they scrolled up to read. */
function add(el: HTMLElement) {
  const log = $('log')
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 120
  log.append(el)
  if (atEnd || el.classList.contains('mine')) log.scrollTop = log.scrollHeight
}

function addMessage(text: string, whose: 'mine' | 'yours'): HTMLElement {
  const el = document.createElement('div')
  el.className = `msg ${whose}`
  el.textContent = text // never as HTML: a stranger wrote it
  add(el)
  return el
}

function tell(text: string) {
  add(Object.assign(document.createElement('p'), { className: 'told', textContent: text }))
}

function hint(text: string) {
  const log = $('log')
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 120
  $('hint').textContent = text
  $('hint').hidden = !text
  if (atEnd) log.scrollTop = log.scrollHeight // the hint takes a line from the log
}

function deliver(text: string) {
  const el = addMessage(text, 'mine')
  el.classList.add('unsent')
  client.say({ text }).then(
    (n) => unsent.set(n, el),
    () => {},
  )
}

let lastTyping = 0

async function submit(personalOk = false) {
  const box = $<HTMLTextAreaElement>('text')
  if (!live) return
  const d = guard.outgoing(box.value, { personalOk })
  hint('')
  switch (d.do) {
    case 'send':
      box.value = ''
      lastTyping = 0
      deliver(d.text)
      if (d.warnWords !== undefined) hint(d.warnWords === 1 ? 'One more bad word ends this chat.' : `Bad words turn into stars. ${d.warnWords} more and the chat ends.`)
      return
    case 'refuse':
      if (d.why === 'link') hint('Links are not allowed here. Say it in words instead.')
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
  $('composer').hidden = true
  $('block').hidden = true
  $('next').hidden = true
  document.querySelectorAll('.ask .foot button').forEach((b) => b.remove())
  $('over-why').textContent = { you: 'You ended the chat.', left: 'They left.', dropped: 'The line was down too long.', safety: 'This chat was stopped by a safety check.' }[why]
  $('over').hidden = false
  cut ??= draw($<HTMLCanvasElement>('snapped'), snapped())
  $('log').scrollTop = $('log').scrollHeight
  $('again').focus()
  if (document.hidden) document.title = 'Chat ended | strangerTalk'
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
  add(card)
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
  $('blocked-title').textContent = why === 'age' ? 'strangerTalk is for 18 and over' : why === 'cuss' ? 'Take a short break' : 'You are paused for now'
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
  $('blocked-title').textContent = 'strangerTalk is for 18 and over'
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
  $('theme').textContent = light ? 'Dark mode' : 'Light mode'
  document.querySelector<HTMLMetaElement>('[name=theme-color]')!.content = light ? '#f7f9fd' : '#131a2e'
  doodle?.recolour()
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
  const label = b.textContent
  let armed: ReturnType<typeof setTimeout> | undefined
  const reset = () => {
    clearTimeout(armed)
    armed = undefined
    b.textContent = label
  }
  b.onclick = () => {
    if (armed) {
      reset()
      return run()
    }
    b.textContent = 'Sure?'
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
box.onkeydown = (e) => {
  // isComposing: Enter also confirms a word in Hindi and other keyboards.
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return
  e.preventDefault()
  void submit()
}
box.oninput = () => {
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

home()
