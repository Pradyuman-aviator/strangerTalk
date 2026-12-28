// The browser's real client against the real, compiled Go server.
import { Client, type Events, type Match, type Payload } from '@strangertalk/web/client'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { connect, createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

const exe = join(import.meta.dirname, '../../server/bin', process.platform === 'win32' ? 'server.exe' : 'server')
const data = mkdtempSync(join(tmpdir(), 'strangertalk-'))
let server: ChildProcess
let address = ''

before(async () => {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  address = `127.0.0.1:${(probe.address() as { port: number }).port}`
  probe.close()
  await once(probe, 'close')
  server = spawn(exe, ['-addr', address, '-data', data], { stdio: 'inherit' })
  for (let i = 0; ; i++) {
    const up = await fetch(`http://${address}/healthz`).then((r) => r.ok, () => false)
    if (up) return
    assert.ok(i < 100, 'the server did not start')
    await new Promise((r) => setTimeout(r, 50))
  }
})
after(async () => {
  server.kill()
  await once(server, 'exit')
  rmSync(data, { recursive: true, force: true })
})

type Seen = { [K in keyof Events]: [K, ...Parameters<Events[K]>] }[keyof Events]
const everyone: Person[] = []
after(() => everyone.forEach((p) => p.client.close()))

class Person {
  seen: Seen[] = []
  client: Client
  constructor(name: string, at = address) {
    const on = new Proxy({}, { get: (_, kind) => (...args: unknown[]) => this.seen.push([kind, ...args] as Seen) }) as Events
    this.client = new Client(`ws://${at}/ws`, name.padEnd(16, '-'), on)
    everyone.push(this)
  }
  async until<K extends Seen[0]>(kind: K, ok: (...args: Extract<Seen, [K, ...any[]]> extends [K, ...infer A] ? A : never) => boolean = () => true, ms = 8000) {
    for (let i = 0; i < ms / 20; i++) {
      const hit = this.seen.find(([k, ...args]) => k === kind && (ok as (...a: unknown[]) => boolean)(...args))
      if (hit) return hit.slice(1)
      await new Promise((r) => setTimeout(r, 20))
    }
    assert.fail(`never saw ${kind}; saw ${JSON.stringify(this.seen)}`)
  }
  get texts() {
    return this.seen.flatMap((e) => (e[0] === 'payload' && 'text' in (e[1] as Payload) ? [(e[1] as { text: string }).text] : []))
  }
}

const doors: Server[] = []
after(() => doors.forEach((d) => d.close()))

/** A bad network in front of the server. */
async function door() {
  const target = Number(address.split(':')[1])
  let era = 0
  const held: (() => void)[] = []
  let slow = false
  const server = createServer((from) => {
    const mine = era // silence() kills the lines open now, not the ones that come after
    const to = connect(target, '127.0.0.1')
    from.on('data', (x) => mine === era && to.write(x))
    to.on('data', (x) => {
      const pass = () => mine === era && !from.destroyed && from.write(x)
      if (slow) held.push(pass)
      else pass()
    })
    for (const s of [from, to]) s.on('error', () => {}).on('close', () => (from.destroy(), to.destroy()))
  }).listen(0, '127.0.0.1')
  doors.push(server)
  await once(server, 'listening')
  return {
    address: `127.0.0.1:${(server.address() as { port: number }).port}`,
    /** Open lines stay open but pass nothing on, like a phone that lost its signal. */
    silence: () => void era++,
    /** While true, answers are held back; then they arrive all at once. */
    set slow(on: boolean) {
      slow = on
      if (!on) for (const pass of held.splice(0)) pass()
    },
  }
}

async function pair(a: string, b: string, topic = 'cp') {
  const [one, two] = [new Person(a), new Person(b)]
  await one.client.find(topic, 'en')
  await one.until('waiting')
  await two.client.find(topic, 'en')
  const [m] = (await one.until('matched')) as [Match]
  const [n] = (await two.until('matched')) as [Match]
  assert.equal(m.code, n.code, 'both see the same safety code')
  assert.equal(m.q, n.q, 'and the same question')
  return [one, two] as const
}

test('two strangers talk, and nothing readable passes through', async () => {
  const [a, b] = await pair('ann', 'bob')
  await a.client.say({ text: 'hello नमस्ते 😄' })
  await b.client.say({ text: 'hi!' })
  await b.client.say({ pick: 2, round: 0 })
  await b.until('payload', (p) => 'text' in p && p.text === 'hello नमस्ते 😄')
  await a.until('payload', (p) => 'pick' in p && p.pick === 2)
  assert.deepEqual(a.texts, ['hi!'])
  a.client.leave()
  await b.until('ended', (why) => why === 'left')
})

// Kept under what the server lets one person send: 20 at once, then 6 a second, fresh after each reconnect.
test('80 messages arrive once and in order while both lines keep dropping', async () => {
  const [a, b] = await pair('cat', 'dan', 'music')
  const words = Array.from({ length: 80 }, (_, i) => `message ${i}`)
  for (const [i, w] of words.entries()) {
    void a.client.say({ text: w })
    if (i % 5 === 0) void b.client.say({ text: `reply ${i / 5}` })
    if (i === 15 || i === 55) a.client.drop()
    if (i === 35 || i === 56) b.client.drop()
    await new Promise((r) => setTimeout(r, 25))
  }
  await b.until('payload', (p) => 'text' in p && p.text === 'message 79')
  await a.until('payload', (p) => 'text' in p && p.text === 'reply 15')
  assert.deepEqual(b.texts, words)
  assert.deepEqual(a.texts, Array.from({ length: 16 }, (_, i) => `reply ${i}`))
  await a.until('delivered', (n) => n === 80)
  for (const p of [a, b]) assert.ok(p.seen.filter(([k, up]) => k === 'line' && up === false).length >= 2, 'the line really dropped')
})

test('a report carries proof that the server can check', async () => {
  const [a, b] = await pair('eve', 'fay', 'life')
  await a.client.say({ text: 'something nasty' })
  await b.until('payload')
  b.client.report('abuse')
  assert.deepEqual(await b.until('reported'), [true, 1])
  await a.until('ended')
  assert.match(readFileSync(join(data, 'reports.jsonl'), 'utf8'), /something nasty/)
})

test('replies and reactions point at the right message', async () => {
  const [a, b] = await pair('pam', 'quin', 'movies')
  const first = await a.client.say({ text: 'seen anything good?' })
  const [, n] = (await b.until('payload', (p) => 'text' in p)) as [Payload, number]
  assert.equal(n, first, 'both sides count a message the same way')
  await b.client.say({ react: 1, to: { n, mine: false } })
  await b.client.say({ text: 'yes, two', re: { n, mine: false } })
  assert.deepEqual((await a.until('payload', (p) => 'react' in p))[0], { react: 1, to: { n: first, mine: false } })
  assert.deepEqual((await a.until('payload', (p) => 'text' in p))[0], { text: 'yes, two', re: { n: first, mine: false } })
  // A reference that makes no sense is dropped, and the words still arrive.
  await b.client.say({ text: 'odd', re: { n: 'x', mine: 1 } } as unknown as Payload)
  assert.deepEqual((await a.until('payload', (p) => 'text' in p && p.text === 'odd'))[0], { text: 'odd' })
  a.client.leave()
})

test('chill mode travels as a plain yes or no, and nothing else gets through', async () => {
  const [a, b] = await pair('tim', 'una', 'gaming')
  await a.client.say({ chill: 'yes please' } as unknown as Payload)
  await a.client.say({ chill: true })
  await a.client.say({ text: 'done' })
  await b.until('payload', (p) => 'text' in p)
  assert.deepEqual(b.seen.flatMap((e) => (e[0] === 'payload' ? [e[1]] : [])), [{ chill: true }, { text: 'done' }])
  a.client.leave()
})

test('reactions cannot push a nasty message out of a report', async () => {
  const [a, b] = await pair('ron', 'sue', 'opensource')
  const n = await a.client.say({ text: 'the nasty one' })
  for (let i = 0; i < 25; i++) {
    await a.client.say({ react: i % 6, to: { n, mine: true } })
    await new Promise((r) => setTimeout(r, i < 15 ? 5 : 180)) // under the server's speed limit
  }
  await b.until('payload', (_, last) => last === n + 25)
  b.client.report('abuse')
  assert.deepEqual(await b.until('reported'), [true, 1])
  assert.match(readFileSync(join(data, 'reports.jsonl'), 'utf8'), /the nasty one/)
})

test('someone who says they are under 18 is out, and cannot search again', async () => {
  const [a, b] = await pair('gus', 'hal', 'gaming')
  a.client.flag('minor')
  await a.until('ended', (why, until) => why === 'age' && until! > Date.now() + 29 * 86_400_000)
  await b.until('ended', (why) => why === 'safety')
  await a.client.find('gaming', 'en')
  await a.until('banned', (why) => why === 'age')
})

test('a match that answers an older search is thrown away', async () => {
  const line = await door()
  const [a, b, c] = [new Person('ivy', line.address), new Person('jon'), new Person('kim')]
  await a.client.find('movies', 'en')
  await a.until('waiting')
  line.slow = true // the news that b was found is still on its way
  await b.client.find('movies', 'en')
  await b.until('matched')
  a.client.cancel()
  await a.client.find('college', 'en')
  await b.until('ended', (why) => why === 'left')
  line.slow = false
  await c.client.find('college', 'en')
  const [n] = (await c.until('matched')) as [Match]
  await a.until('matched', (m) => m.code === n.code)
  assert.equal(a.seen.filter(([k]) => k === 'matched').length, 1, 'the old match never reached the screen')
  await c.client.say({ text: 'can you read this?' })
  await a.until('payload', (p) => 'text' in p && p.text === 'can you read this?')
})

test('leaving, flags and reports still count when the line is down', async () => {
  const [a, b] = await pair('lee', 'max', 'opensource')
  a.client.drop()
  a.client.leave()
  await b.until('ended', (why) => why === 'left')
  const [c, d] = await pair('ned', 'oli', 'opensource')
  await c.client.say({ text: 'something nasty' })
  await d.until('payload')
  d.client.drop()
  d.client.report('abuse')
  assert.deepEqual(await d.until('reported'), [true, 1])
  await c.until('ended')
})

test('a line that dies without a word is noticed', async () => {
  const line = await door()
  const p = new Person('pam', line.address)
  await p.client.find('music', 'hi')
  await p.until('waiting')
  line.silence()
  p.client.wake() // what the page does when the phone is unlocked
  await p.until('line', (up) => up === false, 12_000)
  p.seen.length = 0
  await p.until('waiting') // back in the queue by itself
})

test('the site is served with a policy that lets only our own code run', async () => {
  const page = await fetch(`http://${address}/`)
  assert.match(await page.text(), /Text a stranger/)
  const policy = page.headers.get('content-security-policy')!
  assert.match(policy, /default-src 'self'/)
  assert.doesNotMatch(policy, /unsafe/)
  const again = await fetch(`http://${address}/app.js`, { headers: { 'if-none-match': (await fetch(`http://${address}/app.js`)).headers.get('etag')! } })
  assert.equal(again.status, 304)
  assert.equal((await fetch(`http://${address}/../go.mod`)).status, 404)
})
