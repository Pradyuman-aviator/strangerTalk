import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agreement } from '../src/agree.ts'

/** Two people and the messages still on their way between them. */
function two() {
  const [toA, toB]: [boolean[], boolean[]] = [[], []]
  const a = new Agreement((w) => toB.push(w))
  const b = new Agreement((w) => toA.push(w))
  const stepA = () => (toA.length ? a.hear(toA.shift()!) : undefined)
  const stepB = () => (toB.length ? b.hear(toB.shift()!) : undefined)
  return { a, b, stepA, stepB, settle: () => { while (toA.length || toB.length) stepA(), stepB() } }
}

test('it takes a yes from both, and either one can end it', () => {
  const { a, b, stepA, stepB } = two()
  assert.equal(a.want(true), 'asked')
  assert.equal(stepB(), 'offered')
  assert.deepEqual([a.on, b.on], [false, false])
  assert.equal(b.want(true), 'on')
  assert.equal(stepA(), 'on')
  assert.equal(b.want(false), 'off')
  assert.equal(stepA(), 'off')
  assert.equal(stepB(), null)
  assert.deepEqual([a.on, b.on], [false, false])
  assert.equal(b.want(true), 'asked', 'the old yes does not count any more')
  assert.equal(stepA(), 'offered')
})

test('after a no, asking again and again makes no noise', () => {
  const { a, b, stepA, stepB } = two()
  a.want(true)
  stepB()
  b.want(false)
  assert.equal(stepA(), 'refused')
  for (let i = 0; i < 5; i++) {
    a.want(false)
    a.want(true)
    assert.deepEqual([stepB(), stepB()], [null, null])
  }
  assert.equal(b.on, false)
  assert.equal(b.want(true), 'on', 'but they may change their own mind')
})

test('whatever the two of them press, and however late it arrives, they end up agreeing', () => {
  let r = 1
  const next = (n: number) => (r = (r * 48271) % 2147483647) % n
  let on = 0
  for (let round = 0; round < 5000; round++) {
    const t = two()
    for (let i = 0; i < 14; i++) [() => t.a.want(true), () => t.b.want(true), () => t.a.want(false), () => t.b.want(false), t.stepA, t.stepB][next(6)]!()
    t.settle()
    assert.equal(t.a.on, t.b.on, `round ${round}`)
    assert.equal(t.a.on, t.a.mine && t.b.mine, 'on only while both want it')
    on += Number(t.a.on)
  }
  assert.ok(on > 200, `on in ${on} rounds`)
})
