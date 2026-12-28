// Notices when someone says they are under 18, in English, Hinglish or Hindi.
//
// 'under'  - they said it plainly
// 'unsure' - it could mean 17 or 18, or the sentence is unclear: ask their birth date again
// null     - nothing about their own age
//
// It reads only what people say outright, so it catches honesty and not liars.

export type AgeVerdict = 'under' | 'unsure' | null

const NUMBERS: Record<string, string> = {
  eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19',
  sixth: '6th', seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th', eleventh: '11th', twelfth: '12th',
  gyarah: '11', gyara: '11', barah: '12', bara: '12', terah: '13', chaudah: '14', chauda: '14', pandrah: '15', pandra: '15', solah: '16', sola: '16', satrah: '17', satra: '17', atharah: '18', athara: '18',
  aathvi: '8th', nauvi: '9th', navi: '9th', dasvi: '10th', gyarvi: '11th', gyarahvi: '11th', barvi: '12th', barahvi: '12th',
  'बारह': '12', 'तेरह': '13', 'चौदह': '14', 'पंद्रह': '15', 'पन्द्रह': '15', 'सोलह': '16', 'सत्रह': '17', 'अठारह': '18',
  'मैं': 'mai', 'मेरी': 'meri', 'उम्र': 'umar', 'साल': 'saal', 'का': 'ka', 'की': 'ki', 'हूं': 'hu', 'हूँ': 'hu', 'हु': 'hu', 'है': 'hai', 'कक्षा': 'class', 'क्लास': 'class', 'में': 'me',
  'स्कूल': 'school', 'कॉलेज': 'college', 'मम्मी': 'mummy', 'पापा': 'papa', 'होमवर्क': 'homework', 'ट्यूशन': 'tuition', 'फोन': 'phone', 'फ\u093cोन': 'phone', 'कल': 'kal', 'आज': 'aaj', 'ने': 'ne', 'ले': 'le', 'मेरा': 'mera', 'मेरे': 'mere', 'मुझे': 'mujhe', 'जाना': 'jana', 'था': 'tha', 'थी': 'thi',
}

const LONGEST = 2000

