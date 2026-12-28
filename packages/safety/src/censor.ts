// Finds bad words and turns them into stars.
//
// Text is folded to plain letters (FUCK, fück, f4ck, fuuuck), then read once by
// an Aho-Corasick automaton, so the cost depends on the message length and not
// on how many words are on the list.
import { always, anywhere, beforeChod, harmless, whole } from './words.ts'

type Word = { letters: string; runs: number[]; whole: boolean; always: boolean }
type Node = { next: Map<string, Node>; fail: Node; ends: Word[] }

/** One character of the message after folding. `gap` is true when a separator comes before it. */
type Raw = { c: string; from: number; to: number; real: boolean; gap: boolean }
/** Repeats of one letter, folded together: "uuu" is u with a run of 3. */
type Letter = { c: string; run: number; from: number; to: number; real: boolean; opens: boolean; closes: boolean }

// Digits and signs that stand in for letters, then Cyrillic letters that look Latin.
const LOOKS_LIKE: Record<string, string> = {
  '@': 'a', '4': 'a', '3': 'e', '1': 'i', '!': 'i', '0': 'o', '$': 's', '5': 's', '7': 't',
  'а': 'a', 'е': 'e', 'о': 'o', 'с': 'c', 'х': 'x', 'р': 'p', 'у': 'y', 'і': 'i', 'к': 'k',
}
const SOFT = /[._\-*'’|/\\+~]/ // people put these inside a word to hide it
const LETTER = /[\p{L}\p{M}\p{N}]/u
const INVISIBLE = /[\u0300-\u036f\u093c\u00ad\u200b-\u200f\u2060\ufeff]/

const root = build()

/** With `chill`, only hate and rape words are starred. */
export function censor(text: string, chill = false): { text: string; count: number } {
  const words = split(text)
  let found: [number, number][] = []
  for (const w of words) scan(w, found, chill)
  // "bhen chod", in two words.
  for (let i = 1; i < words.length && !chill; i++) {
    if (/^ch+o+d/.test(plain(words[i]!)) && beforeChod.includes(plain(words[i - 1]!))) found.push([words[i - 1]![0]!.from, words[i]!.at(-1)!.to])
  }
  // "f u c k": single letters in a row are read as one word.
  for (let i = 0; i < words.length; i++) {
    let end = i
    while (words[end]?.length === 1) end++
    if (end - i >= 3) scan(words.slice(i, end).flat(), found, chill)
    i = Math.max(i, end - 1)
  }
  if (found.length) {
    const fine = [...text.matchAll(harmless)].map((m) => [m.index, m.index + m[0].length] as const)
    found = found.filter(([from, to]) => !fine.some(([a, b]) => a <= from && to <= b))
  }
  if (!found.length) return { text, count: 0 }

  found.sort((a, b) => a[0] - b[0])
  let out = ''
  let at = 0
  let count = 0
  for (const [from, to] of found) {
    if (to <= at) continue // inside a word already covered
    if (from >= at) count++
    out += text.slice(at, Math.max(at, from)) + text.slice(Math.max(at, from), to).replace(/\S/gu, '*')
    at = to
  }
  return { text: out + text.slice(at), count }
}

const plain = (word: Raw[]) => word.map((r) => r.c).join('')

function split(text: string): Raw[][] {
  const words: Raw[][] = []
  let word: Raw[] = []
  let gap = false
  const close = () => {
    if (word.length) words.push(word)
    word = []
    gap = false
  }
  let from = 0
  for (const char of text) {
    const to = from + char.length
    const lower = char.normalize('NFKD').toLowerCase()
    const next = text[to] ?? ''
    const base = String.fromCodePoint(lower.codePointAt(0)!)
    if (INVISIBLE.test(base)) {
      if (word.length) word.at(-1)!.to = to
    } else if (LETTER.test(base) || base === '@' || base === '$' || (base === '!' && LETTER.test(next))) {
      const c = LOOKS_LIKE[base] ?? base
      word.push({ c, from, to, real: /[\p{L}\p{M}]/u.test(base), gap })
      gap = false
    } else if (SOFT.test(base) && word.length && !gap) {
      gap = true
    } else {
      close()
    }
    from = to
  }
  close()
  return words
}

function scan(word: Raw[], found: [number, number][], chill: boolean) {
  const letters: Letter[] = []
  for (const [i, r] of word.entries()) {
    const closes = i === word.length - 1 || word[i + 1]!.gap
    const last = letters.at(-1)
    if (last?.c === r.c) {
      last.run++
      last.to = r.to
      last.real ||= r.real
      last.closes = closes
    } else {
      letters.push({ c: r.c, run: 1, from: r.from, to: r.to, real: r.real, opens: i === 0 || r.gap, closes })
    }
  }

  let node = root
  for (const [i, l] of letters.entries()) {
    while (node !== root && !node.next.has(l.c)) node = node.fail
    node = node.next.get(l.c) ?? root
    for (const w of node.ends) {
      if (chill && !w.always) continue
      const hit = letters.slice(i - w.runs.length + 1, i + 1)
      const longEnough = w.runs.every((run, j) => hit[j]!.run >= run) // "as" is not "ass"
      const alone = hit[0]!.opens && l.closes
      if (longEnough && (alone || !w.whole) && hit.some((h) => h.real)) found.push([hit[0]!.from, l.to])
    }
  }
}

function build(): Node {
  const start = { next: new Map(), ends: [] } as unknown as Node
  start.fail = start
  for (const [list, isWhole] of [[anywhere, false], [whole, true], [always, true]] as const) {
    for (const spelled of list) {
      const w: Word = { letters: '', runs: [], whole: isWhole, always: list === always }
      for (const { c } of split(spelled).flat()) {
        if (w.letters.endsWith(c)) w.runs[w.runs.length - 1]!++
        else {
          w.letters += c
          w.runs.push(1)
        }
      }
      let node = start
      for (const c of w.letters) {
        if (!node.next.has(c)) node.next.set(c, { next: new Map(), fail: start, ends: [] })
        node = node.next.get(c)!
      }
      node.ends.push(w)
    }
  }
  // Breadth first: a node's fallback is always shallower, so it is ready before it is needed.
  const queue = [...start.next.values()]
  for (const node of queue) {
    for (const [c, child] of node.next) {
      let f = node.fail
      while (f !== start && !f.next.has(c)) f = f.fail
      child.fail = f.next.get(c) ?? start
      child.ends = [...child.ends, ...child.fail.ends]
      queue.push(child)
    }
  }
  return start
}
