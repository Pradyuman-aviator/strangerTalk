// Decides what happens to a message before it is encrypted. The server cannot
// read messages, so these checks can only happen here.
import { ASK_AT, asksAge, asksNudes, censor, checkAge, findPersonal, hasLink, isAsl, youngHints, type Personal } from '@strangertalk/safety'

export const MAX_LENGTH = 1000
const BAD_WORDS = 5 // the fifth one ends the chat
const OPENERS = 4 // "asl" is refused in someone's first few messages

export type Decision =
  | { do: 'send'; text: string; warnWords?: number }
  | { do: 'end'; kind: 'minor' | 'cuss' }
  | { do: 'ask-birth' }
  | { do: 'confirm'; what: Personal }
  | { do: 'refuse'; why: 'empty' | 'link' | 'asl' | 'nudes' }

export class Guard {
  /** Both people agreed to swear, so only hate and rape words are starred and counted. */
  chill = false
  #sent = 0
  #badWords = 0
  #theyAskedAge = false
  #iAskedAge = false
  #birthConfirmed = false
  #hints = new Map<string, number>() // each kind counts once in a chat, and none leave this page

  outgoing(raw: string, opts: { personalOk?: boolean } = {}): Decision {
    const text = raw.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, MAX_LENGTH)
    if (!text) return { do: 'refuse', why: 'empty' }

    const age = checkAge(text, { asked: this.#theyAskedAge })
    if (age === 'under') return { do: 'end', kind: 'minor' }
    for (const [name, points] of youngHints(text)) this.#hints.set(name, points)
    const score = [...this.#hints.values()].reduce((a, b) => a + b, 0)
    if ((age === 'unsure' || score >= ASK_AT) && !this.#birthConfirmed) return { do: 'ask-birth' }
    if (hasLink(text)) return { do: 'refuse', why: 'link' }
    if (asksNudes(text)) return { do: 'refuse', why: 'nudes' }
    if (this.#sent < OPENERS && isAsl(text)) return { do: 'refuse', why: 'asl' }
    const what = findPersonal(text)
    if (what && !opts.personalOk) return { do: 'confirm', what }

    const { text: clean, count } = censor(text, this.chill)
    this.#badWords += count
    if (this.#badWords >= BAD_WORDS) return { do: 'end', kind: 'cuss' }
    this.#sent++
    this.#iAskedAge = asksAge(text)
    this.#theyAskedAge = false
    return count ? { do: 'send', text: clean, warnWords: BAD_WORDS - this.#badWords } : { do: 'send', text: clean }
  }

  /** They entered the same adult birth date again, so "class 12" and school talk stop being a question. */
  confirmBirth(): void {
    this.#birthConfirmed = true
  }

  /** The other browser should have checked already. This is for one that was tampered with. */
  incoming(text: string): { text: string; minor: boolean } {
    const minor = checkAge(text, { asked: this.#iAskedAge }) === 'under'
    this.#iAskedAge = false
    if (asksAge(text)) this.#theyAskedAge = true
    return { text: asksNudes(text) ? text.replace(/\S/gu, '*') : censor(text, this.chill).text, minor }
  }
}

/** Only month and year are asked, so in the birthday month itself the answer is no. */
export function isAdult(year: number, month: number, now = new Date()): boolean {
  return (now.getFullYear() - year) * 12 + (now.getMonth() + 1 - month) > 18 * 12
}
