// Small signs that someone may still be at school. None of them proves anything:
// plenty of adults mention homework or a strict parent. So they only add up, and a
// high total only means "ask for the birth date again". Points were chosen by
// hand and have not been measured on real chats.
import { tidy } from './age.ts'

/** From this many points on, ask. No single hint reaches it. */
export const ASK_AT = 4

const PARENT = String.raw`(?:my |meri |mere )?(?:mom|mum|mummy|mommy|mumma|mama|dad|daddy|papa|parents?)`
const HINTS: [name: string, points: number, pattern: RegExp][] = [
  // A parent decides about their phone or their time.
  ['parents', 3, new RegExp(String.raw`\b${PARENT} (?:(?:wont|won't|dont|don't|doesnt|doesn't|didnt|didn't|will not|does not|do not|never|not) (?:let|allow|give)|(?:took|takes|checks?|checked|locked|hid)(?: away)? my (?:phone|mobile|laptop|tablet|ipad|wifi))\b`)],
  ['parents', 3, new RegExp(String.raw`\b${PARENT} (?:ne |mera |meri )*(?:phone|mobile|laptop|tablet) (?:le |chheen |cheen |chhin |chin )`)],
  ['parents', 3, /\b(?:im not allowed to (?:have|use) (?:a |my )?(?:phone|insta|instagram|whatsapp|snapchat|discord)|my screen time (?:is|ends|limit))\b/],
  // Something that is happening at their school now.
  ['school', 2, /\b(?:in|at|from|mera|mere|my) school (?:today|tomorrow|now|bus|uniform|teacher|exams?|friends?|starts?|homework|captain|me|mein)\b|\b(?:i have|i got|ive got|got|have to go to|going to|back from|came from|bunked|skipped) school\b|\b(?:kal|aaj|abhi) (?:mera |mujhe )?school (?:hai|jana|he|nahi)\b|\bschool (?:tomorrow|jana hai|se aaya|se aayi)\b/],
  ['class', 2, /\b(?:my|our|hamari|meri|mera) (?:class ?teacher|principal|pt sir|class monitor)\b|\b(?:im|mai) (?:the )?(?:class )?monitor\b|\bparents? teachers? meeting\b|\bptm\b/],
  ['exams', 2, /\b(?:my|mere|meri|have|for|hai) (?:pre[- ]?boards?|half yearly|half yearlies|unit tests?|board exams?|boards)\b|\b(?:pre[- ]?boards?|half yearly|board exams?|boards) (?:hai|hain|start|starts|coming|are coming|next|this|chal)\b/],
  // They speak of being grown up as something still to come.
  ['later', 3, /\b(?:when i grow up|when im (?:older|an adult|grown up)|bada hoke|badi hoke|bade hokar|when i (?:go|get) to college|when i finish school|after i finish school)\b/],
  ['homework', 1, /\b(?:my|have|do|doing|got|finish|mera|bahut|h\.?w\.?) homework\b|\bhomework (?:hai|karna|karni|baki|baaki|left|due|to do)\b/],
  ['tuition', 1, /\b(?:my|have|got|going to|go to|from|mera|meri) tuitions?\b|\btuitions? (?:hai|jana|class|teacher|sir|se|ja)\b/],
  ['bedtime', 1, /\b(?:my bedtime|past my bedtime|have to sleep before (?:mom|mum|mummy|dad|papa))\b/],
  // Signs of the opposite.
  ['adult', -3, /\b(?:my|our|mera|mere|meri|im in|in|at) (?:college|university|uni|campus|hostel|semester|sem|btech|b\.tech|degree|office|job|workplace|manager|salary|internship|flatmates?|landlord|wife|husband|son|daughter|kids?|students?)\b|\bim in (?:1st|2nd|3rd|4th|final|first|second|third|fourth) year\b|\bi (?:work at|work as|work in|graduated|teach)\b/],
]

// Their past, or somebody else's life. Those parts of a message are skipped.
const NOT_THEM = /\b(?:when i was|i was|used to|back in|ago|tha|thi|days|remember|miss|missed|old school|passed|brothers?|sisters?|cousins?|nephews?|nieces?|sons?|daughters?|kids?|students?|bhanja|bhatija|chhota bhai|chota bhai|chhoti behen|choti behen|bhai ka|bhai ki|behen ka|behen ki|teach|teaching|padhata|padhati|if|movie|show|series|song|book)\b/

/** The hints in one message, by name, so that repeating one adds nothing. */
export function youngHints(message: string): Map<string, number> {
  const found = new Map<string, number>()
  for (const clause of tidy(message).split(/[.!?,;\n]|\bbut\b/)) {
    const theirs = !NOT_THEM.test(clause)
    for (const [name, points, pattern] of HINTS) {
      if ((theirs || points < 0) && pattern.test(clause)) found.set(name, points)
    }
  }
  return found
}
