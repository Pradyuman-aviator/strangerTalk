import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Guard, isAdult } from '../src/guard.ts'

test('the fifth bad word ends the chat and is not sent', () => {
  const g = new Guard()
  assert.deepEqual(g.outgoing('fuck'), { do: 'send', text: '****', warnWords: 4 })
  assert.deepEqual(g.outgoing('fuck fuck bitch'), { do: 'send', text: '**** **** *****', warnWords: 1 })
  assert.deepEqual(g.outgoing('nice weather'), { do: 'send', text: 'nice weather' })
  assert.deepEqual(g.outgoing('shit'), { do: 'end', kind: 'cuss' })
})

test('a bare number is an age only as the answer to a question', () => {
  const g = new Guard()
  assert.equal(g.outgoing('15').do, 'send')
  g.incoming('how old are you?')
  assert.deepEqual(g.outgoing('15'), { do: 'end', kind: 'minor' })
})

test('the other side is checked too', () => {
  const g = new Guard()
  assert.equal(g.incoming('16').minor, false)
  g.outgoing('ur age?')
  assert.equal(g.incoming('16').minor, true)
  assert.equal(g.incoming('you bitch').text, 'you *****')
})

test('an unclear age asks once, then trusts the answer', () => {
  const g = new Guard()
  assert.equal(g.outgoing('class 12 me hu').do, 'ask-birth')
  g.confirmBirth()
  assert.equal(g.outgoing('class 12 me hu').do, 'send')
})

test('school talk asks for the birth date again, and never ends the chat itself', () => {
  const g = new Guard()
  assert.equal(g.outgoing('i have homework').do, 'send')
  assert.equal(g.outgoing("my mom won't let me use insta").do, 'ask-birth')
  g.confirmBirth()
  assert.equal(g.outgoing('kal school hai').do, 'send')

  const adult = new Guard()
  for (const s of ['my college is far', 'have homework', 'my dad took my laptop']) assert.equal(adult.outgoing(s).do, 'send', s)

  const other = new Guard() // what the stranger says is not held against me
  for (const s of ['kal school hai', 'mummy ne phone le liya']) assert.equal(other.incoming(s).minor, false, s)
  assert.equal(other.outgoing('same').do, 'send')
})

test('openers, links and personal details', () => {
  const g = new Guard()
  assert.deepEqual(g.outgoing('asl?'), { do: 'refuse', why: 'asl' })
  assert.deepEqual(g.outgoing('see free.xyz'), { do: 'refuse', why: 'link' })
  assert.deepEqual(g.outgoing('   \u0007 '), { do: 'refuse', why: 'empty' })
  assert.deepEqual(g.outgoing('call 9876543210'), { do: 'confirm', what: 'phone' })
  assert.equal(g.outgoing('call 9876543210', { personalOk: true }).do, 'send')
})

test('eighteen means the birthday has certainly passed', () => {
  const now = new Date(2027, 0, 15)
  assert.equal(isAdult(2008, 12, now), true)
  assert.equal(isAdult(2009, 1, now), false)
  assert.equal(isAdult(2009, 2, now), false)
})

test('chill mode lifts the stars and the limit, and nothing else', () => {
  const g = new Guard()
  g.chill = true
  for (let i = 0; i < 12; i++) assert.deepEqual(g.outgoing('what the fuck'), { do: 'send', text: 'what the fuck' })
  assert.equal(g.incoming('bhenchod').text, 'bhenchod')
  assert.equal(g.incoming('you faggot').text, 'you ******')
  assert.deepEqual(g.outgoing('send nudes'), { do: 'refuse', why: 'nudes' })
  assert.deepEqual(g.outgoing('see www.example.com'), { do: 'refuse', why: 'link' })
  assert.deepEqual(g.outgoing('i am 15'), { do: 'end', kind: 'minor' })
  g.chill = false
  assert.equal(g.incoming('fuck').text, '****')
  for (let i = 0; i < 4; i++) assert.equal(g.outgoing('fuck').do, 'send')
  assert.deepEqual(g.outgoing('fuck'), { do: 'end', kind: 'cuss' }, 'words said in chill mode did not count')
})

test('text that breaks or flips the page is cleaned on both sides', () => {
  const g = new Guard()
  assert.equal(g.incoming('a\u202eb\u0007c\u2028d').text, 'abcd')
  assert.equal(g.incoming('e' + '\u0301'.repeat(500)).text.length, 5) // an accent tower that would cover the lines above
  assert.equal(g.incoming('hi' + '\n'.repeat(900) + 'there').text, 'hi\n\n\nthere')
  assert.equal(g.incoming('x '.repeat(50_000)).text.length, 1000)
  assert.equal(g.incoming('क्यों नहीं, फ़िल्म देखी?').text, 'क्यों नहीं, फ़िल्म देखी?') // real Hindi stacks marks too
  assert.equal(g.incoming('👨‍👩‍👧 ❤️').text, '👨‍👩‍👧 ❤️')
  assert.deepEqual(g.outgoing('\u202e hi'), { do: 'send', text: 'hi' })
})
