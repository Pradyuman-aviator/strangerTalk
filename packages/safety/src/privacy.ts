// Warnings about giving yourself away, and the openers nobody wants to answer.

export type Personal = 'phone' | 'email' | 'handle'

const PHONE = /(?<!\d)(?:(?:\+|00)\d{1,3}[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)|\+\d[\d\s-]{8,14}\d/
const EMAIL = /[\w.+-]+\s*(?:@|\(at\)|\[at\])\s*[\w-]+\s*(?:\.|\(dot\)|\[dot\])\s*[a-z]{2,}/i
const APP = String.raw`(?:insta(?:gram)?|snap(?:chat)?|telegram|discord|ig|whatsapp|twitter)`
const HANDLE = [
  /(?:^|\s)@[a-z0-9_.]{3,}/i,
  new RegExp(String.raw`\b${APP}\s*(?:id|handle|username|user)?\s*(?:is|hai|:|-|=)\s*@?(?=[\w.]*[\d_.])[\w.]{3,}`, 'i'),
  new RegExp(String.raw`\b${APP}\s*(?:id|handle|username)\s*(?:is|hai|:|-|=)?\s*@?[\w.]{4,}`, 'i'),
]

/** What a message would give away about its sender, if anything. */
export function findPersonal(text: string): Personal | null {
  if (EMAIL.test(text)) return 'email'
  if (PHONE.test(text)) return 'phone'
  return HANDLE.some((p) => p.test(text)) ? 'handle' : null
}

const LINK = /https?:\/\/|\bwww\.|\b(?!asp\.net\b)[a-z0-9-]+\.(?:com|org|net|gg|ly|app|xyz|club|link|site|online|info)\b|\b[a-z0-9-]+\.(?:in|me|io|co|tv|dev|to)\/\S/i

export function hasLink(text: string): boolean {
  return LINK.test(text)
}

const ASL = /^\W*(?:(?:h+[iae]+y*|hello)\W+)?(?:a\W?s\W?l|age sex location|m\s*(?:or|\/)\s*f|f\s*(?:or|\/)\s*m|male or female|boy or girl|girl or boy|(?:r u |are you |u )?(?:a )?(?:girl|boy|female|male)|ladk[ai] (?:ya|ho|hai)(?: ladk[ai])?|[mf])\W*(?:pls|plz|bro|here)?\W*$/i

/** "asl?", "m or f" and friends, but not a normal sentence that has those words in it. */
export function isAsl(text: string): boolean {
  return ASL.test(text)
}
