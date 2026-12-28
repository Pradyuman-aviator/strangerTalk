// A name and a face for each side of one chat. Both browsers work them out from the
// safety code they already share, so nothing is sent, and nothing lasts past the chat.
import type { Animal } from '@strangertalk/doodles'

const ANIMALS: readonly Animal[] = ['cat', 'owl', 'bear', 'rabbit', 'frog', 'fox']
const MOODS = ['Sleepy', 'Curious', 'Chatty', 'Hungry', 'Cosy', 'Dreamy', 'Lucky', 'Shy', 'Witty', 'Bored', 'Jolly', 'Calm']

export type Someone = { name: string; animal: Animal }

export function someone(code: string, side: 0 | 1): Someone {
  let h = 7
  for (const c of code) h = (h * 31 + c.codePointAt(0)!) >>> 0
  // A step of 1 to length-1 keeps the two of them different.
  const pick = <T>(list: readonly T[], seed: number) => list[(seed + side * (1 + (seed >>> 8) % (list.length - 1))) % list.length]!
  const animal = pick(ANIMALS, h)
  return { animal, name: `${pick(MOODS, h >>> 5)} ${animal[0]!.toUpperCase()}${animal.slice(1)}` }
}
