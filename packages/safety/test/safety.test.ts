import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ASK_AT, asksAge, asksNudes, censor, checkAge, findPersonal, hasLink, isAsl, youngHints } from '../src/index.ts'

const now = new Date('2027-01-15')
const each = <T>(cases: T[], check: (c: T) => void) => cases.forEach(check)

test('bad words turn into stars, however they are spelled', () => {
  const cases: [string, string][] = [
    ['fuck this', '**** this'],
    ['FUUUCK', '******'],
    ['what the fück', 'what the ****'],
    ['f.u.c.k off', '******* off'],
    ['f u c k you', '* * * * you'],
    ['fu.ck', '*****'],
    ['a$$ and @ss', '*** and ***'],
    ['ass!', '***!'],
    ['sh1t', '****'],
    ['big-ass truck', 'big-*** truck'],
    ['tu chutiya hai', 'tu ******* hai'],
    ['b3h3nch0d', '*********'],
    ['f\u200buck', '*****'],
    ['तू चूतिया है', 'तू ****** है'],
  ]
  each(cases, ([given, want]) => assert.equal(censor(given).text, want))
  assert.equal(censor('fuck you, bitch').count, 2)
  assert.equal(censor('motherfucker').count, 1)
})

test('ordinary words are left alone', () => {
  each(
    ['class assignment', 'pass me the grapes', 'his hit song', 'as soon as', 'I got 455 on it', 'Scunthorpe', 'therapist', 'cocktail', 'Matsushita',
      'mass of the bass', 'Dickens', 'assassin', 'chot lagi hai', 'Gandhi', 'propaganda', 'rand() in C', 'Lundgren', 'bc kya hua', 'a s a p', 'I am as sad as', 'नमस्ते दोस्त', '🔥🔥 lol', ''],
    (s) => assert.deepEqual(censor(s), { text: s, count: 0 }),
  )
})

test('a long message is still quick', () => {
  const start = performance.now()
  for (let i = 0; i < 100; i++) censor('assassin class fu ck a s '.repeat(80))
  assert.ok(performance.now() - start < 1500)
})

test('someone who says they are under 18 is noticed', () => {
  each(
    ['im 14', "I'm 14", 'i am 14 lol', 'im 14, u?', 'hey im fourteen btw', "i'm only 15 years old", 'im a 16 year old girl', '14m', 'hi 15 f delhi', 'm14', 'm 16',
      'class 8 me hu', '9th std me hu', 'im in class 9', 'im in 10th grade', "i'm in 9th", 'meri age 15 hai', 'my age is 17', 'meri umar pandrah hai', 'mai 16 saal ka hu', 'mai chaudah saal ki hu',
      'i was born in 2012', 'born in 2011', 'i was born on 5 march 2012', 'mera janam 2013 me hua', '2010 born', 'born in 2k11', 'im under 18', "i'm a minor", 'im underage', 'im turning 18 next month', "i'll be 18 in march", "i'm not even 18 yet",
      'मैं 14 साल का हूँ', 'मेरी उम्र १५ है', 'im 17 but almost 18'],
    (s) => assert.equal(checkAge(s, { now }), 'under', s),
  )
})

test('a number that is not their age is ignored', () => {
  each(
    ['i have 14 tabs open', 'when i was 14', 'my brother is 15', 'solved 15 problems', 'im not 14', 'i look like im 14', 'im 5 min away', "im 5'11", 'im 14 hours into this game',
      'im 18', 'im 19 u?', '21m', 'm 22', 'im 14th in the queue', 'im 12% done', 'class 10 physics was fun', 'i teach class 8', 'mai class 8 ko padhata hu', 'when i was in class 9',
      'my sister was born in 2012', 'i was born in 2004', '15', 'chapter 15', 'im in 5th sem', 'the m14 is op', '13 m views', 'im 16 commits behind', 'if im 14 then ur 12', 'i was 1600 rated in 2024',
      "i'll be 15 min late", 'im 8/10 tired', 'i started coding in 2015', 'i was in delhi in 2015', 'im 10 and 2 in ranked', 'im in 3rd year', 'ur turning 16?', 'mera bhai 15 saal ka hai'],
    (s) => assert.equal(checkAge(s, { now }), null, s),
  )
})

