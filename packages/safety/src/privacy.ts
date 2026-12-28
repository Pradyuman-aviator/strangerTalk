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

const ASL = /^\W*(?:(?:h+[iae]+y*|hello)\W+)?(?:a\W?s\W?l|age sex location|male or female|boy or girl|girl or boy|(?:r u |are you |u )?(?:a )?(?:girl|boy|female|male)|ladk[ai] (?:ya|ho|hai)(?: ladk[ai])?|[mf])\W*(?:pls|plz|bro|here)?\W*$/i

/** "asl?" and friends. "m or f" is allowed. Spots the whole message, but not a normal sentence that has those words in it. */
export function isAsl(text: string): boolean {
  return ASL.test(text)
}

const BARE = '(?:nudes?|nudies|naked|nangi|nanga|nange|boobs?|tits?|dick|cock|pussy|ass)'
const SHOW = '(?:send|show|share|give|drop|trade|swap|exchange|bhej\\p{L}*|dikha\\p{L}*|dede|de do|dena|chahiye|want|wanna see|see)'
const PIC = '(?:pics?|pictures?|photos?|images?|videos?|vids?|selfies?|snaps?|tasveer)'
// Not \W, which also takes Hindi letters: a gap and a word must never match the same character,
// or a crafted message takes for ever to check.
const GAP = '[^\\p{L}\\p{N}_]'
const NUDES = new RegExp(
  [`${SHOW}(?:${GAP}+\\p{L}+){0,3}?${GAP}+${BARE}`, `${BARE}(?:${GAP}+\\p{L}+){0,2}?${GAP}+${SHOW}`, `${BARE}${GAP}*${PIC}`, `^${GAP}*nudes?${GAP}*$`].map((p) => `(?<![\\p{L}])(?:${p})(?!\\p{L})`).join('|'),
  'iu',
)

/** "send nudes" and the like. It is how blackmail starts, so it is refused whatever the two of them agreed. */
export function asksNudes(text: string): boolean {
  return NUDES.test(text.normalize('NFKC').replace(/3/g, 'e').replace(/0/g, 'o').replace(/(?<=\p{L})[._*-](?=\p{L})/gu, ''))
}
