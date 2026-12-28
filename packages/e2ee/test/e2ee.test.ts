import assert from 'node:assert/strict'
import { test } from 'node:test'
import { newKeys, openSession } from '../src/index.ts'

async function pair(room = 'room') {
  const [a, b] = [await newKeys(), await newKeys()]
  return {
    a: await openSession({ ...a, peerPub: b.pub, room, side: 0 }),
    b: await openSession({ ...b, peerPub: a.pub, room, side: 1 }),
  }
}

test('both people can read each other, in any script', async () => {
  const { a, b } = await pair()
  for (const line of ['hi', 'kya haal hai 😄', 'नमस्ते', 'x'.repeat(2000)]) {
    assert.equal((await b.open(await a.seal(line))).text, line)
    assert.equal((await a.open(await b.seal(line))).text, line)
  }
  assert.equal(a.code, b.code)
})

test('nothing about a message can be changed on the way', async () => {
  const { a, b } = await pair()
  const real = await a.seal('hello')
  const flipped = (real.ct[0] === 'A' ? 'B' : 'A') + real.ct.slice(1)
  await assert.rejects(b.open({ ...real, ct: flipped }))
  await assert.rejects(b.open({ ...real, n: 2 }))
  await assert.rejects(b.open({ ...real, commit: real.commit.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) }))
  await assert.rejects(a.open(real), 'a message cannot be bounced back to its sender')
})

test('someone else in the middle sees a different safety code and reads nothing', async () => {
  const [a, b, eve] = [await newKeys(), await newKeys(), await newKeys()]
  const alice = await openSession({ ...a, peerPub: eve.pub, room: 'r', side: 0 })
  const bob = await openSession({ ...b, peerPub: eve.pub, room: 'r', side: 1 })
  await assert.rejects(bob.open(await alice.seal('hi')))
  assert.notEqual(alice.code, bob.code)
})

test('the same words never look the same twice, and short lengths are hidden', async () => {
  const { a } = await pair()
  const [one, two, three] = [await a.seal('ok'), await a.seal('ok'), await a.seal('see you later')]
  assert.notEqual(one.ct, two.ct)
  assert.equal(one.ct.length, three.ct.length)
  assert.deepEqual([one.n, two.n, three.n], [1, 2, 3])
})

test('the key from an opened message proves what it said', async () => {
  const { a, b } = await pair()
  const sealed = await a.seal('proof')
  const { key } = await b.open(sealed)
  const { createHmac } = await import('node:crypto') // the same check the Go server makes
  assert.equal(createHmac('sha256', Buffer.from(key, 'base64')).update('proof').digest('base64'), sealed.commit)
})