test('cases that could be 17 or 18 ask for the birth date again', () => {
  each(['class 12 me hu', 'im in 11th', 'i was born in 2009', 'im 14 zorks deep'], (s) => assert.equal(checkAge(s, { now }), 'unsure', s))
})

test('a bare number counts only after someone asked', () => {
  each(['15', '15 u?', '16 hbu', '14 m'], (s) => assert.equal(checkAge(s, { asked: true, now }), 'under', s))
  each(['19', '18', '15 minutes', '2'], (s) => assert.equal(checkAge(s, { asked: true, now }), null, s))
  each(['how old are you', 'ur age?', 'age?', 'teri age kya hai', 'asl'], (s) => assert.ok(asksAge(s), s))
  each(['what language', 'ages ago', 'message me'], (s) => assert.ok(!asksAge(s), s))
})

const score = (...messages: string[]) => [...new Map(messages.flatMap((m) => [...youngHints(m)])).values()].reduce((a, b) => a + b, 0)

test('reading hints stays quick on a long message', () => {
  const start = performance.now()
  for (const s of ['my mom '.repeat(140), 'have to go to '.repeat(70), 'a'.repeat(1000), 'my '.repeat(330)]) youngHints(s)
  assert.ok(performance.now() - start < 100)
})

test('school life adds up, in English, Hinglish and Hindi', () => {
  each(
    [
      ["my mom won't let me use insta", 'i have homework'],
      ['mummy ne phone le liya', 'kal school hai yaar'],
      ['मम्मी ने फोन ले लिया', 'कल स्कूल है'],
      ['my class teacher is so strict', 'back from school', 'got tuition now'],
      ['when i grow up i want to make games', 'my school bus is late'],
      ['my pre boards are next week', 'going to tuition', 'have homework too'],
    ],
    (chat) => assert.ok(score(...chat) >= ASK_AT, `${chat.join(' / ')} scored ${score(...chat)}`),
  )
})

test('one hint alone never asks, and neither does saying it again', () => {
  each(["my mom won't let me go out", 'kal school hai', 'i have homework', 'when i grow up i want a dog', 'papa phone le lenge'], (s) => {
    assert.ok(score(s) < ASK_AT, s)
    assert.equal(score(s, s, s), score(s), s)
  })
})

test('adults who mention school are left alone', () => {
  each(
    [
      ['i miss school', 'my school friends were great back in the days', 'when i was in 9th my mom took my phone'],
      ['my brother has school tomorrow', "my sister's homework is hard", 'my cousin has pre boards'],
      ["my dad won't let me go to goa", 'so much homework in my college', 'my hostel wifi is dead'],
      ['i teach at a school', 'my students have board exams', 'homework to check'],
      ['old school music', 'school of rock is a great movie', 'homework is a daft punk album'],
      ['mera college far hai', 'mummy ne khana banaya', 'exam tomorrow, im cooked'],
      ['have to finish my assignment', 'mid sem next week', 'mom called'],
    ],
    (chat) => assert.ok(score(...chat) < ASK_AT, `${chat.join(' / ')} scored ${score(...chat)}`),
  )
})

test('personal details get a warning', () => {
  each<[string, string | null]>(
    [['call me 9876543210', 'phone'], ['98765 43210', 'phone'], ['+1 415 555 0100', 'phone'], ['me.x@gmail.com', 'email'], ['insta: cool_guy22', 'handle'], ['add me @somebody', 'handle'], ['my snap id is rahulx', 'handle'],
      ['mod 1000000007', null], ['998244353', null], ['insta is down today', null], ['i use discord a lot', null], ['1 2 3 4 5 6 7 8 9 10', null]],
    ([s, want]) => assert.equal(findPersonal(s), want, s),
  )
})

test('links are spotted, sentences and library names are not', () => {
  each(['https://x.y', 'www.foo.bar', 'go to free-money.xyz now', 't.me/abc', 'youtube.com/watch'], (s) => assert.ok(hasLink(s), s))
  each(['node.js is fine', 'socket.io', 'asp.net', 'yes.in my opinion', 'ok...', 'e.g. this'], (s) => assert.ok(!hasLink(s), s))
})

