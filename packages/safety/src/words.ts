// `anywhere` words are caught inside longer ones too. `whole` words only count
// alone, because harmless words contain them: class, Scunthorpe, therapist, grape.

export const anywhere = [
  'fuck', 'bitch', 'asshole', 'bastard', 'motherfuck', 'bullshit', 'dickhead', 'wanker',
  'chutiya', 'chutiye', 'chutiyap', 'choot', 'madarchod', 'maderchod', 'madrchod', 'bhenchod', 'behenchod', 'bhnchod', 'benchod', 'bahenchod', 'behanchod', 'bahanchod',
  'bhosdi', 'bhosadi', 'bhosda', 'gaand', 'jhant', 'jhaant', 'haramkhor', 'haramzad', 'laudu', 'lavdu',
  'चूतिया', 'चुतिया', 'मादरचोद', 'भेनचोद', 'बहनचोद', 'भोसड़ी', 'गांड', 'गाण्ड', 'लौड़ा', 'रंडी', 'हरामी',
]

export const whole = [
  'ass', 'asses', 'shit', 'shits', 'shitty', 'shithead', 'dick', 'dicks', 'cock', 'cocks', 'cunt', 'cunts', 'pussy', 'slut', 'sluts',
  'whore', 'whores', 'twat', 'prick',
  'fck', 'fuk', 'fuking', 'fking', 'fcking', 'stfu',
  'chut', 'chutia', 'bsdk', 'bkl', 'bhosad', 'gand', 'gandu', 'lund', 'lauda', 'laude', 'lawda', 'lawde', 'lavda', 'lavde', 'loda', 'lodu',
  'randi', 'randwa', 'harami', 'harami', 'chodu', 'tatti',
  'लंड', 'चूत', 'चोद', 'गांडू', 'लौडा',
]

/** Hate and rape. These stay stars even when two people have agreed to swear. */
export const always = [
  'faggot', 'faggots', 'fag', 'fags', 'nigger', 'niggers', 'nigga', 'niggas', 'retard', 'retards', 'retarded', 'tranny',
  'bhangi', 'chamar', 'katua', 'katue', 'rape', 'raped', 'rapist', 'balatkar', 'balatkari', 'बलात्कार', 'बलात्कारी',
]

/** "chod" alone is how many people type "leave it", so it only counts after one of these. */
export const beforeChod = ['bhen', 'behen', 'bahen', 'behan', 'bahan', 'ben', 'madar', 'mader', 'maa', 'ma']

/**
 * Everyday words that fold to a bad one. A match inside one of these is let through:
 * chhod (leave), chhoot or chhut (missed, discount), chuttiyan (holidays), "train chut gayi", who're.
 */
export const harmless =
  /(?<!\p{L})(?:chh+(?:od|oot|ut)(?!t*iy)\p{L}*|ch+utt+iy(?:aa?n|on?)(?!\p{L})|ch(?:oo|u)t\s+(?:ga|gy|ja|rah)\p{L}*|who['’]re(?!\p{L}))/giu
