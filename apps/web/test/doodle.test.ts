import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Doodle, H, pack, parseOps, shape, SHAPES, shown, unpack, W, type Op } from '../src/doodle.ts'

const PEN = { brush: 0, colour: 1, size: 1 }
const wire = (ops: Op[]) => parseOps(JSON.parse(JSON.stringify(ops)))!
/** What is on the page once everything has finished moving. */
const picture = (d: Doodle) => {
  d.page.prune(1e9)
  return JSON.stringify([d.page.number, d.page.strokes.map(({ order, side, brush, colour, size, pts, over }) => ({ order, side, brush, colour, size, pts, over }))])
}

test('points arrive as they were drawn, and never outside the page', () => {
  const pts = [0, 0, 12.25, 899.75, W, H, 500.5, 3]
  assert.deepEqual(unpack(pack(pts)), pts)
  assert.deepEqual(unpack(pack([-50, 5000, 5000, -50])), [0, H, W, 0])
  assert.deepEqual(unpack('////'), [W, H])
})

test('whatever the two of them draw, take back and turn, they end up with the same picture', () => {
  let r = 11
  const next = (n: number) => (r = (r * 48271) % 2147483647) % n
  let turned = 0
  for (let round = 0; round < 1500; round++) {
    const people = ([0, 1] as const).map((side) => ({ d: new Doodle(side), inbox: [] as Op[][], line: null as ReturnType<Doodle['begin']> }))
    const read = (i: number) => {
      const got = people[i]!.inbox.shift()
      if (got) people[i]!.d.hear(got, 1)
    }
    const send = (i: number) => {
      const ops = people[i]!.d.take()
      if (ops.length) people[1 - i]!.inbox.push(wire(ops))
    }
    for (let step = 0; step < 60; step++) {
      const i = next(2)
      const p = people[i]!
      const what = next(24)
      if (what < 5) {
        if (p.line) p.d.end(p.line)
        p.line = p.d.begin({ brush: next(5), colour: next(8), size: next(3) })
      } else if (what < 13 && p.line) p.d.extend(p.line, next(W), next(H))
      else if (what === 13) p.d.undo(1)
      else if (what === 14) p.d.turn() && (p.line = null)
      else if (what === 15) p.d.stamp(PEN, shape(SHAPES[next(4)]!, 300, 300, 90), 1)
      else if (what < 20) send(i)
      else read(i)
    }
    for (const p of people) if (p.line) p.d.end(p.line)
    while (people.some((p) => p.inbox.length || p.d.waiting)) for (const i of [0, 1]) send(i), read(i)
    assert.equal(picture(people[0]!.d), picture(people[1]!.d), `round ${round}`)
    turned += people[0]!.d.page.number
  }
  assert.ok(turned > 300, `turned ${turned} pages`)
})

test('a stroke that arrives in parts moves on without a jump', () => {
  const [a, b] = [new Doodle(0), new Doodle(1)]
  const s = a.begin(PEN)!
  for (let i = 0; i < 20; i++) a.extend(s, i * 10, 50)
  b.hear(wire(a.take()), 1000)
  const theirs = b.page.strokes[0]!
  assert.equal(shown(theirs, 1000), 0)
  assert.equal(Math.round(shown(theirs, 1120)), 10)
  for (let i = 20; i < 30; i++) a.extend(s, i * 10, 50)
  a.end(s)
  const before = shown(theirs, 1200)
  b.hear(wire(a.take()), 1200)
  assert.equal(shown(theirs, 1200), before)
  assert.equal(shown(theirs, 2000), 30)
})

test('nonsense is refused, and nobody can fill the other one up', () => {
  const good = { page: 0, stroke: 1, ...PEN, pts: 'AAAA' }
  assert.ok(parseOps([good]))
  for (const bad of [null, 'x', [], {}, [null], [{}], [{ ...good, brush: 9 }], [{ ...good, brush: '__proto__' }], [{ ...good, pts: 'AAA' }], [{ ...good, pts: '<b>!' }], [{ ...good, stroke: -1 }], [{ ...good, stroke: 1.5 }], [{ ...good, pts: 'A'.repeat(4000) }], [{ page: 0, undo: 'all' }], Array(100).fill(good)]) assert.equal(parseOps(bad), null, JSON.stringify(bad)?.slice(0, 60))

  const d = new Doodle(0)
  for (let i = 1; i < 4000; i++) d.hear([{ ...good, stroke: i, pts: 'AAAA'.repeat(500) }], 0)
  assert.ok(d.page.strokes.reduce((n, s) => n + s.pts.length / 2, 0) <= 40_000)
  assert.equal(d.begin(PEN), null, 'a full page says so')
  for (let i = 1; i < 500; i++) d.hear([{ turn: i }], 0)
  assert.equal(d.pages.size, 40)
  d.hear([{ turn: 3 }, { page: 77, undo: 1 }, { ...good, stroke: 900_000 }], 0)
  assert.equal(d.page.number, 39)
  assert.equal(d.page.strokes.length, 0)
})

test('nobody can take back a line of the other person', () => {
  const [a, b] = [new Doodle(0), new Doodle(1)]
  a.stamp(PEN, [1, 1, 50, 50], 1)
  b.hear(wire(a.take()), 1)
  assert.equal(b.undo(1), null)
  a.hear([{ page: 0, undo: 1 }], 1)
  assert.equal(a.page.strokes[0]!.gone, 0)
})