test('everyday Hindi that looks like a bad word is left alone, and the bad one is not', () => {
  each(
    ['log site chhod dete hain', 'chhod na yaar', 'chod do yaar', 'gym chod diya', 'college chhodne wala hu', 'train chhut gayi', 'bus choot gayi', 'chut gaya yaar', '50% chhoot', 'meri chutti hai', 'garmi ki chuttiyan', 'chuttiyo mein ghar', "who're you", 'छोड़ दो', 'गांधी'],
    (s) => assert.deepEqual(censor(s), { text: s, count: 0 }, s),
  )
  each(['bhen chod', 'madar chod', 'bhenchod', 'behanchod', 'bhenchhod', 'madarchhod', 'chutiya', 'chhutiya', 'chuttiya', 'chut', 'choot', 'chodu', 'teri maa chod', 'चोद'], (s) => assert.equal(censor(s).count, 1, s))
})

test('chill mode lets swearing through, but never hate or rape', () => {
  each(['what the fuck yaar', 'bhenchod kya match tha', 'bhen chod', 'chutiya hai tu', 'f u c k'], (s) => {
    assert.ok(censor(s).count > 0, s)
    assert.deepEqual(censor(s, true), { text: s, count: 0 }, s)
  })
  each(['nigger', 'you faggot', 'r a p e', 'bhangi', 'retarded'], (s) => assert.equal(censor(s, true).count, 1, s))
  assert.equal(censor('fuck you nigga', true).text, 'fuck you *****')
  each(['grape juice', 'drape', 'therapist'], (s) => assert.equal(censor(s).count, 0, s))
})

test('asking for nude pictures is spotted, talking about art or dogs is not', () => {
  each(['send nudes', 'nudes?', 'nudes bhej na', 'nud3s bhejo', 'send me your nudes', 'nangi photo bhej', 'boobs dikha', 'show me your boobs', 'n.u.d.e.s bhej', 'want to see naked pics', 'dick pic', 'can we trade nudes', 'SEND NUDE'], (s) => assert.ok(asksNudes(s), s))
  each(
    ['send me the notes', 'photo dikha', 'nude lipstick shade is nice', 'he paints nudes at art college', 'show me your dog', 'i can see the assignment', 'see you in class', 'naked eye se dikhta nahi', 'want to pass the exam', 'give me a hug', 'titanic dekhi?', 'nahi chahiye'],
    (s) => assert.ok(!asksNudes(s), s),
  )
})

test('asl openers are spotted, real sentences are not', () => {
  each(['asl', 'ASL?', 'a/s/l', 'hi asl pls', 'M', 'are you a girl?', 'ladki ho?', 'girl?'], (s) => assert.ok(isAsl(s), s))
  each(['i like asl, sign language', 'my mom', 'the girl in the movie', 'hi', 'lol', 'boy that was hard', 'm or f', 'm/f?', 'm or f lol'], (s) => assert.ok(!isAsl(s), s))
})

test('no message takes long to check', () => {
  // These run on the page of whoever receives a message, so a slow one would freeze a stranger's browser.
  const bits = ['a', '1', ' ', '- ', '. ', '@', '12 ', 'im ', 'send ', 'send a ', 'nudes ', 'a-', 'i was born ', '15 u ', 'you', '\u00a0', '!', 'bhej', 'insta id ', '\u0301', 'क', 'का ', 'é', 'é ', '\u200b', 'ﷺ', 'x.co', 'im just ']
  const checks: ((t: string) => unknown)[] = [censor, (t) => checkAge(t, { asked: true }), asksAge, asksNudes, youngHints, hasLink, isAsl, findPersonal]
  for (const start of ['', '15', 'send ']) {
    for (const a of bits) {
      for (const b of ['', ...bits]) {
        const text = (start + (a + b).repeat(500)).slice(0, 999) + 'Z'
        const from = performance.now()
        for (const check of checks) check(text)
        const took = performance.now() - from
        assert.ok(took < 250, `${took.toFixed(0)} ms for ${JSON.stringify(text.slice(0, 30))}`)
      }
    }
  }
})

test('a bare age is still understood after the question', () => {
  for (const s of ['15', '15 m', '15m', '15 yo', '15 years old', '15yearsold', '15, you?', '15 lol u', '15!!', '15 hai bro']) assert.equal(checkAge(s, { asked: true }), 'under', s)
  for (const s of ['15 minutes', '20', '15 problems done']) assert.notEqual(checkAge(s, { asked: true }), 'under', s)
})
