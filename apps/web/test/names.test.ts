import assert from 'node:assert/strict'
import { test } from 'node:test'
import { someone } from '../src/names.ts'

test('both browsers agree on the names, and the two people never look alike', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 2000; i++) {
    const code = String.fromCodePoint(0x1f400 + (i % 60), 32, 0x1f400 + ((i * 7) % 53))
    const [a, b] = [someone(code, 0), someone(code, 1)]
    assert.deepEqual(a, someone(code, 0))
    assert.notEqual(a.animal, b.animal)
    assert.notEqual(a.name.split(' ')[0], b.name.split(' ')[0])
    seen.add(a.name)
  }
  assert.ok(seen.size > 50, `only ${seen.size} names`)
})
