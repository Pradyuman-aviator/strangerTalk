// The browser's real client against the real, compiled Go server.
import { Client, type Events, type Match, type Payload } from '@strangertalk/web/client'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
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
  constructor(name: string) {
    const on = new Proxy({}, { get: (_, kind) => (...args: unknown[]) => this.seen.push([kind, ...args] as Seen) }) as Events
    this.client = new Client(`ws://${address}/ws`, name.padEnd(16, '-'), on)
    everyone.push(this)
  }
  async until<K extends Seen[0]>(kind: K, ok: (...args: Extract<Seen, [K, ...any[]]> extends [K, ...infer A] ? A : never) => boolean = () => true) {
    for (let i = 0; i < 400; i++) {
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

test('someone who says they are under 18 is out, and cannot search again', async () => {
  const [a, b] = await pair('gus', 'hal', 'gaming')
  a.client.flag('minor')
  await a.until('ended', (why, until) => why === 'age' && until! > Date.now() + 29 * 86_400_000)
  await b.until('ended', (why) => why === 'safety')
  await a.client.find('gaming', 'en')
  await a.until('banned', (why) => why === 'age')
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