/** One spelling for everything: lower case, digits for number words, Latin letters for common Hindi words. */
export function tidy(text: string): string {
  return text
    .normalize('NFKC')
    .slice(0, LONGEST) // one character can turn into 18 here
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[\p{L}\p{M}]+/gu, (w) => NUMBERS[w] ?? w)
    .replace(/\b2k(\d\d?)\b/g, (_, y: string) => '20' + y.padStart(2, '0'))
    .replace(/[’`]/g, "'")
    .replace(/\bi\s*'?\s*a?m\b/g, 'im')
    .replace(/\bi\s*'?\s*ll\b|\bi will\b/g, 'ill')
    .replace(/\s+/g, ' ')
    .trim()
}

// What follows "im 14" decides whether 14 is an age.
const UNIT = String.raw`^(?:\.\d+)?\s*(?:st|nd|rd|th|%|'|"|/|:|x\b|k\b|-\s*\d|percent|min|mins|minutes?|sec|secs|seconds?|h|hrs?|hours?|days?|weeks?|wks?|months?|km|kms|miles?|metres?|meters?|m away|cm|ft|feet|foot|inch|inches|kg|kgs|lbs?|am|pm|tabs?|episodes?|chapters?|pages?|levels?|wins?|kills?|points?|problems?|questions?|commits?|people|away|out of|and\s+\d+|into|over|behind|ahead)(?![a-z])`
const OWN_AGE = String.raw`^\s*(?:$|[.,!?;:()~]|(?:yo|y/o|yrs?|years?|saal|sal|m|f|male|female|boy|girl|guy|u|and|n|but|so|from|btw|lol|lmao|haha\w*|hbu|wbu|bro|bhai|here|rn|now|still|only|actually|tho|though|what about|how about|too|also|ka|ki|hu|hun|hoon|old|turning|wby|what|ok|yeah|yes)(?![a-z]))`
const unit = new RegExp(UNIT)
const ownAge = new RegExp(OWN_AGE)

// "i look like im 14" and "if im 14" are not someone stating their age.
const IM = String.raw`(?<!\b(?:like|if|thinks?|thinking|thought|says?|said|saying|when|pretend|pretending|assume|assumed|guess|guessed|jab)\s(?:that\s)?)\bim\s+`

type Rule = [pattern: RegExp, judge: (n: number, rest: string, now: Date) => AgeVerdict]

const under = (limit: number) => (n: number, rest: string): AgeVerdict => (n >= 8 && n < limit && !unit.test(rest) ? 'under' : null)
const schoolYear = (n: number): AgeVerdict => (n >= 1 && n <= 10 ? 'under' : n <= 12 ? 'unsure' : null)
const born = (y: number, _: string, now: Date): AgeVerdict => {
  const turns = now.getFullYear() - y
  return turns < 5 || turns > 18 ? null : turns < 18 ? 'under' : 'unsure'
}

const CLASS = String.raw`(?:(?:class|std|standard|grade)\s*(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s*(?:class|std|standard|grade|grader))\b`
const RULES: Rule[] = [
  // im 14 / im only 14 / im a 14 year old
  [new RegExp(IM + String.raw`(?:(?:just|only|still|actually|literally|also|like|around|barely|legit|really|sirf)\s+)*(\d{1,2})(?!\d)`, 'g'), (n, rest) => {
    if (n < 8 || n > 17 || unit.test(rest)) return null
    return ownAge.test(rest) ? 'under' : 'unsure'
  }],
  [new RegExp(IM + String.raw`(?:just |only |still )?an? (\d{1,2})[\s-]*(?:years?|yrs?|yo\b|y/o)`, 'g'), under(18)],
  [/\bas an? (\d{1,2})[\s-]*(?:years?|yrs?|yo\b|y\/o)/g, under(18)],
  // turning 18, almost 18, ill be 18 in march: not 18 yet
  [new RegExp(IM + String.raw`(?:almost|nearly|turning|about to (?:be|turn)|gonna (?:be|turn)|going to (?:be|turn))\s+(\d{1,2})(?!\d)`, 'g'), under(19)],
  [/\b(?:ill (?:be|turn)|i turn)\s+(\d{1,2})(?!\d)/g, under(19)],
  [/\bi (?:just |recently )?turned (\d{1,2})(?!\d)/g, under(18)],
  // my age is 15, meri umar 15 hai, age: 15
  [/(?:\b(?:my|meri|mera|mere)\s+|^)(?:age|umar|umr)\s*(?:is|to|toh|hai|:|-|=)?\s*(?:only|just|sirf|abhi)?\s*(\d{1,2})(?!\d)/g, under(18)],
  // 15 saal ka hu, mai 15 ka hu
  [/\b(\d{1,2})\s*(?:saal|sal|years?|yrs?)?\s*(?:ka|ki|ke)\s*(?:hu|hun|hoon|hoo)\b/g, under(18)],
  // 14m, 14 f delhi, 15 yo here, m14
  [/^(?:h+[aeiy]+[a-z]*[\s,]+)?(\d{1,2})\s*\/?\s*(?:m|f|male|female|boy|girl)\b(?!\s*(?:away|long|tall|deep|high|race|sprint|views?|subs?|followers?|dollars?|users?|\d))/g, under(18)],
  [/^(?:h+[aeiy]+[a-z]*[\s,]+)?(?:m|f|male|female|boy|girl)\s*[\/,]?\s*(\d{1,2})(?=\s*(?:$|[.,!?]|here|from|u\b|you\b|hbu|wbu))/g, under(18)],
  [/^(\d{1,2})\s*(?:yo|y\/o|(?:years?|yrs?) old)(?=\s*(?:$|[.,!?]|here|boy|girl|guy|male|female|from|u\b|you\b))/g, under(18)],
  // born in 2012
  [/(?:\b(?:i was|im|i) born|^born|\bmera janam|\bmy birth year(?: is)?)\s+(?:in |on )?(?:[a-z0-9]+ ){0,3}?(20\d\d)\b/g, born],
  [/\b(20\d\d) born\b/g, born],
]

// School class needs a sign that it is their own class, not one they remember or teach.
const inClass = [
  new RegExp(String.raw`\b(?:im (?:currently |still |now )?(?:in|a)|i (?:study|read) in|studying in)\s+(?:the\s+)?` + CLASS, 'g'),
  new RegExp(String.raw`\b` + CLASS + String.raw`\s*(?:me|mein|mai|main|m)?\s*(?:hu|hun|hoon|hoo|padhta|padhti|padta|padti)\b`, 'g'),
  /\bim (?:currently |still )?in (?:()(\d{1,2})th)\b(?!\s*(?:sem|semester|floor|place|position|rank|year))/g,
]

const NOT_NOW = /\b(?:when i|jab|i was|used to|back in|ago|tha|thi|teach|teaching|tutor|tuition|padhata|padhati|passed|pass|after)\b/
const PLAINLY_UNDER = [
  new RegExp(IM + String.raw`(?:still )?(?:under|below)\s*-?\s*(?:18|age)\b`),
  new RegExp(IM + String.raw`(?:still )?(?:a minor|underage|under-age|under aged?|not (?:even )?18(?: yet)?)\b`),
  /\b(?:mai|main|me|m)\s+(?:abhi )?(?:minor|underage|nabalig) (?:hu|hun|hoon)\b/,
]

export function checkAge(message: string, opts: { asked?: boolean; now?: Date } = {}): AgeVerdict {
  const text = tidy(message)
  const now = opts.now ?? new Date()
  let verdict: AgeVerdict = null
  const add = (v: AgeVerdict) => {
    if (v === 'under' || verdict === null) verdict = v
  }

  if (PLAINLY_UNDER.some((p) => p.test(text))) return 'under'
  // A bare number means an age only right after someone asked for it.
  // Every word must be followed by a gap or the end: with only one way to read a message, nobody can
  // send one that takes for ever to check and freezes the other person's page.
  const bare = opts.asked && /^(\d{1,2})\W*(?:(?:m|f|yo|(?:yrs?|years?)(?:old)?|old|saal|sal|u|you|and|hbu|wbu|lol|bro|only|hai|here)(?:\W+|$))*$/.exec(text)
  if (bare) add(under(18)(Number(bare[1]), ''))

  for (const [pattern, judge] of RULES) {
    for (const m of text.matchAll(pattern)) add(judge(Number(m[1]), text.slice(m.index + m[0].length), now))
  }
  for (const clause of text.split(/[.!?,;]|\bbut\b/)) {
    if (NOT_NOW.test(clause)) continue
    for (const p of inClass) for (const m of clause.matchAll(p)) add(schoolYear(Number(m[1] || m[2])))
  }
  return verdict
}

/** Whether a message asks the other person's age, so that a bare "15" can be understood. */
export function asksAge(message: string): boolean {
  return /\b(?:how old|(?:ur|your|u r|teri|tumhari|aapki|apki|kya|kitni) (?:age|umar|umr)|kitne saal|asl)\b|^\W*(?:age|umar|umr)\W*$/i.test(message)
}
